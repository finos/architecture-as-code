import type { PatternStandard } from '../panels/pattern-instantiation';
import { useCanvasStore } from './canvas-store';
import type { ControlIdentity, ExtToWebviewMessage, ModelElement } from '../../extension/types/messages';
import type { ControlBrowseGroup } from '../../extension/services/control-asset-service';
import type { ParsedRequirement } from '../../extension/services/requirement-parser';
import type { LocalSchema } from '../../core/local-schema';
import { postMessage } from '../vscode-api';
import { commitField } from '../utils/commit-field';

// --- Correlated request/response result shapes (mirror the discriminated
// unions in messages.ts, minus the transport `type`/`requestId` fields). ---
export type ControlBrowseResult =
    | { ok: true; groups: ControlBrowseGroup[] }
    | { ok: false; error: string };
export type ControlDomainResult =
    | { ok: true; group: ControlBrowseGroup }
    | { ok: false; error: string };
export type ControlVersionsResult =
    | { ok: true; versions: string[] }
    | { ok: false; error: string };
export type ControlResolveResult =
    | { ok: true; parsed: ParsedRequirement; warnings: string[] }
    | { ok: false; error: string };
export type SaveControlResult = { ok: true } | { ok: false; error: string };

type ModelUpdateCallback = (
    json: string,
    source: 'file' | 'ai' | 'text-editor' | 'import',
    drillLevel?: number
) => void;
type PatternsLoadedCallback = (patterns: unknown[]) => void;
type StandardNodesLoadedCallback = (nodes: unknown[]) => void;
type DrillResultCallback = (
    json: string,
    label: string,
    filePath: string,
    readonly?: boolean,
    solution?: unknown
) => void;
type DefinitionResolvedCallback = (
    nodeId: string,
    controls: Record<string, unknown>
) => void;
type DefinitionResolutionFailedCallback = (
    nodeId: string,
    error: string
) => void;
let modelUpdateCallback: ModelUpdateCallback | undefined;
let patternsLoadedCallback: PatternsLoadedCallback | undefined;
let standardNodesLoadedCallback: StandardNodesLoadedCallback | undefined;
let drillResultCallback: DrillResultCallback | undefined;
let definitionResolvedCallback: DefinitionResolvedCallback | undefined;
let definitionResolutionFailedCallback: DefinitionResolutionFailedCallback | undefined;

type HubLoadingCallback = (loading: boolean) => void;
let hubLoadingCallback: HubLoadingCallback | undefined;

type ControlsChangedCallback = () => void;
let controlsChangedCallback: ControlsChangedCallback | undefined;

// --- Correlation infrastructure for control request/response messages. ---
type PendingResolver = (msg: ExtToWebviewMessage) => void;
const pending = new Map<
    string,
    { resolve: PendingResolver; timer: ReturnType<typeof setTimeout> }
>();
let requestCounter = 0;
const REQUEST_TIMEOUT_MS = 15000;

function nextRequestId(): string {
    requestCounter += 1;
    return `req-${Date.now()}-${requestCounter}`;
}

function registerPending(
    requestId: string,
    resolve: PendingResolver,
    onTimeout: () => void
): void {
    const timer = setTimeout(() => {
        pending.delete(requestId);
        onTimeout();
    }, REQUEST_TIMEOUT_MS);
    pending.set(requestId, { resolve, timer });
}

function settlePending(requestId: string, msg: ExtToWebviewMessage): void {
    const entry = pending.get(requestId);
    if (!entry) return;
    clearTimeout(entry.timer);
    pending.delete(requestId);
    entry.resolve(msg);
}

export function setModelUpdateCallback(cb: ModelUpdateCallback): void {
    modelUpdateCallback = cb;
}
export function setPatternsLoadedCallback(cb: PatternsLoadedCallback): void {
    patternsLoadedCallback = cb;
}
export function setStandardNodesLoadedCallback(
    cb: StandardNodesLoadedCallback
): void {
    standardNodesLoadedCallback = cb;
}
export function setDrillResultCallback(cb: DrillResultCallback): void {
    drillResultCallback = cb;
}
export function setDefinitionResolvedCallback(
    cb: DefinitionResolvedCallback
): void {
    definitionResolvedCallback = cb;
}
export function setDefinitionResolutionFailedCallback(
    cb: DefinitionResolutionFailedCallback
): void {
    definitionResolutionFailedCallback = cb;
}
export function setHubLoadingCallback(cb: HubLoadingCallback): void {
    hubLoadingCallback = cb;
}

