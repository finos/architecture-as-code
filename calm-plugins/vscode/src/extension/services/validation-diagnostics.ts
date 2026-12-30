import * as vscode from 'vscode';
import * as nodePath from 'path';
import { calmStatus } from './calm-document';
import { createLocator } from './issue-locator';
import type { HubClient } from './hub-client';
import { isControlRef } from './control-curie';
import { loadLocalSchemas } from './local-schemas';
import { loadPatternSchema } from './pattern-schema';
import { resolveRequirement } from './requirement-resolver';
import { WorkspaceAssetService } from './workspace-asset-service';
import { namesPattern } from '../../core/calm-schemas';
import { getReferencedNodeIds } from '../../core/helpers';
import type { CanvasProblems } from '../types/messages';
import type { LocalSchema } from '../../core/local-schema';
import { getRequirementIdentity, requirementCacheKey, type ControlEntry } from '../../webview/panels/control-metadata';
import { validateArchitecture, validateControls, type HostIssue, type ResolvedRequirements } from '../../webview/utils/validation';
import type { CalmArchitecture } from '../../webview/transforms/calm-editor-transformer';

/** Long enough that a half-typed value is not reported. */
export const TYPING_DELAY_MS = 500;
export const DEFAULT_DELAY_MS = 100;

const SEVERITY = {
    error: vscode.DiagnosticSeverity.Error,
    warning: vscode.DiagnosticSeverity.Warning,
    info: vscode.DiagnosticSeverity.Information,
};

export interface ValidationResult {
    issues: HostIssue[];
    canvas: CanvasProblems;
}

/** A standard node, as far as validation needs it. */
export interface StandardControls {
    id?: string;
    controls?: Record<string, unknown>;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === 'object' && !Array.isArray(value);

/** A `.calm.json` file can also hold a pattern or a timeline, which the engine does not validate. */
function isArchitecture(document: unknown): document is CalmArchitecture {
    if (!isObject(document) || Array.isArray(document.moments)) return false;
    return Array.isArray(document.nodes) || !isObject(document.properties);
}

const nodesOf = (architecture: CalmArchitecture): unknown[] =>
    Array.isArray(architecture.nodes) ? architecture.nodes : [];

const ownControls = (owner: unknown): ControlEntry[] =>
    isObject(owner) && isObject(owner.controls) ? (Object.values(owner.controls) as ControlEntry[]) : [];

const sourceOf = (node: unknown): string | undefined => {
    const metadata = isObject(node) ? node.metadata : undefined;
    const source = isObject(metadata) ? metadata['source-standard-node'] : undefined;
    return typeof source === 'string' ? source : undefined;
};

interface Inherited {
    /** The index of the node in the document. */
    index: number;
    source: string;
    node: Record<string, unknown>;
}

/** The nodes that name a standard node and have no controls of their own, with its controls. */
function inheritingNodes(architecture: CalmArchitecture, standardNodes: StandardControls[]): Inherited[] {
    return nodesOf(architecture).flatMap((node, index) => {
        const source = sourceOf(node);
        if (!source || !isObject(node) || ownControls(node).length > 0) return [];
        const controls = standardNodes.find((standard) => standard.id === source)?.controls;
        return controls ? [{ index, source, node: { ...node, controls } }] : [];
    });
}

/** Inherited controls are not in the document, so their issues point at the node. */
function inheritedIssues(inherited: Inherited[], requirements: ResolvedRequirements): HostIssue[] {
    return inherited.flatMap(({ index, source, node }) =>
        validateControls({ nodes: [node] } as unknown as CalmArchitecture, requirements).map((issue) => ({
            ...issue,
            message: `${issue.message} (inherited from standard node "${source}")`,
            path: `/nodes/${index}`,
        })));
}

const workspaceRoots = () => (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath);

const externalAssetsPath = () => vscode.workspace.getConfiguration('calm').get<string>('externalAssetsPath')?.trim();

/** The ids of the nodes that a relationship connects. It can be malformed. */
function connectedNodes(architecture: CalmArchitecture, relationshipId: string): string[] {
    const relationships: unknown = architecture.relationships;
    if (!Array.isArray(relationships)) return [];
    try {
        const relationship = relationships.find((r) => isObject(r) && r['unique-id'] === relationshipId);
        return relationship ? getReferencedNodeIds(relationship as never) : [];
    } catch {
        return [];
    }
}

function canvasProblems(issues: HostIssue[], architecture: CalmArchitecture, controls: number): CanvasProblems {
    const problems: CanvasProblems = {
        nodes: Object.create(null),
        errors: 0,
        warnings: 0,
        checked: { nodes: nodesOf(architecture).length, controls },
    };
    for (const issue of issues) {
        if (issue.severity === 'info') continue;
        const list = issue.severity === 'error' ? 'errors' : 'warnings';
        problems[list]++;
        const ids = issue.nodeId
            ? [issue.nodeId]
            : issue.relationshipId ? connectedNodes(architecture, issue.relationshipId) : [];
        for (const id of new Set(ids)) {
            (problems.nodes[id] ??= { errors: [], warnings: [] })[list].push(issue.message);
        }
    }
    return problems;
}

/** Reports CALM validation in the Problems panel, with or without the canvas open. */
export class ValidationDiagnostics implements vscode.Disposable {
    private readonly collection = vscode.languages.createDiagnosticCollection('calm');
    private readonly disposables: vscode.Disposable[] = [this.collection];
    private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
    /** The latest run for each document, so that an older one that ends later is dropped. */
    private readonly runs = new Map<string, number>();
    private run = 0;
    private readonly results = new Map<string, ValidationResult>();
    private readonly listeners = new Set<(uri: vscode.Uri) => void>();
    /** The document that the canvas shows. It keeps its results with no editor tab. */
    private canvasUri: vscode.Uri | undefined;
    private refreshTimer: ReturnType<typeof setTimeout> | undefined;
    private hub: HubClient | undefined;

