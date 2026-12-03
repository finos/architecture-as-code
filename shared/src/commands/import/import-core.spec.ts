import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    assertSafeEntryPath,
    getImportDestination,
    runImportCommand,
    type ImportCommandOptions,
    type ZipEntry,
    type ZipReader,
} from './import-core.js';
import type { ExportManifest } from '../export/export-core.js';
import type { Logger } from '../../logger.js';

let tempDir: string;

const logger: Logger = {
    log: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
};

beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'calm-shared-import-'));
    vi.clearAllMocks();
});

afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
});

function makeEntries(
    files: Record<string, string>,
    entryPoint = Object.keys(files)[0] ?? 'index.md'
): ZipEntry[] {
    const manifestFiles = Object.entries(files).map(([filePath, content]) => {
        const data = Buffer.from(content);
        return {
            path: filePath,
            sha256: crypto.createHash('sha256').update(data).digest('hex'),
            size: data.length,
        };
    });
    const manifest: ExportManifest = {
        generatedAt: new Date().toISOString(),
        entryPoint,
        fileCount: manifestFiles.length,
        files: manifestFiles,
    };
    const entries: ZipEntry[] = Object.entries(files).map(([entryName, content]) => {
        const data = Buffer.from(content);
        return { entryName, isDirectory: false, getData: () => data };
    });
    const manifestData = Buffer.from(JSON.stringify(manifest));
    entries.push({
        entryName: 'manifest.json',
        isDirectory: false,
        getData: () => manifestData,
    });
    return entries;
}

function writeArchive(): string {
    const archivePath = path.join(tempDir, 'bundle.zip');
    fs.writeFileSync(archivePath, 'zip fixture');
    return archivePath;
}

function runImport(
    archivePath: string,
    entries: ZipEntry[],
    outputDir?: string
) {
    const reader: ZipReader = { getEntries: () => entries };
    const options: ImportCommandOptions = { inputPath: archivePath, outputDir, verbose: false };
    return runImportCommand(options, reader, logger);
}

describe('getImportDestination', () => {
    it('uses the archive name under its parent or a supplied output directory', () => {
        expect(getImportDestination('/tmp/architecture-export.zip')).toBe('/tmp/architecture-export');
        expect(getImportDestination('/tmp/architecture-export.zip', '/tmp/imports'))
            .toBe('/tmp/imports/architecture-export');
    });

    it('rejects archive names that do not produce a destination name', () => {
        expect(() => getImportDestination('/tmp/.zip')).toThrow('valid destination directory');
        expect(() => getImportDestination('/tmp/..zip')).toThrow('valid destination directory');
    });
});

describe('assertSafeEntryPath', () => {
    it.each(['../outside', '/outside', 'C:outside', 'C:/outside', '\\\\server\\share'])(
        'rejects unsafe path %s',
        entryPath => expect(() => assertSafeEntryPath(entryPath)).toThrow('Unsafe ZIP entry path')
    );

    it('accepts a normalized relative path', () => {
        expect(() => assertSafeEntryPath('docs/architecture.md')).not.toThrow();
    });
});