export function setControlsChangedCallback(cb: ControlsChangedCallback): void {
    controlsChangedCallback = cb;
}

let saveRequestedCallback: ((requestId: number) => void) | undefined;
export function setSaveRequestedCallback(cb: (requestId: number) => void): void {
    saveRequestedCallback = cb;
}
let selectElementCallback: ((element: ModelElement) => void) | undefined;
export function setSelectElementCallback(cb: (element: ModelElement) => void): void {
    selectElementCallback = cb;
}

export function initBridge(): void {
    window.addEventListener(
        'message',
        (event: MessageEvent<ExtToWebviewMessage>) => {
            const msg = event.data;
            switch (msg.type) {
                case 'modelUpdated':
                    modelUpdateCallback?.(msg.json, msg.source, msg.drillLevel);
                    break;
                case 'patternsLoaded':
                    patternsLoadedCallback?.(msg.patterns);
                    break;
                case 'hubLoading':
                    hubLoadingCallback?.(msg.loading);
                    break;
                case 'standardNodesLoaded':
                    standardNodesLoadedCallback?.(msg.nodes);
                    break;
                case 'drillResult':
                    drillResultCallback?.(
                        msg.json,
                        msg.label,
                        msg.filePath,
                        msg.readonly,
                        msg.solution
                    );
                    break;
                case 'definitionResolved':
                    definitionResolvedCallback?.(msg.nodeId, msg.controls);
                    break;
                case 'definitionResolutionFailed':
                    definitionResolutionFailedCallback?.(msg.nodeId, msg.error);
                    break;
                case 'canvasProblems':
                    useCanvasStore.getState().setProblems(msg.problems);
                    break;
                case 'saveRequested': {
                    commitField(document.activeElement as HTMLElement | null);
                    saveRequestedCallback?.(msg.requestId);
                    break;
                }
                case 'selectElement':
                    selectElementCallback?.(msg.element);
                    break;
                case 'controlsChanged':
                    controlsChangedCallback?.();
                    break;
                case 'controlBrowseResult':
                case 'controlDomainResult':
                case 'controlVersionsResult':
                case 'controlResolveResult':
                case 'saveControlResult':
                case 'schemasResult':
                case 'standardsResult':
                    settlePending(msg.requestId, msg);
                    break;
            }
        }
    );

    postMessage({ type: 'ready' });
}

export interface HostSchemas {
    /** The `$schema` of the pattern, or undefined when the host cannot load it. */
    patternSchema?: string;
    /** The schemas from `calm.schemas.additionalFolders`. */
    localSchemas: LocalSchema[];
}

/** What only the host can read to validate a document: its pattern and the local schemas. */
export function requestSchemas(patternRef?: string, onReply?: (schemas: HostSchemas) => void): Promise<HostSchemas> {
    const requestId = nextRequestId();
    return new Promise((resolve) => {
        // `onReply` runs when the reply or the time limit comes, before any promise callback
        const settle = (schemas: HostSchemas) => {
            onReply?.(schemas);
            resolve(schemas);
        };
        registerPending(
            requestId,
            (msg) => settle(msg.type === 'schemasResult' ? msg : { localSchemas: [] }),
            () => settle({ localSchemas: [] }),
        );
        postMessage({ type: 'requestSchemas', requestId, patternRef });
    });
}

export function showProblems(): void {
    postMessage({ type: 'showProblems' });
}

/** The Standards that the host can read, by URL. The others are not in the result. */
export function requestStandards(urls: string[]): Promise<Map<string, PatternStandard>> {
    const requestId = nextRequestId();
    return new Promise((resolve) => {
        registerPending(
            requestId,
            (msg) => resolve(new Map((msg.type === 'standardsResult' ? msg.standards : []).map((standard) => [standard.url, standard]))),
            () => resolve(new Map())
        );
        postMessage({ type: 'requestStandards', requestId, urls });
    });
}

export function notifySaveDocument(requestId: number): void {
    postMessage({ type: 'saveDocument', requestId });
}

/** `base` is the text that `json` was made from. The host does not write over any other text. */
export function notifyCanvasChanged(json: string, base: string): void {
    postMessage({ type: 'canvasChanged', json, base });
}