    // What validation reads besides the document. `refresh` clears all of it.
    private localSchemas: Promise<LocalSchema[]> | undefined;
    private localAssets: Promise<WorkspaceAssetService> | undefined;
    private readonly patternSchemas = new Map<string, Promise<string | undefined>>();
    private readonly requirements = new Map<string, ReturnType<typeof resolveRequirement>>();

    constructor(
        private readonly log: (message: string) => void,
        private readonly hubStandardNodes: () => StandardControls[] = () => [],
    ) {}

    start(): void {
        const watcher = vscode.workspace.createFileSystemWatcher('**/*.json');
        const onFile = (uri: vscode.Uri) => {
            if (!uri.fsPath.split(nodePath.sep).includes('node_modules')) this.scheduleRefresh();
        };

        this.disposables.push(
            watcher,
            watcher.onDidChange(onFile),
            watcher.onDidCreate(onFile),
            watcher.onDidDelete(onFile),
            vscode.workspace.onDidOpenTextDocument((document) => this.schedule(document)),
            vscode.workspace.onDidChangeTextDocument(({ document, contentChanges }) => {
                if (contentChanges.length > 0) this.schedule(document, TYPING_DELAY_MS);
            }),
            vscode.window.onDidChangeActiveTextEditor((editor) => editor && this.schedule(editor.document)),
            // A pattern or a schema outside the workspace has no watcher.
            vscode.workspace.onDidSaveTextDocument((document) => {
                if (document.uri.fsPath.endsWith('.json')) this.scheduleRefresh();
            }),
            vscode.workspace.onDidCloseTextDocument((document) => {
                if (document.uri.toString() !== this.canvasUri?.toString()) this.clear(document.uri);
            }),
            // VS Code closes a document some time after its last tab.
            vscode.window.tabGroups.onDidChangeTabs(({ closed }) => {
                for (const { input } of closed) {
                    if (input instanceof vscode.TabInputText && !this.isShown(input.uri)) this.clear(input.uri);
                }
            }),
            vscode.workspace.onDidChangeConfiguration((event) => {
                if (event.affectsConfiguration('calm')) this.scheduleRefresh();
            }),
        );
        vscode.workspace.textDocuments.forEach((document) => this.schedule(document));
    }

    setHubClient(hub: HubClient | undefined): void {
        this.hub = hub;
        this.refresh();
    }

    onDidValidate(listener: (uri: vscode.Uri) => void): vscode.Disposable {
        this.listeners.add(listener);
        return { dispose: () => this.listeners.delete(listener) };
    }

