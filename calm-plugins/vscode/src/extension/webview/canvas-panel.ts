import * as vscode from 'vscode';
import type { StandardViewer } from '../services/standard-viewer';
import { isHubUrl, referenceOfHubUrl, splitReference } from '../../core/definition-link';
import * as crypto from 'crypto';
import * as nodePath from 'path';
import { isCalmFile } from '../services/calm-document';
import { changedLines } from '../services/changed-lines';
import { getWebviewHtml } from './html-provider';
import { SyncCoordinator } from '../services/sync-coordinator';
import { EditorSelectionSync } from '../services/editor-selection-sync';
import { WorkspaceAssetService } from '../services/workspace-asset-service';
import { DiagramExportService } from '../services/diagram-export-service';
import { HubClient, describeHubError, tagsFromIdentity, type Tags } from '../services/hub-client';
import { HubAssetService, type HubNamespace } from '../services/hub-asset-service';
import { ControlAssetService, LOCAL_DOMAIN } from '../services/control-asset-service';
import { resolveSelectedNamespaces } from '../services/namespace-selection';
import { ShaCacheService } from '../services/sha-cache-service';
import { SvgImportService } from '../services/svg-import';
import {
    parseRequirementSchema,
    type ParseResult,
} from '../services/requirement-parser';
import {
    parseCanonicalControlUrl,
    parseControlCurie,
} from '../services/control-curie';
import { resolveLocalPath, resolveSafeWritePath } from '../services/path-resolver';
import { buildArchitecturePattern } from '../services/pattern-export';
import { loadPatternSchema } from '../services/pattern-schema';
import { loadLocalSchemas } from '../services/local-schemas';
import { resolveRequirement } from '../services/requirement-resolver';
import { nodeTemplateOf, paletteTemplateOf } from '../../core/node-template';
import type { StandardControls, ValidationDiagnostics } from '../services/validation-diagnostics';
import type {
    ExtToWebviewMessage,
    ReadStandard,
    StandardIdentity,
    WebviewToExtMessage,
} from '../types/messages';


function shortHash(input: string): string {
    return crypto.createHash('sha256').update(input.trim().toLowerCase()).digest('hex').slice(0, 8);
}

const describeError = describeHubError;

/** Line endings and the final newline are the editor's, not a change. */
const comparable = (text: string) => text.replace(/\r\n/g, '\n').trimEnd();

/** How long the typing in the editor must stop before the canvas reads the document again. */
const TEXT_CHANGE_DELAY_MS = 300;

function isWritable(text: string): boolean {
    try {
        if (text.trim()) JSON.parse(text);
        return true;
    } catch {
        return false;
    }
}

/** The Hub namespaces that the user's settings select. */
function selectedNamespaces(service: HubAssetService | undefined) {
    const all = service?.getNamespaces().map((ns) => ns.name) ?? [];
    const selection = vscode.workspace.getConfiguration('calm.hub').get<string[]>('selectedNamespaces');
    return resolveSelectedNamespaces(all, selection);
}

/** A pattern is a file that anyone can write, so it cannot start any number of requests. */
const MAX_PATTERN_STANDARDS = 50;

/** A single-folder `.json` filename for `saveStandardNode` and `savePattern` messages. A node Standard has a CALM Hub name. */
const SAFE_STANDARD_NODE_FILENAME = /^[a-z][a-z0-9-]*\.json$/;
const SAFE_PATTERN_FILENAME = /^[^/\\]+\.pattern\.json$/i;

function isSafeAssetFilename(filename: string, pattern: RegExp): boolean {
    return typeof filename === 'string' && filename.length > 0 && !filename.includes('..') && pattern.test(filename);
}

/**
 * Cache key of one file of a name or of a storage ID. It is a hash, as the cache writes some
 * characters as `_`. An empty selector is not an absent one.
 */
function cacheSlug(by: 'name' | 'id', value: string, tags?: Tags): string {
    const file = JSON.stringify([by, value, tags?.path ?? null, tags?.variant ?? null]);
    return crypto.createHash('sha256').update(file).digest('hex');
}

export class CanvasPanel {
    private panel: vscode.WebviewPanel | undefined;
    private disposables: vscode.Disposable[] = [];
    private disposeCallbacks: Array<() => void> = [];
    private rootDocument: vscode.TextDocument | undefined;
    private currentDocument: vscode.TextDocument | undefined;
    private currentReadonly = false;
    private readonlyPath: string | undefined;
    /** Host-owned drill stack: webview `drillUp` selects by index and cannot supply arbitrary paths. */
    private drillStack: Array<{ filePath: string; readonly: boolean }> = [];
    private navigation: Promise<void> = Promise.resolve();
    private navigations = new AbortController();
    private editorViewColumn: vscode.ViewColumn = vscode.ViewColumn.One;
    private syncCoordinator = new SyncCoordinator();
    private selectionSync = new EditorSelectionSync(
        () => this.shownUri(),
        (element) => this.postMessage({ type: 'selectElement', element }),
    );
    private assetService: WorkspaceAssetService | undefined;
    private exportService = new DiagramExportService();
    private hubClient: HubClient | undefined;
    private hubAssetService: HubAssetService | undefined;
    private controlAssetService: ControlAssetService;
    private shaCache = new ShaCacheService();
    private hubBaseHash = '';
    private importService: SvgImportService | undefined;
    private fileWatcher: vscode.FileSystemWatcher | undefined;
    private log: vscode.OutputChannel;

    private disposed = false;
    private scanReady = false;
    private webviewReady = false;
    private applyLayoutWhenReady = false;
    private lockGroupWhenReady = false;
    private hubRefreshing = false;
    /** Canvas changes waiting to be written, applied one at a time (#3972). */
    private pendingCanvasEdits: Array<{ document: vscode.TextDocument; base: string; json: string }> = [];
    private applyingCanvasEdits = false;
    private canvasWrite: Promise<void> = Promise.resolve();
    /** The document of each save that the canvas has not answered, as the canvas can show another one by then. */
    private readonly saveRequests = new Map<number, vscode.Uri>();
    private lastSaveRequest = 0;
    private textChangeTimer: ReturnType<typeof setTimeout> | undefined;
    /** Resolves once the initial local asset scan completes. */
    private scanReadyPromise: Promise<void> = Promise.resolve();
    private hubReadyPromise: Promise<void> = new Promise<void>(() => {});

    constructor(
        private readonly context: vscode.ExtensionContext,
        outputChannel: vscode.OutputChannel,
        private readonly standardViewer: StandardViewer,
        private readonly diagnostics?: ValidationDiagnostics
    ) {
        const listener = diagnostics?.onDidValidate((uri) => {
            if (uri.toString() === this.shownUri()?.toString()) this.sendProblems();
        });
        if (listener) this.disposables.push(listener);
        this.log = outputChannel;
        this.importService = new SvgImportService(outputChannel);
        const workspaceRoot =
            vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? '';
        this.log.appendLine(
            `[CanvasPanel] constructor, workspaceRoot: ${workspaceRoot}`
        );
        this.assetService = new WorkspaceAssetService(workspaceRoot);
        this.controlAssetService = new ControlAssetService(
            undefined,
            () => this.assetService?.getControls() ?? []
        );
        this.scanReadyPromise = this.assetService.scanAll().then(() => {
            const fn = this.assetService!.getStandardNodes();
            const p = this.assetService!.getPatterns();
            const c = this.assetService!.getControls();
            this.log.appendLine(
                `[CanvasPanel] Scan complete: ${fn.length} standard-nodes, ${p.length} patterns, ${c.length} controls`
            );
            this.scanReady = true;
            if (this.webviewReady) {
                this.log.appendLine(
                    '[CanvasPanel] Webview was waiting — sending assets now'
                );
                this.sendAssets();
            }
        });
        this.assetService.registerWatchers(context, () => {
            this.sendAssets();
            this.postMessage({ type: 'controlsChanged' });
        });
    }

