import { requirementsOf } from '../../webview/panels/control-metadata';
import { HubClient, tagsFromIdentity, type NamespaceSummary, type Tags } from './hub-client';
import { paletteTemplateOf } from '../../core/node-template';
import type { StandardNodeDef, PatternEntry } from '../../core/asset-types';

export interface HubNamespace {
    name: string;
    standardNodes: StandardNodeDef[];
    patterns: PatternEntry[];
    /** The `TEMPLATE_RULES` that chose the templates. A cache with others is read again. */
    rules?: number;
}

const TEMPLATE_RULES = 2;

/** Distinguishes same-stem resources held in different folders or variants. */
function resourceKey(id: string, tags?: Tags): string {
    return [id, tags?.path ?? '', tags?.variant ?? ''].join('~');
}

export class HubAssetService {
    private namespaces: HubNamespace[] = [];
    private client: HubClient;

    constructor(client: HubClient) {
        this.client = client;
    }

    async refresh(): Promise<HubNamespace[]> {
        const nsList: NamespaceSummary[] = await this.client.getNamespaces();
        this.namespaces = await Promise.all(nsList.map(ns => this.fetchNamespace(ns.name)));
        return this.namespaces;
    }

    getNamespaces(): HubNamespace[] {
        return this.namespaces;
    }

    loadFromCache(cached: HubNamespace[]): void {
        this.namespaces = cached;
    }

    async deltaRefresh(): Promise<{ changed: boolean }> {
        const nsList: NamespaceSummary[] = await this.client.getNamespaces();
        const oldByName = new Map(this.namespaces.map(ns => [ns.name, ns]));
        let changed = false;

        const updated: HubNamespace[] = [];
        for (const ns of nsList) {
            const old = oldByName.get(ns.name);
            if (!old) {
                changed = true;
                updated.push(await this.fetchNamespace(ns.name));
                continue;
            }

            // Check if standards changed by comparing version listings.
            // NOTE: getVersions is called here to detect changes, and again
            // inside fetchNamespace for the actual fetch. This is intentional —
            // only changed namespaces pay the double cost, and caching the
            // intermediate result would add complexity for little gain.
            let needsStandardRefresh = false;
            try {
                const blocks = await this.client.getResources(ns.name, 'standards');
                const oldShaMap = new Map(old.standardNodes.map(n => [resourceKey(n.id, n.tags), n.sha]));
                // An older cache, or a failed read, has no template
                const incomplete = old.standardNodes.some(n => n.sha && n.template === undefined);
                if (incomplete || old.rules !== TEMPLATE_RULES || blocks.length !== old.standardNodes.length) {
                    needsStandardRefresh = true;
                } else {
                    const versionChecks = await Promise.all(
                        blocks.map(async (block) => {
                            const oldSha = oldShaMap.get(resourceKey(block.uniqueId, block.tags));
                            if (!oldSha) return true;
                            try {
                                const versions = await this.client.getVersions(ns.name, 'standards', block.id, block.tags);
                                if (versions.length === 0) return true;
                                return versions[versions.length - 1] !== oldSha;
                            } catch {
                                // Assume changed on network error to avoid masking real updates
                                return true;
                            }
                        })
                    );
                    needsStandardRefresh = versionChecks.some(Boolean);
                }
            } catch { /* keep cached standards */ }

            if (needsStandardRefresh) {
                changed = true;
                updated.push(await this.fetchNamespace(ns.name));
            } else {
                // Standards unchanged — re-fetch patterns and ADRs (lightweight).
                // Start with old data so partial failures preserve cached content.
                const refreshed: HubNamespace = { ...old };
                await this.fetchPatterns(refreshed);
                const patternsChanged = refreshed.patterns.length !== old.patterns.length ||
                    refreshed.patterns.some((p, i) => p.id !== old.patterns[i]?.id || p.sha !== old.patterns[i]?.sha);
                if (patternsChanged) changed = true;
                updated.push(refreshed);
            }
        }

        if (updated.length !== this.namespaces.length) changed = true;

        this.namespaces = updated;
        return { changed };
    }

