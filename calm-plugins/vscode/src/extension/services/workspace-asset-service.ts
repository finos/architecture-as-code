import * as vscode from 'vscode';
import * as path from 'path';
import { isRealPathInside } from './path-resolver';
import { parseRequirementSchema } from './requirement-parser';
import { nodeTemplateOf, paletteTemplateOf } from '../../core/node-template';
import type { StandardNodeDef, LocalControlDef, PatternEntry } from '../../core/asset-types';

export type { StandardNodeDef, LocalControlDef, PatternEntry };

/** Where node definitions are, first one first: a file in `standards/` wins over one of the same name. */
const NODE_FOLDERS = ['standards', 'standard-nodes'] as const;
const nodeGlob = (folder: string) => `${folder}/**/*.json`;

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
            ...NODE_FOLDERS.map(nodeGlob),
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
        const nodes = new Map<string, { node: StandardNodeDef; root: vscode.Uri }>();
        // The shared folder can also be a folder of the workspace
        const scanned = new Set<string>();

        for (const root of this.getRoots()) {
            for (const folder of NODE_FOLDERS) {
                const files = await this.findFiles(root, nodeGlob(folder));
                for (const file of files.sort((a, b) => a.fsPath.localeCompare(b.fsPath))) {
                    if (scanned.has(file.fsPath)) continue;
                    scanned.add(file.fsPath);
                    try {
                        const content = await vscode.workspace.fs.readFile(file);
                        const json = JSON.parse(Buffer.from(content).toString('utf-8'));
                        // An old file in `standard-nodes/` can hold more than one node
                        const node = folder === 'standards' ? paletteTemplateOf(json) : nodeTemplateOf(json);
                        if (!node) continue;
                        const id = this.stem(file);
                        // A file with no name before its extension cannot be linked to
                        if (!id) continue;
                        const winner = nodes.get(id);
                        if (winner) {
                            // A path in another root is not one that the user would look for in this one
                            (winner.node.hides ??= []).push(root === winner.root ? this.toRelativeUrl(root, file) : file.fsPath);
                            continue;
                        }

                        const categoryPath = this.extractCategoryPath(this.toRelativeUrl(root, file));
                        nodes.set(id, {
                            root,
                            node: {
                                id,
                                name: textOr(node.name, textOr(json.title, id)),
                                controls: (node.controls ?? {}) as Record<string, unknown>,
                                category: categoryPath[0] ?? 'General',
                                categoryPath: categoryPath.length > 0 ? categoryPath : undefined,
                                nodeType: textOr(node['node-type'], 'system'),
                                description: typeof node.description === 'string' ? node.description : undefined,
                                filePath: file.fsPath,
                                template: node,
                            },
                        });
                    } catch {
                        /* skip invalid files */
                    }
                }
            }
        }

        this.standardNodes = [...nodes.values()].map(({ node }) => node);
    }

    private toRelativeUrl(root: vscode.Uri, file: vscode.Uri): string {
        return path
            .relative(root.fsPath, file.fsPath)
            .split(path.sep)
            .join('/');
    }

    private stem(uri: vscode.Uri): string {
        return path.basename(uri.fsPath).replace(/(\.calm|\.architecture)?\.json$/, '');
    }

    /** The folders between the node folder and the file, as headings. */
    private extractCategoryPath(relativePath: string): string[] {
        return relativePath
            .split('/')
            .slice(1, -1)
            .map((p) => p.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()));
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