    async setHubConnection(client?: HubClient, forceRefresh = false): Promise<void> {
        if (!client) {
            this.hubClient = undefined;
            this.hubAssetService = undefined;
            this.hubBaseHash = '';
            this.hubRefreshing = false;
            this.controlAssetService.setHubClient(undefined);
            this.hubReadyPromise = new Promise<void>(() => {});
            this.postMessage({ type: 'hubLoading', loading: false });
            this.log.appendLine('[CanvasPanel] Hub connection cleared');
            this.sendAssets();
            return;
        }

        this.hubClient = client;
        const hubHash = shortHash(client.getBaseUrl());
        this.hubBaseHash = hubHash;
        const service = new HubAssetService(client);
        this.hubAssetService = service;
        this.controlAssetService.setHubClient(client);
        this.hubRefreshing = true;
        this.postMessage({ type: 'hubLoading', loading: true });

        // Assign hubReadyPromise immediately so handlers that fire during
        // cache load / sync don't get the old never-resolving promise.
        this.hubReadyPromise = (async () => {
            if (forceRefresh) {
                await this.shaCache.clearHub(hubHash);
                this.log.appendLine('[CanvasPanel] Cache cleared for clean refresh');
            }

            // Phase 1: Load from cache instantly
            const cached = await this.shaCache.getPalette(hubHash) as HubNamespace[] | null;
            if (cached && cached.length > 0 && !forceRefresh) {
                service.loadFromCache(cached);
                this.log.appendLine(`[CanvasPanel] Loaded ${cached.reduce((n, ns) => n + ns.standardNodes.length, 0)} nodes from cache`);
                this.sendAssets();
            }

            // Phase 2: Delta sync from Hub
            const { changed } = cached && !forceRefresh
                ? await service.deltaRefresh()
                : await service.refresh().then(() => ({ changed: true }));

            // Guard: if a second setHubConnection replaced the service, bail
            if (this.hubAssetService !== service) return;

            const total = service.getNamespaces().reduce((n, ns) => n + ns.standardNodes.length, 0);
            this.log.appendLine(`[CanvasPanel] Hub sync complete: ${total} nodes${changed ? ' (updated)' : ' (no changes)'}`);
            if (changed) this.sendAssets();
            this.shaCache.putPalette(hubHash, service.getNamespaces()).catch(() => {});
        })().catch((err) => {
            this.log.appendLine(`[CanvasPanel] Hub sync failed: ${String(err)}`);
        });

        await this.hubReadyPromise;
        if (this.hubAssetService === service) {
            this.hubRefreshing = false;
            this.postMessage({ type: 'hubLoading', loading: false });
        }
    }

    reveal(document: vscode.TextDocument): void {
        this.rootDocument = document;
        this.currentDocument = document;
        this.resetNavigation();
        this.editorViewColumn =
            vscode.window.visibleTextEditors?.find(
                (e) => e.document.uri.fsPath === document.uri.fsPath
            )?.viewColumn ??
            vscode.window.activeTextEditor?.viewColumn ??
            vscode.ViewColumn.One;

        if (!this.panel) {
            const docFileName = nodePath.basename(document.uri.fsPath);
            // A layout that the user arranged is left as it is
            this.applyLayoutWhenReady = vscode.window.tabGroups.all.length <= 1;
            this.lockGroupWhenReady = true;
            this.panel = vscode.window.createWebviewPanel(
                'calmCanvas',
                `CALM Canvas — ${docFileName}`,
                vscode.ViewColumn.Beside,
                {
                    enableScripts: true,
                    retainContextWhenHidden: true,
                    localResourceRoots: [
                        vscode.Uri.joinPath(
                            this.context.extensionUri,
                            'dist',
                            'webview'
                        ),
                    ],
                }
            );

            this.panel.onDidDispose(
                () => this.dispose(),
                null,
                this.disposables
            );
            this.panel.webview.onDidReceiveMessage(
                (msg: WebviewToExtMessage) => this.report(this.handleMessage(msg)),
                null,
                this.disposables
            );

            this.registerFileWatcher(document);
        }

        this.panel.webview.html = getWebviewHtml(
            this.panel.webview,
            this.context,
            document
        );
        this.panel.title = `CALM Canvas — ${nodePath.basename(document.uri.fsPath)}`;
        this.panel.reveal(vscode.ViewColumn.Beside);
    }

    /** Once for each new panel, so that a later change by the user stays. */
    private async arrangeEditorGroups(): Promise<void> {
        const applyLayout = this.applyLayoutWhenReady;
        const lockGroup = this.lockGroupWhenReady;
        this.applyLayoutWhenReady = this.lockGroupWhenReady = false;
        if (applyLayout) {
            await vscode.commands.executeCommand('vscode.setEditorLayout', {
                orientation: 0,
                groups: [{ size: 0.3 }, { size: 0.7 }],
            });
        }
        // A locked group does not take the files that the user opens while the canvas has the focus.
        // The command locks the active group. A group that has other tabs is the user's own.
        if (lockGroup && this.panel?.active && vscode.window.tabGroups.activeTabGroup.tabs.length === 1) {
            await vscode.commands.executeCommand('workbench.action.lockEditorGroup');
        }
    }

    onDispose(callback: () => void): void {
        this.disposeCallbacks.push(callback);
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.navigations.abort();
        const panel = this.panel;
        // First: the diagnostics report the change to this panel, and a closed panel rejects messages
        this.panel = undefined;
        this.diagnostics?.setCanvasDocument(undefined);
        panel?.dispose();
        this.fileWatcher?.dispose();
        this.syncCoordinator.dispose();
        this.selectionSync.dispose();
        clearTimeout(this.textChangeTimer);
        this.assetService?.dispose();
        for (const d of this.disposables) d.dispose();
        this.disposables = [];
        for (const cb of this.disposeCallbacks) cb();
    }

    /** VS Code saves the active tab, which is the canvas and not the file. */
    requestSave(): void {
        const uri = this.currentDocument?.uri;
        if (!uri || this.currentReadonly) return;
        const requestId = ++this.lastSaveRequest;
        this.saveRequests.set(requestId, uri);
        this.postMessage({ type: 'saveRequested', requestId });
    }

    /** Runs `action` once the canvas edits that arrived before it are in the document. */
    private async afterCanvasWrite(action: () => unknown): Promise<void> {
        await this.canvasWrite;
        await action();
    }

    /** Opens one document at a time, in the order of the clicks, so that a slow file does not replace a later choice. */
    private navigate(action: (signal: AbortSignal) => unknown): Promise<void> {
        const { signal } = this.navigations;
        const next = this.navigation.then(() => this.afterCanvasWrite(() => {
            if (!signal.aborted) return action(signal);
        }));
        this.navigation = next.catch(() => {});
        return next;
    }