describe('runImportCommand', () => {
    it('extracts verified files and directories beneath the archive-named destination', () => {
        const archivePath = writeArchive();
        const entries = makeEntries({ 'index.md': '# Index', 'docs/architecture.md': '# Architecture' });
        entries.push({
            entryName: 'assets/',
            isDirectory: true,
            getData: () => Buffer.alloc(0),
        });

        const result = runImport(archivePath, entries);

        expect(result.destinationPath).toBe(path.join(tempDir, 'bundle'));
        expect(result.fileCount).toBe(3);
        expect(fs.readFileSync(path.join(result.destinationPath, 'index.md'), 'utf8')).toBe('# Index');
        expect(fs.readFileSync(path.join(result.destinationPath, 'docs/architecture.md'), 'utf8'))
            .toBe('# Architecture');
        expect(fs.existsSync(path.join(result.destinationPath, 'assets'))).toBe(true);
        expect(logger.info).toHaveBeenCalledWith(expect.stringContaining('Imported 3 file(s)'));
    });

    it('supports output directories reached through a symlink', () => {
        const archivePath = writeArchive();
        const entries = makeEntries({ 'index.md': '# Index' });
        const realOutput = path.join(tempDir, 'real-imports');
        const linkedOutput = path.join(tempDir, 'linked-imports');
        fs.mkdirSync(realOutput);
        fs.symlinkSync(realOutput, linkedOutput, 'dir');

        const result = runImport(archivePath, entries, linkedOutput);

        expect(result.destinationPath).toBe(path.join(linkedOutput, 'bundle'));
        expect(fs.readFileSync(path.join(realOutput, 'bundle/index.md'), 'utf8')).toBe('# Index');
    });

    it('rejects missing archives and non-ZIP inputs', () => {
        const reader: ZipReader = { getEntries: vi.fn(() => []) };
        expect(() => runImportCommand({ inputPath: path.join(tempDir, 'missing.zip'), verbose: false }, reader, logger))
            .toThrow('Import archive not found');
        const textFile = path.join(tempDir, 'bundle.txt');
        fs.writeFileSync(textFile, 'not a zip');
        expect(() => runImportCommand({ inputPath: textFile, verbose: false }, reader, logger))
            .toThrow('must be a .zip file');
        expect(reader.getEntries).not.toHaveBeenCalled();
    });

    it('rejects malformed, missing, or inconsistent manifests before creating output', () => {
        const archivePath = writeArchive();
        const destination = getImportDestination(archivePath);

        expect(() => runImport(archivePath, [{ entryName: 'index.md', isDirectory: false, getData: () => Buffer.from('# Index') }]))
            .toThrow('manifest.json not found');
        expect(fs.existsSync(destination)).toBe(false);

        const malformed = makeEntries({ 'index.md': '# Index' });
        malformed.find(entry => entry.entryName === 'manifest.json')!.getData = () => Buffer.from('{');
        expect(() => runImport(archivePath, malformed)).toThrow('not valid JSON');

        const invalidStructure = makeEntries({ 'index.md': '# Index' });
        invalidStructure.find(entry => entry.entryName === 'manifest.json')!.getData = () =>
            Buffer.from(JSON.stringify({ fileCount: 2, files: [], entryPoint: 'index.md' }));
        expect(() => runImport(archivePath, invalidStructure)).toThrow('invalid manifest structure');
    });

    it('rejects changed, missing, unlisted, duplicate, and invalid manifest files', () => {
        const archivePath = writeArchive();

        const changed = makeEntries({ 'index.md': '# Index' });
        changed[0].getData = () => Buffer.from('# Changed');
        expect(() => runImport(archivePath, changed)).toThrow('integrity check failed');

        const missing = makeEntries({ 'index.md': '# Index' });
        missing.splice(0, 1);
        expect(() => runImport(archivePath, missing)).toThrow('missing file');

        const unlisted = makeEntries({ 'index.md': '# Index' });
        unlisted.push({ entryName: 'extra.txt', isDirectory: false, getData: () => Buffer.from('extra') });
        expect(() => runImport(archivePath, unlisted)).toThrow('unlisted file');

        const duplicate = makeEntries({ 'index.md': '# Index' });
        duplicate.push(duplicate[0]);
        expect(() => runImport(archivePath, duplicate)).toThrow('Duplicate ZIP entry');

        const invalidEntry = makeEntries({ 'index.md': '# Index' });
        const manifest = JSON.parse(invalidEntry.at(-1)!.getData().toString());
        manifest.files[0].sha256 = 'invalid';
        invalidEntry.at(-1)!.getData = () => Buffer.from(JSON.stringify(manifest));
        expect(() => runImport(archivePath, invalidEntry)).toThrow('invalid file entry');

        const invalidCount = makeEntries({ 'index.md': '# Index' });
        const invalidCountManifest = JSON.parse(invalidCount.at(-1)!.getData().toString());
        invalidCountManifest.files[0].size += 1;
        invalidCount.at(-1)!.getData = () => Buffer.from(JSON.stringify(invalidCountManifest));
        expect(() => runImport(archivePath, invalidCount)).toThrow('integrity check failed');
    });

    it('rejects invalid paths and entry points in ZIP files and manifests', () => {
        const archivePath = writeArchive();
        const unsafeZipEntry = makeEntries({ 'index.md': '# Index' });
        unsafeZipEntry.push({ entryName: '../outside.txt', isDirectory: false, getData: () => Buffer.from('x') });
        expect(() => runImport(archivePath, unsafeZipEntry)).toThrow('Unsafe ZIP entry path');

        const invalidPath = makeEntries({ 'index.md': '# Index' });
        invalidPath.push({ entryName: 'docs//', isDirectory: true, getData: () => Buffer.alloc(0) });
        expect(() => runImport(archivePath, invalidPath)).toThrow('Invalid ZIP entry path');

        const missingEntryPoint = makeEntries({ 'index.md': '# Index' }, 'other.md');
        expect(() => runImport(archivePath, missingEntryPoint)).toThrow('entryPoint is not listed');

        const unsafeEntryPoint = makeEntries({ 'index.md': '# Index' }, '../outside.md');
        expect(() => runImport(archivePath, unsafeEntryPoint)).toThrow('Unsafe ZIP entry path');
    });

    it('rejects symlinks in the extraction destination tree', () => {
        const archivePath = writeArchive();
        const outside = path.join(tempDir, 'outside');
        const imports = path.join(tempDir, 'imports');
        const destination = path.join(imports, 'bundle');
        fs.mkdirSync(outside);
        fs.mkdirSync(imports);
        fs.symlinkSync(outside, destination, 'dir');
        expect(() => runImport(archivePath, makeEntries({ 'index.md': '# Index' }), imports))
            .toThrow('Unsafe ZIP extraction destination');

        fs.rmSync(destination);
        fs.mkdirSync(destination);
        fs.symlinkSync(outside, path.join(destination, 'docs'), 'dir');
        expect(() => runImport(archivePath, makeEntries({ 'docs/file.md': '# Secret' }), imports))
            .toThrow('Unsafe ZIP entry path');
    });
});