    private async fetchNamespace(nsName: string): Promise<HubNamespace> {
        const namespace: HubNamespace = { name: nsName, standardNodes: [], patterns: [], rules: TEMPLATE_RULES };

        try {
            const blocks = await this.client.getResources(nsName, 'standards');
            const versionResults = await Promise.all(
                blocks.map((block) =>
                    this.client.getVersions(nsName, 'standards', block.id, block.tags)
                        .then((versions) => ({ block, versions }))
                        .catch(() => ({ block, versions: [] as string[] }))
                )
            );
            const contentResults = await Promise.all(
                versionResults.map(async ({ block, versions }) => {
                    const latestSha = versions.length > 0 ? versions[versions.length - 1] : undefined;
                    let nodeType = 'service';
                    let displayName = block.name || humanize(block.uniqueId);
                    let controls: Record<string, unknown> = {};
                    let template: Record<string, unknown> | null | undefined;
                    if (latestSha) {
                        try {
                            const content = await this.client.getResourceAtVersion(
                                nsName, 'standards', block.id, latestSha, block.tags
                            ) as Record<string, unknown>;
                            const node = paletteTemplateOf(content);
                            template = node ?? null;
                            nodeType = text(node?.['node-type']) ?? nodeType;
                            displayName = text(node?.name) ?? text(content?.title) ?? displayName;
                            if (node?.controls && typeof node.controls === 'object') {
                                controls = node.controls as Record<string, unknown>;
                                await this.pinControlVersions(controls);
                            }
                        } catch { /* fallback */ }
                    }
                    return { block, latestSha, versions, nodeType, displayName, controls, template };
                })
            );
            for (const { block, latestSha, versions, nodeType, displayName, controls, template } of contentResults) {
                namespace.standardNodes.push({
                    id: block.uniqueId || block.id, name: displayName,
                    controls, nodeType, template, namespace: nsName, sha: latestSha, versions, hubId: block.id, tags: block.tags,
                });
            }
        } catch { /* namespace may not have standards */ }

        await this.fetchPatterns(namespace);

        return namespace;
    }

    private async fetchPatterns(namespace: HubNamespace): Promise<void> {
        const nsName = namespace.name;
        const newPatterns: typeof namespace.patterns = [];
        try {
            const patterns = await this.client.getResources(nsName, 'patterns');
            const patResults = await Promise.all(
                patterns.map((pat) =>
                    this.client.getVersions(nsName, 'patterns', pat.id, pat.tags)
                        .then((versions) => ({ pat, versions }))
                        .catch(() => ({ pat, versions: [] as string[] }))
                )
            );
            for (const { pat, versions } of patResults) {
                const latestSha = versions.length > 0 ? versions[versions.length - 1] : undefined;
                if (!latestSha) continue;
                try {
                    const content = await this.client.getResourceAtVersion(nsName, 'patterns', pat.id, latestSha, pat.tags) as Record<string, unknown>;
                    newPatterns.push({
                        id: pat.uniqueId || pat.id,
                        name: (content.title as string) || pat.name || humanize(pat.uniqueId),
                        description: (content.description as string) || '',
                        category: (content.category as string) || (content['x-category'] as string) || nsName,
                        schema: content,
                        sha: latestSha,
                    });
                } catch { /* skip individual pattern */ }
            }
            namespace.patterns = newPatterns;
        } catch { /* namespace may not have patterns — keeps existing */ }
    }

    getAllStandardNodes(selectedNamespaces: string[]): StandardNodeDef[] {
        const filtered = this.namespaces.filter((ns) => selectedNamespaces.includes(ns.name));
        // The cache keeps every Standard, to see which ones change. Only node definitions leave it.
        return filtered.flatMap((ns) => ns.standardNodes.filter((n) => n.template));
    }

    getAllPatterns(selectedNamespaces: string[]): PatternEntry[] {
        const filtered = this.namespaces.filter((ns) => selectedNamespaces.includes(ns.name));
        return filtered.flatMap((ns) => ns.patterns);
    }

    async pinControlVersions(controls: Record<string, unknown>): Promise<void> {
        const tasks: Array<{
            req: Record<string, unknown>;
            url: string;
            identity?: { hubId?: string; path?: string; variant?: string };
        }> = [];
        for (const ctrl of Object.values(controls)) {
            if (!ctrl || typeof ctrl !== 'object') continue;
            const c = ctrl as Record<string, unknown>;
            for (const req of requirementsOf(c) as unknown as Array<Record<string, unknown>>) {
                const url = req['requirement-url'];
                if (typeof url !== 'string' || !url.includes(':controls:') || url.includes('@')) continue;
                const parts = url.split(':');
                if (parts.length !== 3 || parts[1] !== 'controls') continue;
                const identity = c['hubIdentity'] as
                    | { hubId?: string; path?: string; variant?: string }
                    | undefined;
                tasks.push({ req, url, identity });
            }
        }
        await Promise.all(tasks.map(async ({ req, url, identity }) => {
            try {
                const [domain, , controlName] = url.split(':');
                const tags = tagsFromIdentity(identity);
                const resolved = identity?.hubId
                    ? { id: identity.hubId, domain, tags }
                    : await this.client.resolveControlId(domain, controlName, tags);
                const versions = await this.client.getRequirementVersions(resolved.domain, resolved.id, tags ?? resolved.tags);
                if (versions.length > 0) {
                    req['requirement-url'] = `${url}@${versions[versions.length - 1]}`;
                }
            } catch { /* keep unversioned */ }
        }));
    }
}

/** A Standard can hold any JSON, and the palette needs a string. */
const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined);

export function humanize(slug: string): string {
    return slug
        .replace(/[-_]/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase());
}