    /** For a new document or a new page: forgets the breadcrumbs, and each click that has not opened its file yet. */
    private resetNavigation(): void {
        this.navigations.abort();
        this.navigations = new AbortController();
        this.drillStack = [];
        this.currentReadonly = false;
        this.readonlyPath = undefined;
    }

    private exportBundle(): Thenable<unknown> | undefined {
        if (this.currentDocument) {
            // The export starts at the last document that can be edited, not at what the canvas shows
            if (this.currentReadonly) {
                // VS Code makes a command link from `[label](command:...)` in a message, so the file name loses its brackets
                const name = nodePath.basename(this.currentDocument.uri.fsPath).replace(/[[\]]/g, '');
                void vscode.window.showInformationMessage(`Export Bundle starts from the folder of ${name}.`);
            }
            return vscode.commands.executeCommand('calm.exportBundle', this.currentDocument.uri);
        } else {
            void vscode.window.showWarningMessage('Open a CALM architecture before exporting a bundle.');
        }
    }

    private async saveDocument(requestId: number): Promise<void> {
        const uri = this.saveRequests.get(requestId);
        if (!uri) return;
        this.saveRequests.delete(requestId);
        await this.canvasWrite;
        // The file tab can be closed and opened again, which gives a new document object
        const document = await vscode.workspace.openTextDocument(uri);
        await document.save();
    }

    private postMessage(message: ExtToWebviewMessage): void {
        this.panel?.webview.postMessage(message);
        // The canvas now shows a document, which can be another one.
        if (message.type === 'modelUpdated' || message.type === 'drillResult') {
            this.showTitle();
            void this.followShownDocument();
        }
    }

    private showTitle(): void {
        const uri = this.shownUri();
        if (this.panel && uri) this.panel.title = `CALM Canvas — ${nodePath.basename(uri.fsPath)}`;
    }

    /** A read-only drill-down does not change the current document. */
    private shownUri(): vscode.Uri | undefined {
        return this.currentReadonly && this.readonlyPath
            ? vscode.Uri.file(this.readonlyPath)
            : this.currentDocument?.uri;
    }

    private async followShownDocument(): Promise<void> {
        const uri = this.shownUri();
        if (!this.diagnostics || !uri) return;
        try {
            const document = uri.toString() === this.currentDocument?.uri.toString()
                ? this.currentDocument
                : await vscode.workspace.openTextDocument(uri);
            if (this.disposed || uri.toString() !== this.shownUri()?.toString()) return;
            this.diagnostics.setCanvasDocument(document);
            this.sendProblems();
        } catch (err) {
            this.log.appendLine(`[CanvasPanel] Cannot validate ${uri.fsPath}: ${String(err)}`);
        }
    }

    private sendProblems(): void {
        const uri = this.shownUri();
        const problems = (uri && this.diagnostics?.resultFor(uri)?.canvas) || null;
        this.postMessage({ type: 'canvasProblems', problems });
    }

    getHubStandardNodes(): StandardControls[] {
        return (this.hubAssetService?.getAllStandardNodes(selectedNamespaces(this.hubAssetService)) ?? []) as StandardControls[];
    }

    /** Tells the user when an action of the canvas fails, so that it does not fail with no sign. */
    private report(action: unknown): void {
        void Promise.resolve(action).catch((err) => {
            this.log?.appendLine(`[CanvasPanel] ${describeError(err)}`);
            void vscode.window.showErrorMessage(`CALM Canvas: ${describeError(err)}`);
        });
    }

    private handleMessage(message: WebviewToExtMessage): unknown {
        switch (message.type) {
            case 'ready':
                this.webviewReady = true;
                // A recreated webview (for example after moving the panel to a new window) starts with an empty stack.
                this.resetNavigation();
                if (this.rootDocument) this.currentDocument = this.rootDocument;
                // Only now is the canvas in its editor group
                void this.arrangeEditorGroups();
                this.log.appendLine(
                    `[CanvasPanel] Webview ready. scanReady=${this.scanReady}`
                );
                this.sendInitialData();
                // Load Hub cache on ready so palette appears instantly
                if (this.hubClient && this.hubAssetService && this.hubBaseHash) {
                    this.shaCache.getPalette(this.hubBaseHash).then((cached) => {
                        if (cached && this.hubAssetService && this.hubAssetService.getNamespaces().length === 0) {
                            this.hubAssetService.loadFromCache(cached as HubNamespace[]);
                            this.log.appendLine(`[CanvasPanel] Webview ready — loaded ${(cached as HubNamespace[]).reduce((n, ns) => n + ns.standardNodes.length, 0)} nodes from cache`);
                            this.sendAssets();
                        }
                    }).catch(() => {});
                }
                if (this.scanReady) {
                    this.sendAssets();
                }
                if (this.hubRefreshing) {
                    this.postMessage({ type: 'hubLoading', loading: true });
                }
                break;
            case 'canvasChanged':
                this.handleCanvasChanged(message.json, message.base);
                break;
            case 'exportDiagram':
                return this.exportService.exportDiagram(
                    message.format,
                    message.data,
                    this.currentDocument?.uri
                );
            case 'drillInto':
                return this.navigate((signal) => this.handleDrillInto(
                    message.label,
                    message.path,
                    message.calmType,
                    signal
                ));
            case 'drillUp':
                return this.navigate((signal) => this.handleDrillUp(message.index, signal));
            case 'requestGenerateSpec':
                return this.handleGenerateSpec();
            case 'saveStandardNode':
                return this.handleSaveStandardNode(
                    message.filename,
                    message.content
                );
            case 'savePattern':
                return this.handleSavePattern(
                    message.filename,
                    message.content
                );
            case 'requestExportPattern':
                return this.handleExportPattern(message.doc);
            case 'requestImportSvg':
                return this.afterCanvasWrite(() => this.handleImportSvg());
            case 'requestExportBundle':
                return this.afterCanvasWrite(() => this.exportBundle());
            case 'requestImportBundle':
                return vscode.commands.executeCommand('calm.importBundle');
            case 'requestControlBrowse':
                return this.handleControlBrowse(message.requestId);
            case 'requestControlsForDomain':
                return this.handleControlsForDomain(
                    message.requestId,
                    message.domain
                );
            case 'requestControlVersions':
                return this.handleControlVersions(
                    message.requestId,
                    message.domain,
                    message.controlName,
                    message
                );
            case 'revealElement':
                this.selectionSync.reveal(message.element);
                break;
            case 'saveDocument':
                return this.saveDocument(message.requestId);
            case 'showProblems':
                return vscode.commands.executeCommand('workbench.action.problems.focus');
            case 'requestSchemas':
                return this.handleSchemas(message.requestId, message.patternRef);
            case 'requestStandards':
                return this.handleStandards(message.requestId, message.urls);
            case 'requestControlResolve':
                return this.handleControlResolve(
                    message.requestId,
                    message.ref,
                    message
                );
            case 'saveControl':
                return this.handleSaveControl(
                    message.requestId,
                    message.filename,
                    message.content
                );
            case 'openControlInHub':
                return this.handleOpenControlInHub(message.ref, message);
            case 'openDefinition':
                return this.handleOpenDefinition(message.curie, {
                    hubId: message.hubId,
                    path: message.path,
                    variant: message.variant,
                });
            case 'resolveDefinitionId':
                return this.handleResolveDefinitionId(message.nodeId, message.curie, {
                    hubId: message.hubId,
                    path: message.path,
                    variant: message.variant,
                });
        }
    }

