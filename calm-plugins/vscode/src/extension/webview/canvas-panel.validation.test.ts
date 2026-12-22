import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { CanvasPanel } from './canvas-panel';
import type { ValidationResult } from '../services/validation-diagnostics';

const uri = vscode.Uri.file('/w/a.calm.json');
const issue = (severity: 'error' | 'warning' | 'info', nodeId?: string) => ({ severity, nodeId, message: 'm' });
const result = (issues: ReturnType<typeof issue>[]): ValidationResult => ({
    issues, nodes: 2, controls: 1, canvas: { nodes: {}, errors: 1, warnings: 0 },
});

function panel(validation: ValidationResult | undefined) {
    const harness = Object.assign(Object.create(CanvasPanel.prototype), {
        currentDocument: { uri },
        currentReadonly: false,
        postMessage: vi.fn(),
        diagnostics: { resultFor: () => validation, validateNow: vi.fn(async () => validation) },
    });
    const call = (method: string) => Reflect.apply(Reflect.get(CanvasPanel.prototype, method), harness, []);
    return { harness, call };
}

const information = vi.fn();
const command = vi.fn();

beforeEach(() => {
    (vscode.window as any).showInformationMessage = information.mockReset();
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

    it('opens the Problems panel when there are problems', async () => {
        await panel(result([issue('error', 'api')])).call('handleValidate');

        expect(command).toHaveBeenCalledWith('workbench.action.problems.focus');
        expect(information).not.toHaveBeenCalled();
    });

    it('says what it checked when the document is valid', async () => {
        await panel(result([])).call('handleValidate');

        expect(information).toHaveBeenCalledWith('Valid: checked 2 node(s) and 1 control(s).');
        expect(command).not.toHaveBeenCalled();
    });

    it('opens the Problems panel, which has the syntax error, for text that does not parse', async () => {
        await panel(undefined).call('handleValidate');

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
