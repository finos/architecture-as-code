import AdmZip from 'adm-zip';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { assertSafeEntryPath, getImportDestination, runImportCommand } from './import';

let tempDir: string;

beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'calm-import-'));
});

afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
});

function createArchive(name = 'architecture-export.zip'): string {
    const archivePath = path.join(tempDir, name);
    const archive = new AdmZip();
    archive.addFile('index.md', Buffer.from('# Index'));
    archive.addFile('docs/architecture.md', Buffer.from('# Architecture'));
    addManifest(archive);
    archive.writeZip(archivePath);
    return archivePath;
}

function addManifest(archive: AdmZip): void {
    const files = archive.getEntries().filter(entry => !entry.isDirectory && entry.entryName !== 'manifest.json')
        .map(entry => {
            const data = entry.getData();
            return {
                path: entry.entryName,
                sha256: crypto.createHash('sha256').update(data).digest('hex'),
                size: data.length,
            };
        });
    archive.addFile('manifest.json', Buffer.from(JSON.stringify({
        generatedAt: new Date().toISOString(),
        entryPoint: files[0]?.path,
        fileCount: files.length,
        files,
    })));
}

describe('getImportDestination', () => {
    it('uses the archive directory and archive name by default', () => {
        expect(getImportDestination('/tmp/architecture-export.zip')).toBe('/tmp/architecture-export');
    });

    it('uses the supplied parent directory and preserves the archive name', () => {
        expect(getImportDestination('/tmp/architecture-export.zip', '/tmp/imports')).toBe('/tmp/imports/architecture-export');
    });

    it('rejects archive names that produce empty directory names', () => {
        expect(() => getImportDestination('/tmp/.zip')).toThrow('Import archive name must produce a valid destination directory');
    });

    it('rejects archive names that produce dot directory names', () => {
        expect(() => getImportDestination('/tmp/..zip')).toThrow('Import archive name must produce a valid destination directory');
    });
});