    private sendInitialData(): void {
        if (!this.currentDocument) return;
        this.postMessage({
            type: 'modelUpdated',
            json: this.currentDocument.getText(),
            source: 'file',
        });
    }

    public refreshAssets(): void {
        this.sendAssets();
    }

    private sendAssets(): void {
        if (!this.assetService) return;
        const localBlocks = this.assetService.getStandardNodes();
        const localPatterns = this.assetService.getPatterns();

        const selectedNs = selectedNamespaces(this.hubAssetService);
        const hubBlocks = this.hubAssetService?.getAllStandardNodes(selectedNs) ?? [];
        const hubPatterns = this.hubAssetService?.getAllPatterns(selectedNs) ?? [];

        const allBlocks = [...localBlocks, ...hubBlocks];
        const allPatterns = [...localPatterns, ...hubPatterns];

        this.log.appendLine(
            `[CanvasPanel] Sending assets to webview: ${allBlocks.length} nodes (${localBlocks.length} local + ${hubBlocks.length} hub), ${allPatterns.length} patterns`
        );
        this.postMessage({ type: 'standardNodesLoaded', nodes: allBlocks });
        this.postMessage({ type: 'patternsLoaded', patterns: allPatterns });
        this.diagnostics?.revalidate();
    }

    private resolveEditorViewColumn(): vscode.ViewColumn {
        const currentEditor =
            this.currentDocument &&
            vscode.window.visibleTextEditors?.find(
                (e) => e.document.uri.fsPath === this.currentDocument?.uri.fsPath
            );
        const rootEditor =
            this.rootDocument &&
            vscode.window.visibleTextEditors?.find(
                (e) => e.document.uri.fsPath === this.rootDocument?.uri.fsPath
            );
        const col = currentEditor?.viewColumn ?? rootEditor?.viewColumn;
        if (col !== undefined) {
            this.editorViewColumn = col;
        }
        return this.besideCanvas(this.editorViewColumn);
    }

    /** A file that opens in the group of the canvas takes its place, as the canvas is a preview tab (#4362). */
    private besideCanvas(column: vscode.ViewColumn): vscode.ViewColumn {
        return this.panel?.viewColumn === column ? vscode.ViewColumn.Beside : column;
    }

    private async handleDrillUp(index: number, signal: AbortSignal): Promise<void> {
        const entry = index > 0 && Number.isInteger(index) ? this.drillStack[index - 1] : undefined;
        if (!entry) return this.showRoot(signal);

        const { filePath, readonly } = entry;
        this.drillStack = this.drillStack.slice(0, index);
        try {
            const json = await this.showFile(filePath, readonly, signal);
            if (json === undefined) return;
            this.log.appendLine(
                `[CanvasPanel] drillUp — reloading level ${index}: ${filePath}`
            );
            this.postMessage({ type: 'modelUpdated', json, source: 'file', drillLevel: index });
        } catch (err) {
            if (signal.aborted) return;
            void vscode.window.showWarningMessage(`Cannot open ${filePath}: ${describeError(err)}`);
            return this.showRoot(signal);
        }
    }

    private async showRoot(signal: AbortSignal): Promise<void> {
        this.drillStack = [];
        const root = this.rootDocument ?? this.currentDocument;
        if (!root) return;
        await vscode.window.showTextDocument(root, this.resolveEditorViewColumn());
        if (signal.aborted) return;
        this.currentDocument = root;
        this.currentReadonly = false;
        this.readonlyPath = undefined;
        this.log.appendLine(
            '[CanvasPanel] drillUp — reloading root document'
        );
        this.postMessage({
            type: 'modelUpdated',
            json: root.getText(),
            source: 'file',
            drillLevel: 0,
        });
    }

    /** Returns the text of the file, or undefined when `signal` stops the navigation first. */
    private async showFile(filePath: string, readonly: boolean, signal: AbortSignal): Promise<string | undefined> {
        const uri = vscode.Uri.file(filePath);
        if (readonly) {
            const content = await vscode.workspace.fs.readFile(uri);
            if (signal.aborted) return undefined;
            this.currentReadonly = true;
            this.readonlyPath = filePath;
            return Buffer.from(content).toString('utf-8');
        }
        const doc = await vscode.workspace.openTextDocument(uri);
        if (signal.aborted) return undefined;
        // The canvas can write to this file, so it must not be, for example, a package.json
        if (!isCalmFile(doc)) {
            throw new Error('not a CALM architecture. It must have CALM content, or a name that ends in .calm.json or .architecture.json.');
        }
        await vscode.window.showTextDocument(doc, this.resolveEditorViewColumn());
        if (signal.aborted) return undefined;
        this.currentDocument = doc;
        this.currentReadonly = false;
        this.readonlyPath = undefined;
        return doc.getText();
    }

    private async handleDrillInto(
        label: string,
        filePath: string,
        calmType: string,
        signal: AbortSignal
    ): Promise<void> {
        this.log.appendLine(
            `[CanvasPanel] drillInto: label="${label}", path="${filePath}", type="${calmType}"`
        );

        const isReadonly =
            calmType.startsWith('standard-node:') ||
            filePath.includes('standard-nodes/');

        // A node from the palette opens the file that the palette has for its name
        const name = calmType.replace(/^standard-node:/, '');
        const linked = calmType.includes(':') && filePath === `standard-nodes/${name}.calm.json`;
        const definition = linked
            ? this.assetService?.getStandardNodes().find((node) => node.id === name)?.filePath
            : undefined;
        if (definition) return this.openDefinition(definition, label, signal);

        const workspaceRoots = (vscode.workspace.workspaceFolders ?? []).map(f => f.uri.fsPath);
        const externalPath = vscode.workspace
            .getConfiguration('calm')
            .get<string>('externalAssetsPath');

        const docDir = this.currentDocument ? nodePath.dirname(this.currentDocument.uri.fsPath) : undefined;
        const resolved =
            (docDir ? resolveLocalPath(filePath, [docDir]) : null) ??
            resolveLocalPath(filePath, workspaceRoots, externalPath);
        if (!resolved) {
            // Glob search for standard-nodes
            let fromGlob: string | null = null;
            if (filePath.includes('standard-nodes/')) {
                const stem = nodePath.basename(filePath, '.calm.json');
                for (const folder of vscode.workspace.workspaceFolders ?? []) {
                    const pattern = new vscode.RelativePattern(folder, `standard-nodes/**/${stem}.calm.json`);
                    const files = await vscode.workspace.findFiles(pattern, null, 1);
                    if (files.length > 0) {
                        fromGlob = resolveLocalPath(
                            nodePath.relative(folder.uri.fsPath, files[0].fsPath),
                            [folder.uri.fsPath]
                        );
                        if (fromGlob) break;
                    }
                }
            }

            if (signal.aborted) return;
            if (!fromGlob) {
                this.log.appendLine(`[CanvasPanel] drillInto FAILED: no safe resolution for "${filePath}"`);
                vscode.window.showWarningMessage(linked
                    ? 'No node definition in standards/ or standard-nodes/ has the name that this node links to'
                    : `Cannot find: ${filePath}`);
                return;
            }
            return this.drillIntoFile(fromGlob, label, isReadonly, signal);
        }
        return this.drillIntoFile(resolved, label, isReadonly, signal);
    }

