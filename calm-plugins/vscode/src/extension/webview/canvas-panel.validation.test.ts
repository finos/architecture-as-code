import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { CanvasPanel } from './canvas-panel';
import type { ValidationResult } from '../services/validation-diagnostics';

const uri = vscode.Uri.file('/w/a.calm.json');
const issue = (severity: 'error' | 'warning' | 'info', nodeId?: string) => ({ severity, nodeId, message: 'm' });
const result = (issues: ReturnType<typeof issue>[]): ValidationResult => ({
    issues, canvas: { nodes: {}, errors: 1, warnings: 0, checked: { nodes: 2, controls: 1 } },
});

function panel(validation: ValidationResult | undefined) {
    const harness = Object.assign(Object.create(CanvasPanel.prototype), {
        currentDocument: { uri },
        currentReadonly: false,
        postMessage: vi.fn(),
        diagnostics: { resultFor: () => validation },
    });
    const call = (method: string) => Reflect.apply(Reflect.get(CanvasPanel.prototype, method), harness, []);
    return { harness, call };
}

const command = vi.fn();

beforeEach(() => {
    (vscode.commands as any).executeCommand = command.mockReset();
    (vscode.workspace as any).openTextDocument = async () => ({ uri });
});

describe('CanvasPanel validation', () => {
    it('sends the problems of the shown document to the canvas', () => {
        const validation = result([issue('error', 'api')]);
        const { harness, call } = panel(validation);

        call('sendProblems');

        expect(harness.postMessage).toHaveBeenCalledWith({ type: 'canvasProblems', problems: validation.canvas });
    });

    it('tells the canvas when the shown document has not been checked', () => {
        const { harness, call } = panel(undefined);

        call('sendProblems');

        expect(harness.postMessage).toHaveBeenCalledWith({ type: 'canvasProblems', problems: null });
    });

    it('opens the Problems panel when the canvas asks for it', () => {
        Reflect.apply(Reflect.get(CanvasPanel.prototype, 'handleMessage'), panel(undefined).harness, [{ type: 'showProblems' }]);

        expect(command).toHaveBeenCalledWith('workbench.action.problems.focus');
    });

    it('gives the diagnostics the document that the canvas now shows', async () => {
        const { harness } = panel(result([]));
        harness.diagnostics.setCanvasDocument = vi.fn();

        // The harness stubs `postMessage`, so use the real one.
        delete harness.postMessage;
        harness.postMessage({ type: 'modelUpdated', json: '{}', source: 'file' });

        await vi.waitFor(() => expect(harness.diagnostics.setCanvasDocument).toHaveBeenCalledWith(harness.currentDocument));
    });
});

describe('CanvasPanel dispose', () => {
    it('releases a closed panel when the diagnostics then report a change', () => {
        const released = vi.fn();
        const { harness } = panel(undefined);
        delete harness.postMessage;
        const noop = { dispose: () => {} };
        Object.assign(harness, {
            // As VS Code does for a panel that is closed
            panel: { dispose: () => {}, get webview(): never { throw new Error('Webview is disposed'); } },
            navigations: new AbortController(),
            syncCoordinator: noop,
            selectionSync: noop,
            disposables: [],
            disposeCallbacks: [released],
        });
        // The clear of a document with no editor tab calls the listener of the panel
        harness.diagnostics.setCanvasDocument = () => Reflect.apply(Reflect.get(CanvasPanel.prototype, 'sendProblems'), harness, []);

        harness.dispose = CanvasPanel.prototype.dispose;
        harness.dispose();

        expect(released).toHaveBeenCalled();
    });
});