export function notifyDrillInto(
    label: string,
    path: string,
    calmType: string
): void {
    postMessage({ type: 'drillInto', label, path, calmType });
}

export function notifyDrillUp(index: number): void {
    postMessage({ type: 'drillUp', index });
}

export function notifyRequestGenerateSpec(): void {
    postMessage({ type: 'requestGenerateSpec' });
}

export function notifySaveStandardNode(
    filename: string,
    content: string
): void {
    postMessage({ type: 'saveStandardNode', filename, content });
}

export function notifySavePattern(
    filename: string,
    content: string
): void {
    postMessage({ type: 'savePattern', filename, content });
}

export function notifyRequestImportSvg(): void {
    postMessage({ type: 'requestImportSvg' });
}

export function notifyRequestExportBundle(): void {
    postMessage({ type: 'requestExportBundle' });
}

export function notifyRequestImportBundle(): void {
    postMessage({ type: 'requestImportBundle' });
}

export function notifyOpenControlInHub(ref: string, identity?: ControlIdentity): void {
    postMessage({
        type: 'openControlInHub',
        ref,
        ...(identity ? { hubId: identity.hubId, path: identity.path, variant: identity.variant } : {}),
    });
}

// --- Correlated control request functions. Each generates a requestId, stores
// the callback, and cleans up on response or timeout. ---

export function requestControlBrowse(
    callback: (result: ControlBrowseResult) => void
): void {
    const requestId = nextRequestId();
    registerPending(
        requestId,
        (msg) => {
            if (msg.type !== 'controlBrowseResult') return;
            callback(
                msg.ok
                    ? { ok: true, groups: msg.groups }
                    : { ok: false, error: msg.error }
            );
        },
        () => callback({ ok: false, error: 'timeout' })
    );
    postMessage({ type: 'requestControlBrowse', requestId });
}

export function requestControlsForDomain(
    domain: string,
    callback: (result: ControlDomainResult) => void
): void {
    const requestId = nextRequestId();
    registerPending(
        requestId,
        (msg) => {
            if (msg.type !== 'controlDomainResult') return;
            callback(
                msg.ok
                    ? { ok: true, group: msg.group }
                    : { ok: false, error: msg.error }
            );
        },
        () => callback({ ok: false, error: 'timeout' })
    );
    postMessage({ type: 'requestControlsForDomain', requestId, domain });
}

export function requestControlVersions(
    domain: string,
    controlName: string,
    callback: (result: ControlVersionsResult) => void,
    identity?: ControlIdentity
): void {
    const requestId = nextRequestId();
    registerPending(
        requestId,
        (msg) => {
            if (msg.type !== 'controlVersionsResult') return;
            callback(
                msg.ok
                    ? { ok: true, versions: msg.versions }
                    : { ok: false, error: msg.error }
            );
        },
        () => callback({ ok: false, error: 'timeout' })
    );
    postMessage({
        type: 'requestControlVersions',
        requestId,
        domain,
        controlName,
        ...(identity ? { hubId: identity.hubId, path: identity.path, variant: identity.variant } : {}),
    });
}

export function requestControlResolve(
    ref: string,
    callback: (result: ControlResolveResult) => void,
    identity?: ControlIdentity
): void {
    const requestId = nextRequestId();
    registerPending(
        requestId,
        (msg) => {
            if (msg.type !== 'controlResolveResult') return;
            callback(
                msg.ok
                    ? { ok: true, parsed: msg.parsed, warnings: msg.warnings }
                    : { ok: false, error: msg.error }
            );
        },
        () => callback({ ok: false, error: 'timeout' })
    );
    postMessage({
        type: 'requestControlResolve',
        requestId,
        ref,
        ...(identity ? { hubId: identity.hubId, path: identity.path, variant: identity.variant } : {}),
    });
}

export function requestSaveControl(
    filename: string,
    content: string,
    callback: (result: SaveControlResult) => void
): void {
    const requestId = nextRequestId();
    const resolve: PendingResolver = (msg) => {
        if (msg.type !== 'saveControlResult') return;
        callback(msg.ok ? { ok: true } : { ok: false, error: msg.error });
    };
    // No timeout — the extension host waits for the user to answer the
    // "Overwrite?" prompt, which can take arbitrarily long.
    pending.set(requestId, { resolve, timer: setTimeout(() => {}, 0x7FFFFFFF) });
    postMessage({ type: 'saveControl', requestId, filename, content });
}
