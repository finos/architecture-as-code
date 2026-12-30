import * as vscode from 'vscode';
import * as path from 'path';
import { isRealPathInside } from './path-resolver';
import { parseRequirementSchema } from './requirement-parser';
import type { StandardNodeDef, LocalControlDef, PatternEntry } from '../../core/asset-types';

export type { StandardNodeDef, LocalControlDef, PatternEntry };

// A file can hold any JSON, and the palettes call string methods on these fields
function textOr(value: unknown, fallback: string): string {
    return typeof value === 'string' ? value : fallback;
}

export class WorkspaceAssetService {
    private standardNodes: StandardNodeDef[] = [];
    private patterns: PatternEntry[] = [];
    private controls: LocalControlDef[] = [];
    private watchers: vscode.FileSystemWatcher[] = [];
    private debounceTimer: ReturnType<typeof setTimeout> | null = null;

    constructor(private readonly workspaceRoot: string) {}

    private getRoots(): vscode.Uri[] {
        const roots: vscode.Uri[] = [];
        for (const folder of vscode.workspace.workspaceFolders ?? []) {
            roots.push(folder.uri);
        }
        const externalPath = vscode.workspace
            .getConfiguration('calm')
            .get<string>('externalAssetsPath');
        if (externalPath?.trim()) {
            roots.push(vscode.Uri.file(externalPath.trim()));
        }
        return roots;
    }

    /** The search follows links, so it can find a file outside the root. */
    private async findFiles(root: vscode.Uri, glob: string): Promise<vscode.Uri[]> {
        const files = await vscode.workspace.findFiles(new vscode.RelativePattern(root, glob));
        return files.filter((file) => isRealPathInside(file.fsPath, root.fsPath));
    }

    async scanAll(): Promise<void> {
        // Controls must be scanned before standard nodes so that
        // control-ref resolution can use the scanned local controls.
        await this.scanControls();
        await Promise.all([
            this.scanStandardNodes(),
            this.scanPatterns(),
        ]);
    }

    getStandardNodes(): StandardNodeDef[] {
        return this.standardNodes;
    }
    getPatterns(): PatternEntry[] {
        return this.patterns;
    }
    getControls(): LocalControlDef[] {
        return this.controls;
    }

    registerWatchers(
        context: vscode.ExtensionContext,
        onRescan: () => void
    ): void {
        const globs = [
            'standard-nodes/**/*.{calm.json,architecture.json}',
            'patterns/**/*.pattern.json',
            'controls/**/*.json',
        ];

        const roots = this.getRoots();
        for (const root of roots) {
            for (const glob of globs) {
                const watcher = vscode.workspace.createFileSystemWatcher(
                    new vscode.RelativePattern(root, glob)
                );
                watcher.onDidChange(() => this.debouncedRescan(onRescan));
                watcher.onDidCreate(() => this.debouncedRescan(onRescan));
                watcher.onDidDelete(() => this.debouncedRescan(onRescan));
                this.watchers.push(watcher);
                context.subscriptions.push(watcher);
            }
        }
    }

    private debouncedRescan(onRescan: () => void): void {
        if (this.debounceTimer) clearTimeout(this.debounceTimer);
        this.debounceTimer = setTimeout(async () => {
            await this.scanAll();
            onRescan();
        }, 500);
    }

    private async scanControls(): Promise<void> {
        const controls: LocalControlDef[] = [];
        const seen = new Set<string>();

        for (const root of this.getRoots()) {
            // Any `controls/**/*.json` is considered; parseRequirementSchema
            // below skips files that aren't valid control requirements.
            const files = await this.findFiles(root, 'controls/**/*.json');
            for (const file of files) {
                const relativePath = this.toRelativeUrl(root, file);
                // Multi-root: the first root to yield a given relative path wins.
                if (seen.has(relativePath)) continue;
                try {
                    const bytes = await vscode.workspace.fs.readFile(file);
                    const schema = JSON.parse(
                        Buffer.from(bytes).toString('utf-8')
                    );
                    const id = path
                        .basename(file.fsPath)
                        .replace(/(\.requirement)?\.json$/, '');
                    const title = typeof schema.title === 'string' ? schema.title : id;
                    const desc = typeof schema.description === 'string' ? schema.description : id;
                    const fallbackIdentity = { controlId: id, name: title, description: desc };
                    const { parsed } = parseRequirementSchema(schema, fallbackIdentity);
                    if (!parsed) continue;
                    seen.add(relativePath);
                    // Derive domain from subdirectory: controls/{domain}/{name}.json
                    const segments = relativePath.replace(/\\/g, '/').split('/');
                    const domain = segments[0] === 'controls' && segments.length > 2
                        ? segments[1]
                        : undefined;
                    controls.push({
                        id,
                        controlId: parsed.identity.controlId,
                        name: parsed.identity.name,
                        description: parsed.identity.description,
                        filePath: file.fsPath,
                        relativePath,
                        domain,
                    });
                } catch {
                    /* skip malformed requirement files */
                }
            }
        }

        this.controls = controls;
    }