    resultFor(uri: vscode.Uri): ValidationResult | undefined {
        return this.results.get(uri.toString());
    }

    setCanvasDocument(document: vscode.TextDocument | undefined): void {
        const previous = this.canvasUri;
        this.canvasUri = document?.uri;
        if (previous?.toString() === this.canvasUri?.toString()) return;
        // VS Code can have removed the previous document by now, so clear by its URI.
        if (previous && !this.hasTab(previous)) this.clear(previous);
        if (document) this.schedule(document);
    }

    /** Validates the shown documents again, when the Hub standard nodes change. */
    revalidate(): void {
        for (const document of vscode.workspace.textDocuments) {
            if (this.isShown(document.uri)) this.schedule(document);
        }
    }

    dispose(): void {
        this.listeners.clear();
        clearTimeout(this.refreshTimer);
        this.timers.forEach(clearTimeout);
        this.timers.clear();
        this.runs.clear();
        this.disposables.forEach((d) => d.dispose());
    }

    private isShown(uri: vscode.Uri): boolean {
        return uri.toString() === this.canvasUri?.toString() || this.hasTab(uri);
    }

    private publish(uri: vscode.Uri, result?: ValidationResult, diagnostics: vscode.Diagnostic[] = []): void {
        if (result) {
            this.results.set(uri.toString(), result);
            this.collection.set(uri, diagnostics);
        } else {
            this.results.delete(uri.toString());
            this.collection.delete(uri);
        }
        this.listeners.forEach((listener) => listener(uri));
    }

    private hasTab(uri: vscode.Uri): boolean {
        return vscode.window.tabGroups.all.some((group) =>
            group.tabs.some(({ input }) => input instanceof vscode.TabInputText && input.uri.toString() === uri.toString()));
    }

    private scheduleRefresh(): void {
        clearTimeout(this.refreshTimer);
        this.refreshTimer = setTimeout(() => this.refresh(), DEFAULT_DELAY_MS);
    }

    private refresh(): void {
        this.localSchemas = undefined;
        this.localAssets = undefined;
        this.patternSchemas.clear();
        this.requirements.clear();
        for (const document of vscode.workspace.textDocuments) {
            // A document whose tab was closed stays in memory, and must stay cleared.
            if (this.collection.has(document.uri) || this.isShown(document.uri)) this.schedule(document);
        }
    }

    private schedule(document: vscode.TextDocument, delay = DEFAULT_DELAY_MS): void {
        // Other schemes are copies, such as the old side of a Git diff.
        const { scheme, fsPath } = document.uri;
        if (scheme !== 'file' && scheme !== 'untitled') return;

        const key = document.uri.toString();
        this.cancel(key);
        // Undefined is text that does not parse, which keeps its results.
        if (calmStatus(document) === false) {
            if (this.results.has(key)) this.publish(document.uri);
            return;
        }
        this.timers.set(key, setTimeout(() => {
            this.timers.delete(key);
            this.validate(document).catch((err) => this.log(`Cannot validate '${fsPath}': ${String(err)}`));
        }, delay));
    }

    private clear(uri: vscode.Uri): void {
        this.cancel(uri.toString());
        this.publish(uri);
    }

    /** Stops the check that waits for the document, and drops the one that runs. */
    private cancel(key: string): void {
        clearTimeout(this.timers.get(key));
        this.timers.delete(key);
        this.runs.delete(key);
    }

    private async validate(document: vscode.TextDocument): Promise<void> {
        const key = document.uri.toString();
        const run = ++this.run;
        this.runs.set(key, run);

        const text = document.getText();
        let architecture: unknown;
        try {
            architecture = JSON.parse(text);
        } catch {
            // VS Code reports the syntax error. The last results stay until the text parses again.
            if (!text.trim()) this.publish(document.uri);
            return;
        }
        if (!isArchitecture(architecture)) {
            this.publish(document.uri);
            return;
        }

        const inherited = inheritingNodes(architecture, await this.loadStandardNodes(architecture));
        const controls = [architecture, ...nodesOf(architecture), ...inherited.map((i) => i.node)].flatMap(ownControls);
        const [localSchemas, patternSchema, requirements] = await Promise.all([
            this.loadSchemas(),
            this.loadPattern((architecture as Record<string, unknown>).$schema, document),
            this.loadRequirements(controls),
        ]);
        // The document changed or closed while its references loaded.
        if (this.runs.get(key) !== run) return;

        const issues = [
            ...validateArchitecture(architecture, requirements, { patternSchema, localSchemas }),
            ...inheritedIssues(inherited, requirements),
        ];
        const result = { issues, canvas: canvasProblems(issues, architecture, controls.length) };
        this.publish(document.uri, result, this.toDiagnostics(issues, document, text));
    }

