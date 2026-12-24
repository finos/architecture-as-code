import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { CanvasPanel } from './canvas-panel';

const uri = vscode.Uri.file('/w/a.calm.json');

function panel() {
    return Object.assign(Object.create(CanvasPanel.prototype), {
        currentDocument: { uri },
        currentReadonly: false,
        saveDocument: Reflect.get(CanvasPanel.prototype, 'saveDocument'),
    });
}

describe('CanvasPanel save', () => {
    const save = vi.fn();
    const send = (harness: object) =>
        Reflect.apply(Reflect.get(CanvasPanel.prototype, 'handleMessage'), harness, [{ type: 'saveDocument' }]);

    beforeEach(() => {
        save.mockReset();
        (vscode.workspace as any).openTextDocument = async () => ({ uri, save });
    });

    it('saves the shown document after the canvas edit in progress', async () => {
        let written = () => {};
        const harness = panel();
        harness.canvasWrite = new Promise<void>((resolve) => { written = resolve; });

        send(harness);
        await Promise.resolve();
        expect(save).not.toHaveBeenCalled();

        written();
        await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
    });

    it('does not save a read-only document', async () => {
        const harness = Object.assign(panel(), { currentReadonly: true, canvasWrite: Promise.resolve() });

        send(harness);
        await new Promise((resolve) => setTimeout(resolve));

        expect(save).not.toHaveBeenCalled();
    });
});