    private async scanStandardNodes(): Promise<void> {
        const nodes: StandardNodeDef[] = [];
        const seen = new Set<string>();
        const roots = this.getRoots();

        for (const root of roots) {
            const globs = ['standard-nodes/**/*.{calm.json,architecture.json}'];

            for (const pattern of globs) {
                const files = await this.findFiles(root, pattern);
                for (const file of files) {
                    try {
                        const content =
                            await vscode.workspace.fs.readFile(file);
                        const json = JSON.parse(
                            Buffer.from(content).toString('utf-8')
                        );
                        if (
                            json.nodes &&
                            Array.isArray(json.nodes) &&
                            json.nodes.length > 0
                        ) {
                            const node = json.nodes[0];
                            const metadata = (node.metadata ?? {}) as Record<
                                string,
                                unknown
                            >;
                            const id = this.stem(file);
                            if (seen.has(id)) continue;
                            seen.add(id);

                            const category =
                                this.extractCategoryPath(file, 'standard-nodes')[0] ||
                                'General';
                            const categoryPath = this.extractCategoryPath(file, 'standard-nodes');

                            nodes.push({
                                id,
                                name: textOr(node.name, id),
                                behaviour:
                                    metadata['standard-node-behaviour'] ===
                                    'apply-controls-on-drop'
                                        ? 'apply-controls-on-drop'
                                        : 'create-node',
                                controls: node.controls ?? {},
                                category,
                                categoryPath: categoryPath.length > 0 ? categoryPath : undefined,
                                nodeType: textOr(node['node-type'], 'system'),
                                description: typeof node.description === 'string' ? node.description : undefined,
                            });
                        }
                    } catch {
                        /* skip invalid files */
                    }
                }
            }
        }

        this.standardNodes = nodes;
    }

    private toRelativeUrl(root: vscode.Uri, file: vscode.Uri): string {
        return path
            .relative(root.fsPath, file.fsPath)
            .split(path.sep)
            .join('/');
    }

    private stem(uri: vscode.Uri): string {
        const base = path.basename(uri.fsPath);
        return base.replace(/\.(calm|architecture)\.json$/, '');
    }

    private extractCategoryPath(uri: vscode.Uri, baseFolder: string): string[] {
        const parts = uri.path.split('/');
        const baseIdx = parts.findIndex((p) => p === baseFolder);
        if (baseIdx >= 0 && baseIdx + 1 < parts.length - 1) {
            const pathParts = parts.slice(baseIdx + 1, -1);
            return pathParts
                .filter((p) => p.length > 0)
                .map((p) => p.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()));
        }
        return [];
    }

    private async scanPatterns(): Promise<void> {
        const patterns: PatternEntry[] = [];
        const seen = new Set<string>();

        for (const root of this.getRoots()) {
            const files = await this.findFiles(root, 'patterns/**/*.pattern.json');
            for (const file of files) {
                try {
                    const content = await vscode.workspace.fs.readFile(file);
                    const json = JSON.parse(
                        Buffer.from(content).toString('utf-8')
                    );
                    const fileName = path.basename(file.fsPath);
                    // A file named `.pattern.json` needs an ID too
                    const id = fileName.replace(/\.pattern\.json$/, '') || fileName;
                    if (seen.has(id)) continue;
                    seen.add(id);
                    patterns.push({
                        id,
                        name: textOr(json.title, id),
                        description: textOr(json.description, ''),
                        category: textOr(json.category ?? json['x-category'], 'general'),
                        schema: json,
                    });
                } catch {
                    /* skip invalid pattern files */
                }
            }
        }

        this.patterns = patterns;
    }

    dispose(): void {
        if (this.debounceTimer) clearTimeout(this.debounceTimer);
        for (const watcher of this.watchers) watcher.dispose();
        this.watchers = [];
    }
}
