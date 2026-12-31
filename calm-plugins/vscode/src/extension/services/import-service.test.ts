import AdmZip from 'adm-zip';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as vscode from 'vscode';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { ImportCancelledError, ImportService } from './import-service';

describe('ImportService bundle integrity', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'calm-vscode-import-'));
    const zipPath = path.join(tempDir, 'bundle.zip');
    const parent = path.join(tempDir, 'imports');
    const originalShowOpenDialog = vscode.window.showOpenDialog;

    afterAll(() => {
        fs.rmSync(tempDir, { recursive: true, force: true });
    });

    afterEach(() => {
        fs.rmSync(zipPath, { force: true });
        fs.rmSync(parent, { recursive: true, force: true });
        vscode.window.showOpenDialog = originalShowOpenDialog;
        vi.restoreAllMocks();
    });

    function writeArchive(content: string): void {
        const data = Buffer.from(content);
        const zip = new AdmZip();
        zip.addFile('index.md', data);
        zip.addFile('manifest.json', Buffer.from(JSON.stringify({
            generatedAt: new Date().toISOString(),
            entryPoint: 'index.md',
            fileCount: 1,
            files: [{
                path: 'index.md',
                size: data.length,
                sha256: crypto.createHash('sha256').update(data).digest('hex'),
            }],
        })));
        zip.writeZip(zipPath);
    }

    function createService(): ImportService {
        vscode.window.showOpenDialog = vi.fn(async () => [vscode.Uri.file(parent)]);
        const service = new ImportService({ appendLine: vi.fn() } as unknown as vscode.OutputChannel);
        vi.spyOn(
            service as unknown as { openImportedArchitecture: (dir: string, manifest: unknown) => Promise<void> },
            'openImportedArchitecture'
        ).mockResolvedValue(undefined);
        return service;
    }

    it('extracts a valid bundle and opens its entry point', async () => {
        writeArchive('# Index');
        const service = createService();
        const result = await service.importBundle({ zipPath });
        expect(result.fileCount).toBe(2);
        expect(result.extractedPath).toBe(path.join(parent, 'bundle'));
        expect(fs.readFileSync(path.join(result.extractedPath, 'index.md'), 'utf8')).toBe('# Index');
        expect(service['openImportedArchitecture']).toHaveBeenCalledWith(result.extractedPath, expect.objectContaining({ entryPoint: 'index.md' }));
    });

    it('selects a folder instead of using a save dialog', async () => {
        writeArchive('# Index');
        const service = createService();

        await service.importBundle({ zipPath });

        expect(vscode.window.showOpenDialog).toHaveBeenCalledWith(expect.objectContaining({
            canSelectFiles: false,
            canSelectFolders: true,
            canSelectMany: false,
            defaultUri: expect.anything(),
        }));
    });

    it('rejects modified content before writing any files', async () => {
        writeArchive('# Index');
        const zip = new AdmZip(zipPath);
        zip.updateFile('index.md', Buffer.from('# Tampered'));
        zip.writeZip(zipPath);

        await expect(createService().importBundle({ zipPath })).rejects.toThrow('integrity check failed');
        expect(fs.existsSync(path.join(parent, 'bundle'))).toBe(false);
    });

    it.each([
        ['in the declared size of a file', (archive: Buffer) => archive.writeUInt32LE(300 * 1024 * 1024, archive.indexOf('PK\x01\x02', 0, 'latin1') + 24)],
        // adm-zip fails with another error if it reads the entries.
        ['in the number of entries', (archive: Buffer) => archive.writeUInt16LE(10_001, archive.lastIndexOf('PK\x05\x06', undefined, 'latin1') + 8)],
        ['on disk', () => fs.truncateSync(zipPath, 201 * 1024 * 1024)],
    ])('refuses a bundle that is too large %s', async (_, enlarge) => {
        writeArchive('# Index');
        const archive = fs.readFileSync(zipPath);
        enlarge(archive);
        if (fs.statSync(zipPath).size === archive.length) fs.writeFileSync(zipPath, archive);

        await expect(createService().importBundle({ zipPath })).rejects.toThrow('The CALM bundle is too large');
        expect(fs.existsSync(parent)).toBe(false);
    });

    it('imports 10,000 entries in a folder that is not an entry', async () => {
        const data = Buffer.from('x');
        const sha256 = crypto.createHash('sha256').update(data).digest('hex');
        const files = Array.from({ length: 9_999 }, (_, i) => ({ path: `docs/${i}.md`, size: 1, sha256 }));
        const zip = new AdmZip();
        files.forEach((file) => zip.addFile(file.path, data));
        zip.addFile('manifest.json', Buffer.from(JSON.stringify({ generatedAt: '', entryPoint: 'docs/0.md', fileCount: files.length, files })));
        zip.writeZip(zipPath);

        expect((await createService().importBundle({ zipPath })).fileCount).toBe(10_000);
        // It writes 10,000 files, which is slow on a busy computer
    }, 60_000);

    describe('when the folder already exists', () => {
        const existing = path.join(parent, 'bundle');

        function createExisting(): void {
            fs.mkdirSync(existing, { recursive: true });
            fs.writeFileSync(path.join(existing, 'index.md'), 'mine');
        }

        function expectUnchanged(): void {
            expect(fs.readdirSync(existing)).toEqual(['index.md']);
            expect(fs.readFileSync(path.join(existing, 'index.md'), 'utf8')).toBe('mine');
        }

        it('imports into a new folder with the name that the user enters', async () => {
            writeArchive('# Index');
            createExisting();
            const input = vi.spyOn(vscode.window, 'showInputBox').mockResolvedValue('bundle-2');

            const service = createService();

            const result = await service.importBundle({ zipPath });

            expect(result.extractedPath).toBe(path.join(parent, 'bundle-2'));
            expect(service['openImportedArchitecture']).toHaveBeenCalledWith(path.join(parent, 'bundle-2'), expect.anything());
            expect(fs.readFileSync(path.join(parent, 'bundle-2', 'index.md'), 'utf8')).toBe('# Index');
            expectUnchanged();
            const validate = input.mock.calls[0]![0]!.validateInput!;
            expect(await validate('bundle')).toContain('already exists');
            expect(await validate('../bundle')).toContain('valid destination directory');
            expect(await validate('bundle-3')).toBeUndefined();
        });

        it.each([
            ['the user cancels', undefined, ImportCancelledError],
            ['the new name exists too', 'bundle', 'already exists'],
        ])('changes and opens nothing when %s', async (_case, name, error) => {
            writeArchive('# Index');
            createExisting();
            vi.spyOn(vscode.window, 'showInputBox').mockResolvedValue(name);
            const service = createService();

            await expect(service.importBundle({ zipPath })).rejects.toThrow(error);

            expectUnchanged();
            expect(fs.readdirSync(parent)).toEqual(['bundle']);
            expect(service['openImportedArchitecture']).not.toHaveBeenCalled();
        });
    });
});