    /** The canvas cannot draw the `default` of a Standard, so the editor shows the file. */
    private async openDefinition(filePath: string, label: string, signal: AbortSignal): Promise<void> {
        try {
            const uri = vscode.Uri.file(filePath);
            const content: unknown = JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf-8'));
            if (signal.aborted) return;
            const isStandard = !!content && typeof content === 'object' && nodeTemplateOf(content) === (content as { default?: unknown }).default;
            if (!isStandard) {
                return this.drillIntoFile(filePath, label, true, signal);
            }
            const doc = await vscode.workspace.openTextDocument(uri);
            if (signal.aborted) return;
            await vscode.window.showTextDocument(doc, this.resolveEditorViewColumn());
        } catch (err) {
            if (signal.aborted) return;
            this.log.appendLine(`[CanvasPanel] Cannot open ${filePath}: ${describeError(err)}`);
            vscode.window.showWarningMessage('Cannot open the node definition. See the CALM Canvas output.');
        }
    }

    private async drillIntoFile(resolvedPath: string, label: string, readonly: boolean, signal: AbortSignal): Promise<void> {
        try {
            const json = await this.showFile(resolvedPath, readonly, signal);
            if (json === undefined) return;
            this.drillStack.push({ filePath: resolvedPath, readonly });
            this.postMessage({ type: 'drillResult', json, label, filePath: resolvedPath, readonly });
            this.log.appendLine(`[CanvasPanel] drillInto resolved: ${resolvedPath} (readonly=${readonly})`);
        } catch (err) {
            if (signal.aborted) return;
            vscode.window.showWarningMessage(`Cannot open ${resolvedPath}: ${describeError(err)}`);
        }
    }

    private async handleGenerateSpec(): Promise<void> {
        if (!this.currentDocument) return;

        const filePath = this.currentDocument.uri.fsPath;
        const workspaceFolder = vscode.workspace.workspaceFolders?.find(({ uri }) => {
            const relative = nodePath.relative(uri.fsPath, filePath);
            return relative === '' || (!relative.startsWith('..') && !nodePath.isAbsolute(relative));
        });
        if (!workspaceFolder) {
            void vscode.window.showWarningMessage('Generate Spec requires the architecture to be inside an open workspace.');
            return;
        }

        const promptPath = '.github/agents/calm-prompts/solution-design-creation.md';
        const promptFiles = await vscode.workspace.findFiles(
            new vscode.RelativePattern(workspaceFolder, promptPath),
            undefined,
            1
        );
        if (!promptFiles.length) {
            void vscode.window.showWarningMessage(`Generate Spec requires ${promptPath} in the workspace.`);
            return;
        }

        const commands = await vscode.commands.getCommands(true);
        if (!commands.includes('workbench.action.chat.open')) {
            void vscode.window.showWarningMessage('Generate Spec requires GitHub Copilot Chat.');
            return;
        }

        const fileName = nodePath.basename(filePath);
        const baseName = fileName.replace(/\.(calm\.)?json$/, '');
        const sdFileName = `${baseName}-solution-design.md`;
        const sdPath = nodePath.resolve(nodePath.dirname(filePath), sdFileName);

        const prompt = [
            `Generate a Solution Design document for the CALM architecture at: ${filePath}`,
            ``,
            `Write the output to: ${sdPath}`,
            ``,
            `Instructions:`,
            `- Read the architecture file at the path above`,
            `- Follow the 13-section structure in ${promptFiles[0]!.fsPath}`,
            `- ALL diagrams MUST be Mermaid syntax`,
            `- Include ALL 13 sections`,
        ].join('\n');

        await vscode.commands.executeCommand('workbench.action.chat.open', {
            query: prompt,
            isPartialQuery: false,
            newChat: true,
        });
    }



    private async handleSaveStandardNode(
        filename: string,
        content: string
    ): Promise<void> {
        if (!isSafeAssetFilename(filename, SAFE_STANDARD_NODE_FILENAME)) {
            vscode.window.showErrorMessage('Invalid standard node filename.');
            return;
        }
        const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
        if (!workspaceFolder) {
            vscode.window.showErrorMessage('No workspace folder open.');
            return;
        }

        const writePath = resolveSafeWritePath(`standards/${filename}`, workspaceFolder.uri.fsPath);
        if (!writePath) {
            vscode.window.showErrorMessage('Invalid standard node filename.');
            return;
        }
        await vscode.workspace.fs.createDirectory(vscode.Uri.file(nodePath.dirname(writePath)));
        const fileUri = vscode.Uri.file(writePath);
        try {
            await vscode.workspace.fs.stat(fileUri);
            const overwrite = await vscode.window.showWarningMessage(
                `standards/${filename} already exists. Overwrite the whole file?`,
                'Overwrite',
                'Cancel'
            );
            if (overwrite !== 'Overwrite') return;
        } catch {
            /* doesn't exist — good */
        }

        await vscode.workspace.fs.writeFile(
            fileUri,
            Buffer.from(content, 'utf-8')
        );
        vscode.window.showInformationMessage(
            `Standard node saved: standards/${filename}`
        );

        const doc = await vscode.workspace.openTextDocument(fileUri);
        await vscode.window.showTextDocument(doc, this.besideCanvas(vscode.ViewColumn.One));

        await this.assetService?.scanAll();
        this.sendAssets();
        const name = filename.replace(/\.json$/, '');
        const used = this.assetService?.getStandardNodes().find((node) => node.id === name);
        if (used?.filePath && used.filePath !== writePath) {
            this.log.appendLine(`[CanvasPanel] The palette does not use ${filename}, because ${used.filePath} has the same name`);
            vscode.window.showWarningMessage('The palette does not use the saved file, because another file has the same name. See the CALM Canvas output.');
        } else if (used?.hides?.length) {
            this.log.appendLine(`[CanvasPanel] ${filename} takes the place of ${used.hides.join(', ')}`);
            vscode.window.showWarningMessage('The palette uses the saved file in place of another file with the same name. See the CALM Canvas output.');
        }
    }

    private async handleSavePattern(
        filename: string,
        content: string
    ): Promise<void> {
        if (!isSafeAssetFilename(filename, SAFE_PATTERN_FILENAME)) {
            vscode.window.showErrorMessage(`Invalid pattern filename: ${filename}`);
            return;
        }
        const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
        if (!workspaceFolder) {
            vscode.window.showErrorMessage('No workspace folder open.');
            return;
        }

        const writePath = resolveSafeWritePath(`patterns/${filename}`, workspaceFolder.uri.fsPath);
        if (!writePath) {
            vscode.window.showErrorMessage(`Invalid pattern filename: ${filename}`);
            return;
        }
        await vscode.workspace.fs.createDirectory(vscode.Uri.file(nodePath.dirname(writePath)));
        const fileUri = vscode.Uri.file(writePath);
        try {
            await vscode.workspace.fs.stat(fileUri);
            const overwrite = await vscode.window.showWarningMessage(
                `${filename} already exists. Overwrite?`,
                'Overwrite',
                'Cancel'
            );
            if (overwrite !== 'Overwrite') return;
        } catch {
            /* doesn't exist — good */
        }

        await vscode.workspace.fs.writeFile(
            fileUri,
            Buffer.from(content, 'utf-8')
        );
        vscode.window.showInformationMessage(
            `Pattern saved: patterns/${filename}`
        );

        const doc = await vscode.workspace.openTextDocument(fileUri);
        await vscode.window.showTextDocument(doc, this.besideCanvas(vscode.ViewColumn.One));

        await this.assetService?.scanAll();
        this.sendAssets();
    }