describe('runImportCommand', () => {
    it('extracts the archive into a folder named after the zip', () => {
        const archivePath = createArchive();

        const result = runImportCommand({ inputPath: archivePath, verbose: false });

        expect(result.fileCount).toBe(3);
        expect(result.destinationPath).toBe(path.join(tempDir, 'architecture-export'));
        expect(fs.readFileSync(path.join(result.destinationPath, 'index.md'), 'utf8')).toBe('# Index');
        expect(fs.readFileSync(path.join(result.destinationPath, 'docs', 'architecture.md'), 'utf8')).toBe('# Architecture');
    });

    it('extracts under a supplied parent directory while preserving the zip name', () => {
        const archivePath = createArchive('bundle.zip');
        const outputDir = path.join(tempDir, 'imports');

        const result = runImportCommand({ inputPath: archivePath, outputDir, verbose: false });

        expect(result.destinationPath).toBe(path.join(outputDir, 'bundle'));
        expect(fs.existsSync(path.join(outputDir, 'bundle', 'manifest.json'))).toBe(true);
    });

    it('rejects a non-empty destination without overwriting existing files', () => {
        const archivePath = createArchive('project.zip');
        const destinationPath = path.join(tempDir, 'project');
        fs.mkdirSync(destinationPath);
        fs.writeFileSync(path.join(destinationPath, 'index.md'), '# Local edits');

        expect(() => runImportCommand({ inputPath: archivePath, verbose: false }))
            .toThrow(`Import destination is not empty: ${destinationPath}`);
        expect(fs.readFileSync(path.join(destinationPath, 'index.md'), 'utf8')).toBe('# Local edits');
    });

    it('rejects path traversal entries before extracting', () => {
        expect(() => assertSafeEntryPath('../outside.txt')).toThrow('Unsafe ZIP entry path');
        expect(() => assertSafeEntryPath('/outside.txt')).toThrow('Unsafe ZIP entry path');
    });

    it('rejects Windows drive-relative paths', () => {
        // C:outside.txt is drive-relative, not absolute, but still unsafe
        expect(() => assertSafeEntryPath('C:outside.txt')).toThrow('Unsafe ZIP entry path');
        expect(() => assertSafeEntryPath('D:file.txt')).toThrow('Unsafe ZIP entry path');
        // C:/path is absolute and should also be rejected
        expect(() => assertSafeEntryPath('C:/outside.txt')).toThrow('Unsafe ZIP entry path');
    });

    it('rejects extraction when a destination directory is a symlink to another location', () => {
        const archivePath = createArchive('symlink.zip');
        const destinationPath = path.join(tempDir, 'imports', 'symlink');
        const outsideDir = path.join(tempDir, 'outside');

        fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
        fs.mkdirSync(destinationPath, { recursive: true });
        fs.mkdirSync(outsideDir, { recursive: true });
        fs.symlinkSync(outsideDir, path.join(destinationPath, 'docs'), 'dir');

        expect(() => runImportCommand({ inputPath: archivePath, outputDir: path.join(tempDir, 'imports'), verbose: false }))
            .toThrow('Unsafe ZIP entry path');
    });

    it('rejects extraction when the destination itself is a symlink', () => {
        const archivePath = createArchive('symlink-dest.zip');
        const importsDir = path.join(tempDir, 'imports');
        const destinationPath = path.join(importsDir, 'symlink-dest');
        const outsideDir = path.join(tempDir, 'outside');

        fs.mkdirSync(importsDir, { recursive: true });
        fs.mkdirSync(outsideDir, { recursive: true });
        // Make the destination itself a symlink to outside
        fs.symlinkSync(outsideDir, destinationPath, 'dir');

        expect(() => runImportCommand({ inputPath: archivePath, outputDir: importsDir, verbose: false }))
            .toThrow('Unsafe ZIP extraction destination');
    });

    it('writes to the real path when the output directory is reached through a symlink', () => {
        const archivePath = createArchive('via-link.zip');
        const realImports = path.join(tempDir, 'real-imports');
        const linkedImports = path.join(tempDir, 'linked-imports');
        fs.mkdirSync(realImports, { recursive: true });
        fs.symlinkSync(realImports, linkedImports, 'dir');

        const result = runImportCommand({ inputPath: archivePath, outputDir: linkedImports, verbose: false });

        const realDestination = path.join(fs.realpathSync(realImports), 'via-link');
        expect(fs.readFileSync(path.join(realDestination, 'index.md'), 'utf8')).toBe('# Index');
        expect(result.fileCount).toBe(3);
    });

    it.each([
        ['changed content', (zip: AdmZip) => zip.updateFile('index.md', Buffer.from('altered')), 'integrity check failed'],
        ['missing file', (zip: AdmZip) => zip.deleteFile('index.md'), 'missing file'],
        ['unlisted file', (zip: AdmZip) => zip.addFile('extra.txt', Buffer.from('extra')), 'unlisted file'],
        ['missing manifest', (zip: AdmZip) => zip.deleteFile('manifest.json'), 'manifest.json not found'],
    ])('rejects %s before creating a destination', (_case, change, message) => {
        const archivePath = createArchive();
        const zip = new AdmZip(archivePath);
        change(zip);
        zip.writeZip(archivePath);

        expect(() => runImportCommand({ inputPath: archivePath, verbose: false })).toThrow(message);
        expect(fs.existsSync(getImportDestination(archivePath))).toBe(false);
    });

    it('rejects an invalid size and count before extracting', () => {
        const archivePath = createArchive();
        const zip = new AdmZip(archivePath);
        const manifest = JSON.parse(zip.getEntry('manifest.json')!.getData().toString());
        manifest.files[0].size += 1;
        zip.updateFile('manifest.json', Buffer.from(JSON.stringify(manifest)));
        zip.writeZip(archivePath);
        expect(() => runImportCommand({ inputPath: archivePath, verbose: false })).toThrow('integrity check failed');
        manifest.fileCount += 1;
        zip.updateFile('manifest.json', Buffer.from(JSON.stringify(manifest)));
        zip.writeZip(archivePath);
        expect(() => runImportCommand({ inputPath: archivePath, verbose: false })).toThrow('invalid manifest structure');
    });

    it('rejects duplicate manifest paths and entry points not listed', () => {
        const archivePath = createArchive();
        const zip = new AdmZip(archivePath);
        const manifest = JSON.parse(zip.getEntry('manifest.json')!.getData().toString());
        manifest.files.push(manifest.files[0]);
        manifest.fileCount += 1;
        zip.updateFile('manifest.json', Buffer.from(JSON.stringify(manifest)));
        zip.writeZip(archivePath);
        expect(() => runImportCommand({ inputPath: archivePath, verbose: false })).toThrow('duplicate file');
        manifest.files.pop();
        manifest.fileCount -= 1;
        manifest.entryPoint = 'other.md';
        zip.updateFile('manifest.json', Buffer.from(JSON.stringify(manifest)));
        zip.writeZip(archivePath);
        expect(() => runImportCommand({ inputPath: archivePath, verbose: false })).toThrow('entryPoint is not listed');
    });

    it('rejects a malformed manifest before extraction', () => {
        const archivePath = createArchive();
        const zip = new AdmZip(archivePath);
        zip.updateFile('manifest.json', Buffer.from('{'));
        zip.writeZip(archivePath);
        expect(() => runImportCommand({ inputPath: archivePath, verbose: false })).toThrow('not valid JSON');
        expect(fs.existsSync(getImportDestination(archivePath))).toBe(false);
    });
});
