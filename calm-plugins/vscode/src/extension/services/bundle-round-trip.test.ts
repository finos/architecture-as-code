import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as vscode from 'vscode';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExportService } from './export-service';
import { ImportService } from './import-service';

describe('bundle export and import', () => {
    const channel = { appendLine: vi.fn() } as unknown as vscode.OutputChannel;
    let root: string;
    let source: string;

    beforeEach(() => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'calm-vscode-round-trip-'));
        source = path.join(root, 'source');
        fs.mkdirSync(source);
    });

    afterEach(() => {
        fs.rmSync(root, { recursive: true, force: true });
        vi.restoreAllMocks();
    });

    async function exportAndImport(architectures: string[]) {
        for (const name of architectures) fs.writeFileSync(path.join(source, name), '{"nodes":[]}');
        const zip = path.join(root, 'bundle.zip');
        vi.spyOn(vscode.window, 'showSaveDialog').mockResolvedValue(vscode.Uri.file(zip));
        await new ExportService(channel).exportBundle({ architecturePath: path.join(source, architectures[0]!) });

        vi.spyOn(vscode.window, 'showOpenDialog').mockResolvedValue([vscode.Uri.file(path.join(root, 'imports'))]);
        vi.spyOn(vscode.window, 'showInformationMessage').mockResolvedValue('Yes' as never);
        const execute = vi.spyOn(vscode.commands, 'executeCommand');
        await new ImportService(channel).importBundle({ zipPath: zip });
        return execute;
    }

    const opened = (name: string) => ['calm.openCanvas', expect.objectContaining({ fsPath: path.join(root, 'imports', 'bundle', name) })];

    it.each(['shop.calm.json', 'shop.architecture.json'])('opens %s in the canvas', async (name) => {
        const execute = await exportAndImport([name]);

        expect(execute).toHaveBeenCalledWith(...opened(name));
    });

    it('accepts the destination that the save dialog suggests', async () => {
        fs.writeFileSync(path.join(source, 'shop.calm.json'), '{"nodes":[]}');
        vi.spyOn(vscode.window, 'showSaveDialog').mockImplementation(async (options) => options?.defaultUri);

        const result = await new ExportService(channel).exportBundle({ architecturePath: path.join(source, 'shop.calm.json') });

        expect(result.archivePath).toBe(path.join(root, 'shop-export.zip'));
        expect(fs.existsSync(result.archivePath)).toBe(true);
    });

    it('asks which architecture to open when the bundle has several', async () => {
        const pick = vi.spyOn(vscode.window, 'showQuickPick').mockResolvedValue('b.architecture.json' as never);

        const execute = await exportAndImport(['a.calm.json', 'b.architecture.json']);

        expect(pick).toHaveBeenCalledWith(['a.calm.json', 'b.architecture.json'], expect.anything());
        expect(execute).toHaveBeenCalledWith(...opened('b.architecture.json'));
    });
});