    private async handleExportPattern(docJson: string): Promise<void> {
        const name = await vscode.window.showInputBox({
            prompt: 'Pattern name',
            placeHolder: 'e.g. My Service Pattern',
        });
        if (!name?.trim()) return;

        let doc: Record<string, unknown>;
        try {
            doc = JSON.parse(docJson);
        } catch {
            vscode.window.showErrorMessage('Cannot export pattern: invalid document JSON');
            return;
        }
        const { fileName, json } = buildArchitecturePattern(doc, name);
        await this.handleSavePattern(fileName, json);
    }

    /** Local controls are always available; Hub domains are fetched lazily per-domain. */
    private async handleControlBrowse(requestId: string): Promise<void> {
        try {
            await this.scanReadyPromise;
            const groups = await this.controlAssetService.browse();
            this.postMessage({
                type: 'controlBrowseResult',
                requestId,
                ok: true,
                groups,
            });
        } catch (err) {
            this.postMessage({
                type: 'controlBrowseResult',
                requestId,
                ok: false,
                error: describeError(err),
            });
        }
    }

    private async handleControlsForDomain(
        requestId: string,
        domain: string
    ): Promise<void> {
        try {
            await this.scanReadyPromise;
            if (domain !== LOCAL_DOMAIN) {
                const hubReady = this.hubReadyPromise;
                if (!this.hubClient) {
                    this.postMessage({ type: 'controlDomainResult', requestId, ok: false, error: 'Hub not connected' });
                    return;
                }
                await hubReady;
            }
            const group = await this.controlAssetService.browseControlsForDomain(domain);
            if (group.error) {
                this.postMessage({ type: 'controlDomainResult', requestId, ok: false, error: group.error });
            } else {
                this.postMessage({ type: 'controlDomainResult', requestId, ok: true, group });
            }
        } catch (err) {
            this.postMessage({ type: 'controlDomainResult', requestId, ok: false, error: describeError(err) });
        }
    }

    /** Returns the answer. Fails if the user disconnects or changes the Hub first. */
    private async fromHub<T>(hubHash: string, answer: Promise<T>): Promise<T> {
        const value = await answer;
        if (this.hubBaseHash !== hubHash) throw new Error('The CALM Hub connection changed');
        return value;
    }

    private async handleControlVersions(
        requestId: string,
        domain: string,
        controlName: string,
        identity?: { hubId?: string; path?: string; variant?: string }
    ): Promise<void> {
        if (domain === LOCAL_DOMAIN) {
            this.postMessage({ type: 'controlVersionsResult', requestId, ok: true, versions: ['current'] });
            return;
        }
        const client = this.hubClient;
        if (!client) {
            this.postMessage({ type: 'controlVersionsResult', requestId, ok: false, error: 'Hub not connected' });
            return;
        }
        try {
            const hubHash = this.hubBaseHash;
            await this.fromHub(hubHash, this.hubReadyPromise);
            const tags = tagsFromIdentity(identity);
            const resolved = identity?.hubId
                ? { id: identity.hubId, domain, tags }
                : await this.fromHub(hubHash, client.resolveControlId(domain, controlName, tags));
            const versions = await this.fromHub(hubHash, client.getRequirementVersions(resolved.domain, resolved.id, tags ?? resolved.tags));
            this.postMessage({ type: 'controlVersionsResult', requestId, ok: true, versions });
        } catch (err) {
            this.postMessage({ type: 'controlVersionsResult', requestId, ok: false, error: describeError(err) });
        }
    }

    private async handleControlResolve(
        requestId: string,
        ref: string,
        identity?: { hubId?: string; path?: string; variant?: string }
    ): Promise<void> {
        try {
            await this.scanReadyPromise;
            const result = await resolveRequirement(ref, identity, {
                roots: (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath),
                externalPath: vscode.workspace.getConfiguration('calm').get<string>('externalAssetsPath'),
                hub: this.hubClient,
                localControls: async () => this.assetService?.getControls() ?? [],
            });
            this.postResolve(requestId, result);
        } catch (err) {
            this.postMessage({
                type: 'controlResolveResult',
                requestId,
                ok: false,
                error: describeError(err),
            });
        }
    }

    private postResolve(requestId: string, result: ParseResult): void {
        if (!result.parsed) {
            this.postMessage({
                type: 'controlResolveResult',
                requestId,
                ok: false,
                error: result.warnings[0] ?? 'Malformed requirement schema',
            });
            return;
        }
        this.postMessage({
            type: 'controlResolveResult',
            requestId,
            ok: true,
            parsed: result.parsed,
            warnings: result.warnings,
        });
    }

    private async handleSaveControl(
        requestId: string,
        filename: string,
        content: string
    ): Promise<void> {
        try {
            await this.scanReadyPromise;

            if (
                !/^[a-z][a-z0-9]*(-[a-z0-9]+)*(\.requirement)?\.json$/.test(filename)
            ) {
                this.postSaveError(requestId, `Invalid control filename: ${filename}`);
                return;
            }

            let schema: Record<string, unknown>;
            try {
                schema = JSON.parse(content);
            } catch {
                this.postSaveError(requestId, 'Control content is not valid JSON');
                return;
            }

            const idVal = typeof schema.$id === 'string' ? schema.$id : '';
            const curieParts = parseControlCurie(idVal);
            const domain = curieParts?.domain;

            const stem = filename.replace(/(\.requirement)?\.json$/, '');
            const fallbackIdentity = { controlId: stem, name: stem, description: stem };
            const { parsed, warnings } = parseRequirementSchema(schema, fallbackIdentity);
            if (!parsed) {
                this.postSaveError(
                    requestId,
                    warnings[0] ?? 'Malformed requirement schema'
                );
                return;
            }

            const targetRoot = this.getDocumentWorkspaceRoot();
            if (!targetRoot) {
                this.postSaveError(requestId, 'No workspace folder open');
                return;
            }

            const subDir = domain ? `controls/${domain}` : 'controls';
            const writePath = resolveSafeWritePath(
                `${subDir}/${filename}`,
                targetRoot
            );
            if (!writePath) {
                this.postSaveError(requestId, 'Unsafe control path');
                return;
            }
            await vscode.workspace.fs.createDirectory(vscode.Uri.file(nodePath.dirname(writePath)));
            const fileUri = vscode.Uri.file(writePath);

            try {
                await vscode.workspace.fs.stat(fileUri);
                const choice = await vscode.window.showWarningMessage(
                    `${filename} already exists. Overwrite?`,
                    'Overwrite',
                    'Cancel'
                );
                if (choice !== 'Overwrite') {
                    this.postSaveError(requestId, 'cancelled');
                    return;
                }
            } catch {
                /* doesn't exist — good */
            }

            await vscode.workspace.fs.writeFile(
                fileUri,
                Buffer.from(content, 'utf-8')
            );

            await this.assetService!.scanAll();
            this.sendAssets();
            this.postMessage({ type: 'saveControlResult', requestId, ok: true });
        } catch (err) {
            this.postSaveError(requestId, describeError(err));
        }
    }

    private postSaveError(requestId: string, error: string): void {
        this.postMessage({ type: 'saveControlResult', requestId, ok: false, error });
    }