    private toDiagnostics(issues: HostIssue[], document: vscode.TextDocument, text: string): vscode.Diagnostic[] {
        const locate = createLocator(text);
        const range = (pointer?: string, property?: string) => {
            const { offset, length } = locate(pointer, property);
            return new vscode.Range(document.positionAt(offset), document.positionAt(offset + length));
        };
        return issues.map((issue) => {
            const diagnostic = new vscode.Diagnostic(range(issue.path, issue.property), issue.message, SEVERITY[issue.severity]);
            diagnostic.source = 'CALM';
            if (issue.relatedPath) {
                const location = new vscode.Location(document.uri, range(issue.relatedPath));
                diagnostic.relatedInformation = [new vscode.DiagnosticRelatedInformation(location, 'First use')];
            }
            return diagnostic;
        });
    }

    private loadSchemas(): Promise<LocalSchema[]> {
        this.localSchemas ??= loadLocalSchemas(
            vscode.workspace.getConfiguration('calm').get<string[]>('schemas.additionalFolders') ?? [],
            workspaceRoots(),
            this.log,
        );
        return this.localSchemas;
    }

    private loadPattern(ref: unknown, document: vscode.TextDocument): Promise<string | undefined> {
        if (!namesPattern(ref)) return Promise.resolve(undefined);
        const baseDir = nodePath.dirname(document.uri.fsPath);
        const key = `${baseDir}\n${ref}`;
        let schema = this.patternSchemas.get(key);
        if (!schema) {
            const external = externalAssetsPath();
            schema = loadPatternSchema(ref, {
                baseDir,
                roots: [...workspaceRoots(), ...(external ? [external] : [])],
                hub: this.hub,
            }).catch((err) => {
                this.log(`Cannot load pattern '${ref}': ${String(err)}`);
                return undefined;
            });
            this.patternSchemas.set(key, schema);
        }
        return schema;
    }

    private loadAssets(): Promise<WorkspaceAssetService> {
        if (!this.localAssets) {
            const assets = new WorkspaceAssetService(workspaceRoots()[0] ?? '');
            this.localAssets = assets.scanAll().then(() => assets);
        }
        return this.localAssets;
    }

    private async loadStandardNodes(architecture: CalmArchitecture): Promise<StandardControls[]> {
        if (!nodesOf(architecture).some(sourceOf)) return [];
        const assets = await this.loadAssets();
        return [...(assets.getStandardNodes() as StandardControls[]), ...this.hubStandardNodes()];
    }

    private async loadRequirements(controls: ControlEntry[]): Promise<ResolvedRequirements> {
        const resolved: ResolvedRequirements = {};
        const refs = controls.flatMap((control) => {
            const requirements: unknown = control?.requirements;
            return Array.isArray(requirements)
                ? requirements.map((requirement) => ({ control, ref: requirement?.['requirement-url'] as unknown }))
                : [];
        });
        await Promise.all(refs.map(async ({ control, ref }) => {
            if (typeof ref !== 'string' || !isControlRef(ref)) return;
            const identity = getRequirementIdentity(control, ref);
            const key = requirementCacheKey(ref, identity);
            let result = this.requirements.get(key);
            if (!result) {
                result = resolveRequirement(ref, identity, {
                    roots: workspaceRoots(),
                    externalPath: externalAssetsPath(),
                    hub: this.hub,
                    localControls: async () => (await this.loadAssets()).getControls(),
                }).catch((err) => ({ parsed: null, warnings: [String(err)] }));
                this.requirements.set(key, result);
            }
            const { parsed } = await result;
            if (parsed) resolved[key] = parsed;
        }));
        return resolved;
    }
}
