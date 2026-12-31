import { describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { CanvasPanel } from './canvas-panel';

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('CanvasPanel: a canvas edit that is still being written', () => {
    it.each([
        { type: 'requestExportBundle' },
        { type: 'requestImportSvg' },
        { type: 'drillInto', label: 'a', path: 'a.calm.json', calmType: 'system' },
        { type: 'drillUp', index: 0 },
    ])('is finished before $type', async (message) => {
        const acted = vi.fn();
        (vscode.commands as any).executeCommand = acted;
        let written = () => {};
        const harness = Object.assign(Object.create(CanvasPanel.prototype), {
            currentDocument: { uri: vscode.Uri.file('/w/a.calm.json') },
            canvasWrite: new Promise<void>((resolve) => { written = resolve; }),
            navigation: Promise.resolve(),
            navigations: new AbortController(),
            log: { appendLine: () => {} },
            handleImportSvg: acted,
            handleDrillInto: acted,
            handleDrillUp: acted,
        });

        Reflect.apply(Reflect.get(CanvasPanel.prototype, 'handleMessage'), harness, [message]);
        await settle();
        expect(acted).not.toHaveBeenCalled();

        written();
        await settle();
        expect(acted).toHaveBeenCalledOnce();
    });
});