    private getDocumentWorkspaceRoot(): string | undefined {
        const folders = vscode.workspace.workspaceFolders ?? [];
        const docPath = this.currentDocument?.uri.fsPath;
        if (docPath) {
            for (const f of folders) {
                const root = f.uri.fsPath;
                if (docPath === root || docPath.startsWith(root + nodePath.sep)) {
                    return root;
                }
            }
        }
        return folders[0]?.uri.fsPath;
    }

    private async handleOpenControlInHub(
        ref: string,
        identity?: { hubId?: string; path?: string; variant?: string }
    ): Promise<void> {
        if (!this.hubClient) {
            vscode.window.showWarningMessage('Hub not connected');
            return;
        }
        const baseUrl = this.hubClient.getBaseUrl();
        const parsed = parseControlCurie(ref) ?? parseCanonicalControlUrl(ref);
        if (parsed) {
            try {
                const tags = tagsFromIdentity(identity);
                const resolved = identity?.hubId
                    ? { id: identity.hubId, domain: parsed.domain, tags }
                    : await this.hubClient.resolveControlId(parsed.domain, parsed.controlName, tags);
                const readTags = tags ?? resolved.tags;
                const query = new URLSearchParams();
                if (readTags?.path) query.set('path', readTags.path);
                if (readTags?.variant) query.set('variant', readTags.variant);
                const search = query.toString();
                const url = `${baseUrl}/#/${encodeURIComponent(resolved.domain)}/controls/${encodeURIComponent(resolved.id)}/detail${search ? `?${search}` : ''}`;
                vscode.env.openExternal(vscode.Uri.parse(url));
            } catch {
                const url = `${baseUrl}/#/domain/${encodeURIComponent(parsed.domain)}`;
                vscode.env.openExternal(vscode.Uri.parse(url));
            }
        }
    }

    private async pinControlVersions(controls: Record<string, unknown>): Promise<void> {
        if (this.hubAssetService) {
            await this.hubAssetService.pinControlVersions(controls);
        }
    }

    /** Reads the node Standards that a pattern names, from the connected CALM Hub only. */
    private async handleStandards(requestId: string, urls: string[]): Promise<void> {
        const client = this.hubClient;
        const standards: ReadStandard[] = [];
        const failed = (url: string, reason: string) =>
            this.log.appendLine(`[CanvasPanel] Cannot read the Standard ${url}: ${reason}`);
        const named = Array.isArray(urls) ? urls.filter(isHubUrl) : [];
        const asked = named.slice(0, MAX_PATTERN_STANDARDS);
        if (named.length > asked.length) failed(`and ${named.length - asked.length} more`, `a pattern can name ${MAX_PATTERN_STANDARDS}`);
        try {
            if (!client) throw new Error('Hub not connected');
            const hubHash = this.hubBaseHash;
            await this.fromHub(hubHash, this.hubReadyPromise);
            await Promise.all(asked.map(async (url) => {
                try {
                    const found = this.locateStandard(client, url);
                    if (typeof found === 'string') return failed(url, 'it is not a versioned URL of the connected CALM Hub');
                    const doc = await this.fromHub(hubHash, found.read());
                    const node = paletteTemplateOf(doc);
                    if (!node) return failed(url, 'it is not a node Standard');
                    if (node.controls) await this.fromHub(hubHash, this.pinControlVersions(node.controls as Record<string, unknown>));
                    standards.push({ url, node, definitionId: found.definitionId });
                } catch (err) {
                    failed(url, describeError(err));
                }
            }));
        } catch (err) {
            failed(asked.join(', '), describeError(err));
        }
        this.postMessage({ type: 'standardsResult', requestId, standards });
        if (standards.length < named.length) {
            void vscode.window.showWarningMessage('Cannot read a Standard that the pattern names. See the CALM Canvas output.');
        }
    }

    private async handleResolveDefinitionId(
        nodeId: string,
        curie: string,
        identity?: StandardIdentity
    ): Promise<void> {
        const client = this.hubClient;
        if (!client) {
            this.postMessage({ type: 'definitionResolutionFailed', nodeId, error: 'Hub not connected' });
            return;
        }
        try {
            const hubHash = this.hubBaseHash;
            await this.fromHub(hubHash, this.hubReadyPromise);
            const found = this.locateStandard(client, curie, identity);
            if (typeof found === 'string') {
                this.postMessage({ type: 'definitionResolutionFailed', nodeId, error: found });
                return;
            }
            const { namespace, version, slug, read } = found;

            // Cache first — SHA-based versions are immutable, so cached data is always valid.
            const cached = await this.fromHub(hubHash, this.shaCache.get(hubHash, namespace, 'standards', slug, version));
            if (cached) {
                this.postMessage({ type: 'definitionResolved', nodeId, controls: cached as Record<string, unknown> });
                return;
            }

            const doc = await this.fromHub(hubHash, read()) as Record<string, unknown>;
            const controls = (nodeTemplateOf(doc)?.controls as Record<string, unknown>) ?? {};
            await this.fromHub(hubHash, this.pinControlVersions(controls));
            this.postMessage({ type: 'definitionResolved', nodeId, controls });
            this.shaCache.put(hubHash, namespace, 'standards', slug, version, controls).catch(() => {});
        } catch (err) {
            this.postMessage({ type: 'definitionResolutionFailed', nodeId, error: describeError(err) });
        }
    }

    /** How to read the Standard of a `definition-id` and cache it, or why there is nothing to read. */
    private locateStandard(client: HubClient, curie: string, identity?: StandardIdentity) {
        const link = isHubUrl(curie)
            ? referenceOfHubUrl(curie, client.getBaseUrl())
            : { reference: curie, byStorageId: false };
        if (link === undefined) {
            return `Not a versioned Standard URL of the connected CALM Hub: ${curie}`;
        }
        const { reference, qualifiers } = splitReference(link.reference);
        // The query of the reference wins over the `hub-identity` of an older file
        const known: Partial<StandardIdentity> | undefined = qualifiers ?? (isHubUrl(curie) ? undefined : identity);
        const atIdx = reference.lastIndexOf('@');
        if (atIdx === -1) {
            return `CURIE missing version: ${curie}`;
        }
        const version = reference.slice(atIdx + 1);
        const head = reference.slice(0, atIdx);
        const segments = head.split(':');
        if (segments.length < 3) {
            return `Invalid CURIE: ${curie}`;
        }
        const [namespace, , name] = segments;

        // A name on CALM Hub starts with a letter, so a reference of digits, which a person can
        // write, is a storage ID. A `hub-identity` of an older file holds a storage ID too.
        const storageId = known?.hubId
            ?? (link.byStorageId || (!isHubUrl(curie) && /^\d+$/.test(name)) ? name : undefined);
        // The selectors of the reference go to the Hub as they are, also the empty ones
        const tags = qualifiers ?? tagsFromIdentity(known);
        return {
            namespace,
            name,
            version,
            // A reference names a Standard, so a URL that gives a storage ID stays as it is
            definitionId: link.byStorageId ? curie : link.reference,
            slug: cacheSlug(storageId === undefined ? 'name' : 'id', storageId ?? name, tags),
            read: () => storageId === undefined
                ? client.getStandardByName(namespace, name, version, tags)
                : client.getResourceAtVersion(namespace, 'standards', storageId, version, tags),
        };
    }

