import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { CanvasPanel } from './canvas-panel';

const child = vscode.Uri.file('/w/child.calm.json');
const root = vscode.Uri.file('/w/root.calm.json');
const saved: string[] = [];

function panel() {
    const posted: { type: string; requestId: number }[] = [];
    const harness = Object.assign(Object.create(CanvasPanel.prototype), {
        currentDocument: { uri: child },
        currentReadonly: false,
        canvasWrite: Promise.resolve(),
        saveRequests: new Map(),
        lastSaveRequest: 0,
        postMessage: (m: { type: string; requestId: number }) => posted.push(m),
    });
    const press = () => {
        harness.requestSave();
        return posted[posted.length - 1]?.requestId;
    };
    const reply = (requestId: number) =>
        Reflect.apply(Reflect.get(CanvasPanel.prototype, 'handleMessage'), harness, [{ type: 'saveDocument', requestId }]);
    return { harness, posted, press, reply };
}

const settle = () => new Promise((resolve) => setTimeout(resolve));

beforeEach(() => {
    saved.length = 0;
    (vscode.workspace as any).openTextDocument = async (uri: vscode.Uri) => ({ save: async () => saved.push(uri.fsPath) });
});

describe('CanvasPanel save', () => {
    it('saves the shown document after the canvas edit in progress', async () => {
        let written = () => {};
        const { harness, press, reply } = panel();
        harness.canvasWrite = new Promise<void>((resolve) => { written = resolve; });

        reply(press()!);
        await settle();
        expect(saved).toEqual([]);

        written();
        await settle();
        expect(saved).toEqual([child.fsPath]);
    });

    it('saves the document of each request, when the canvas has moved on before the reply', async () => {
        const { harness, press, reply } = panel();

        const first = press()!;
        harness.currentDocument = { uri: root };
        const second = press()!;
        reply(first);
        reply(second);
        await settle();

        expect(saved).toEqual([child.fsPath, root.fsPath]);
    });

    it('asks for no save of a read-only document', () => {
        const { harness, posted, press } = panel();
        harness.currentReadonly = true;

        press();

        expect(posted).toEqual([]);
    });

    it('saves nothing for a request that it did not make', async () => {
        const { reply } = panel();

        reply(7);
        await settle();

        expect(saved).toEqual([]);
    });
});