    private async handleOpenDefinition(curie: string, identity?: StandardIdentity): Promise<void> {
        const client = this.hubClient;
        if (!client) {
            vscode.window.showWarningMessage('Connect to CALM Hub to open the Standard');
            return;
        }
        try {
            const hubHash = this.hubBaseHash;
            await this.fromHub(hubHash, this.hubReadyPromise);
            const found = this.locateStandard(client, curie, identity);
            if (typeof found === 'string') {
                this.log.appendLine(`[CanvasPanel] ${found}`);
                vscode.window.showWarningMessage('Cannot open this definition-id. It needs a version and the connected CALM Hub. See the CALM Canvas output.');
                return;
            }
            const { namespace, name, version, slug, read } = found;
            const content = await this.fromHub(hubHash, read());
            await this.standardViewer.show(
                [hubHash, namespace, slug, version],
                name,
                content,
                this.resolveEditorViewColumn()
            );
        } catch (err) {
            this.log.appendLine(`[CanvasPanel] Cannot open ${curie}: ${describeError(err)}`);
            vscode.window.showWarningMessage('Cannot open the Standard. See the CALM Canvas output.');
        }
    }

    private async handleImportSvg(): Promise<void> {
        this.log.appendLine('[CanvasPanel] handleImportSvg triggered');
        if (!this.importService) {
            this.log.appendLine('[CanvasPanel] importService is undefined');
            return;
        }
        if (!this.currentDocument) {
            this.log.appendLine('[CanvasPanel] currentDocument is undefined');
        }
        const json = await this.importService.importSvgIntoDocument(this.currentDocument);
        if (json) {
            this.log.appendLine('[CanvasPanel] Import successful, updating webview');
            this.postMessage({ type: 'modelUpdated', json, source: 'import' });
        } else {
            this.log.appendLine('[CanvasPanel] Import returned null (cancelled or failed)');
        }
    }

    private async handleSchemas(requestId: string, patternRef?: string): Promise<void> {
        const log = (message: string) => this.log.appendLine(`[CanvasPanel] ${message}`);
        const configuration = vscode.workspace.getConfiguration('calm');
        const workspaceRoots = (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath);
        const folders = configuration.get<string[]>('schemas.additionalFolders') ?? [];
        const localSchemas = await loadLocalSchemas(folders, workspaceRoots, log);

        let patternSchema: string | undefined;
        if (patternRef) {
            // A read-only drill-down does not change the current document.
            const shown = (this.currentReadonly && this.readonlyPath) || this.currentDocument?.uri.fsPath;
            try {
                if (!shown) throw new Error('No document is open');
                const externalAssets = configuration.get<string>('externalAssetsPath')?.trim();
                patternSchema = await loadPatternSchema(patternRef, {
                    baseDir: nodePath.dirname(shown),
                    roots: [...workspaceRoots, ...(externalAssets ? [externalAssets] : [])],
                    hub: this.hubClient,
                });
            } catch (err) {
                log(`Cannot load pattern '${patternRef}': ${describeError(err)}`);
            }
        }
        this.postMessage({ type: 'schemasResult', requestId, patternSchema, localSchemas });
    }

    private handleCanvasChanged(json: string, base: string): void {
        if (!this.currentDocument || this.currentReadonly) return;
        if (!this.syncCoordinator.canvasChanged()) return;

        // Each change carries the whole document, so a queued change that the new one
        // was made from can be replaced by it.
        const document = this.currentDocument;
        const last = this.pendingCanvasEdits[this.pendingCanvasEdits.length - 1];
        if (last && last.document === document && last.json === base) {
            last.json = json;
        } else {
            this.pendingCanvasEdits.push({ document, base, json });
        }
        if (!this.applyingCanvasEdits) {
            this.canvasWrite = this.applyPendingCanvasEdits();
        }
    }

    /**
     * Writes queued canvas changes one at a time. Each range is built
     * just before its edit is applied, so it never comes from text that an earlier,
     * still-pending edit is about to replace.
     */
    private async applyPendingCanvasEdits(): Promise<void> {
        this.applyingCanvasEdits = true;
        try {
            let next = this.pendingCanvasEdits.shift();
            while (next) {
                const { document, base, json } = next;
                // The canvas shows the last text that it could read. Do not write it over newer text.
                if (!isWritable(document.getText())) {
                    void vscode.window.showWarningMessage(
                        'CALM Canvas did not save your change. Correct the JSON errors in the file first.'
                    );
                    next = this.pendingCanvasEdits.shift();
                    continue;
                }
                // The text changed before the canvas saw it. Keep it, and show it.
                if (comparable(document.getText()) !== comparable(base)) {
                    this.log.appendLine('[CanvasPanel] Skipped a canvas edit of older text');
                    this.postMessage({ type: 'modelUpdated', json: document.getText(), source: 'text-editor' });
                    next = this.pendingCanvasEdits.shift();
                    continue;
                }
                const edit = new vscode.WorkspaceEdit();
                const { start, end, text } = changedLines(document.getText(), json);
                const range = new vscode.Range(document.positionAt(start), document.positionAt(end));
                edit.replace(document.uri, range, text);
                try {
                    await vscode.workspace.applyEdit(edit);
                } catch (err) {
                    this.log.appendLine(`[CanvasPanel] Failed to apply canvas edit: ${String(err)}`);
                }
                next = this.pendingCanvasEdits.shift();
            }
        } finally {
            this.applyingCanvasEdits = false;
        }
    }

    private registerFileWatcher(_document: vscode.TextDocument): void {
        this.fileWatcher?.dispose();
        this.fileWatcher = vscode.workspace.createFileSystemWatcher(
            '**/*.json'
        );
        this.fileWatcher.onDidChange(
            (uri) => void this.pushFileToWebview(uri),
            null,
            this.disposables
        );
        this.fileWatcher.onDidCreate(
            (uri) => void this.pushFileToWebview(uri),
            null,
            this.disposables
        );

        vscode.workspace.onDidSaveTextDocument(
            (doc) => void this.pushFileToWebview(doc.uri),
            null,
            this.disposables
        );

        vscode.workspace.onDidChangeTextDocument(
            ({ document }) => this.handleTextChanged(document),
            null,
            this.disposables
        );
    }

    /** Sends unsaved changes made outside the canvas, so that it does not show or write older text. */
    private handleTextChanged(document: vscode.TextDocument): void {
        const isShown = () => !this.currentReadonly
            && document.uri.toString() === this.currentDocument?.uri.toString();
        // The canvas has its own write already
        if (this.applyingCanvasEdits || !isShown()) return;
        clearTimeout(this.textChangeTimer);
        this.textChangeTimer = setTimeout(() => {
            if (this.applyingCanvasEdits || !isShown()) return;
            this.postMessage({ type: 'modelUpdated', json: document.getText(), source: 'text-editor' });
        }, TEXT_CHANGE_DELAY_MS);
    }

    private async pushFileToWebview(uri: vscode.Uri): Promise<void> {
        if (!this.currentDocument || this.currentReadonly) return;
        if (uri.fsPath !== this.currentDocument.uri.fsPath) return;
        if (!this.syncCoordinator.fileChanged()) return;
        try {
            const bytes = await vscode.workspace.fs.readFile(uri);
            this.postMessage({
                type: 'modelUpdated',
                // The editor's text has no byte order mark, and the two must compare equal
                json: Buffer.from(bytes).toString('utf-8').replace(/^\uFEFF/, ''),
                source: 'file',
            });
        } catch {
            /* file removed or unreadable — nothing to sync */
        }
    }
}
