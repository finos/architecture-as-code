import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
    assertBundleSize,
    assertSafeEntryPath,
    getImportDestination,
    runImportCommand,
    type ZipEntry,
} from './import-core.js';
import type { ExportManifest } from '../export/export-core.js';
import type { Logger } from '../../logger.js';

describe('bundle import core', () => {
    let tempDirectory: string;
    let archivePath: string;

    const createLogger = () => ({
        debug: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        log: vi.fn(),
    }) as unknown as Logger;

    const makeEntry = (entryName: string, data: Buffer | string, isDirectory = false): ZipEntry => ({
        entryName,
        isDirectory,
        size: data.length,
        getData: () => Buffer.isBuffer(data) ? data : Buffer.from(data),
    });

    const makeManifest = (files: Array<{ path: string; data: Buffer }>, entryPoint = files[0]?.path ?? ''): Buffer => {
        const manifest: ExportManifest = {
            generatedAt: '2026-01-01T00:00:00.000Z',
            entryPoint,
            fileCount: files.length,
            files: files.map(({ path: filePath, data }) => ({
                path: filePath,
                sha256: crypto.createHash('sha256').update(data).digest('hex'),
                size: data.length,
            })),
        };
        return Buffer.from(JSON.stringify(manifest));
    };

    const runImport = (entries: ZipEntry[], outputDir = tempDirectory, directoryName?: string) => runImportCommand({
        inputPath: archivePath,
        outputDir,
        directoryName,
        verbose: false,
    }, { getEntries: () => entries }, createLogger());

    beforeEach(() => {
        tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'calm-import-'));
        archivePath = path.join(tempDirectory, 'bundle.zip');
        fs.writeFileSync(archivePath, 'mock zip');
    });

    afterEach(() => {
        fs.rmSync(tempDirectory, { recursive: true, force: true });
    });

    it.each([
        ['large files', [120, 81].map((size, i) => ({ ...makeEntry(`${i}.md`, ''), size: size * 1024 * 1024 }))],
        ['many files', Array.from({ length: 10_001 }, (_, i) => makeEntry(`${i}.md`, ''))],
    ])('refuses a bundle with too %s before it reads one', (_, entries) => {
        const getData = vi.fn(() => Buffer.alloc(0));

        expect(() => runImport(entries.map((entry) => ({ ...entry, getData })))).toThrow('The CALM bundle is too large');
        expect(getData).not.toHaveBeenCalled();
        expect(fs.existsSync(path.join(tempDirectory, 'bundle'))).toBe(false);
    });

    it('accepts a bundle of exactly 200 MB in 10,000 entries', () => {
        const entries = Array.from({ length: 10_000 }, (_, i) => makeEntry(`${i}.md`, ''));
        entries[0]!.size = 200 * 1024 * 1024;

        expect(() => assertBundleSize(entries)).not.toThrow();
        entries[1]!.size = 1;
        expect(() => assertBundleSize(entries)).toThrow('The CALM bundle is too large');
    });

    it('derives destinations from archive names and optional output directories', () => {
        expect(getImportDestination(archivePath)).toBe(path.join(tempDirectory, 'bundle'));
        expect(getImportDestination(archivePath, path.join(tempDirectory, 'output')))
            .toBe(path.join(tempDirectory, 'output', 'bundle'));
        expect(getImportDestination(path.join(tempDirectory, 'bundle.tar')))
            .toBe(path.join(tempDirectory, 'bundle.tar'));
        expect(() => getImportDestination('/')).toThrow('valid destination directory');
    });

    it('rejects absolute, empty, drive-prefixed, and traversing entry paths', () => {
        expect(() => assertSafeEntryPath('')).toThrow('Unsafe ZIP entry path');
        expect(() => assertSafeEntryPath('/absolute.txt')).toThrow('Unsafe ZIP entry path');
        expect(() => assertSafeEntryPath('C:\\absolute.txt')).toThrow('Unsafe ZIP entry path');
        expect(() => assertSafeEntryPath('docs/../secret.txt')).toThrow('Unsafe ZIP entry path');
        expect(() => assertSafeEntryPath('\\\\server\\share')).toThrow('Unsafe ZIP entry path');
        expect(() => assertSafeEntryPath('docs/spec.json')).not.toThrow();
    });

    it.each([
        '.git/config', 'docs/.git/config', '.git', '.GIT/config', '.git\\config', 'git~1/config',
        '.git /config', '.git./config', '.git::$INDEX_ALLOCATION/config', '.g\u200cit/config', '.g\ufe0fit/config',
        'HEAD', 'head', 'repo/HEAD', 'HEAD::$DATA',
    ])('rejects an entry that makes or changes a Git repository: %j', (entryPath) => {
        const data = Buffer.from('x');
        const manifest = makeManifest([{ path: 'index.md', data }, { path: entryPath.replaceAll('\\', '/'), data }]);

        expect(() => runImport([
            makeEntry('index.md', data),
            makeEntry(entryPath, data),
            makeEntry('manifest.json', manifest),
        ])).toThrow('must not contain a Git repository');
        expect(fs.existsSync(path.join(tempDirectory, 'bundle'))).toBe(false);
    });

    it.each(['docs/C:.git/config', 'docs/C:HEAD', 'docs/C:../C:.git/config', 'docs\\c:link/spec.json'])(
        'rejects a Windows drive prefix in a later segment: %s',
        (entryPath) => {
            expect(() => assertSafeEntryPath(entryPath)).toThrow('Unsafe ZIP entry path');
        },
    );

    it.each(['.gitignore', '.github/spec.json', 'my.git/spec.json', 'digit~1.md', 'head/spec.json', 'HEAD.md', 'header', '.DS_Store', 'docs/C4: context.md'])(
        'accepts an entry with a similar name: %s',
        (entryPath) => {
            expect(() => assertSafeEntryPath(entryPath)).not.toThrow();
        },
    );

    it.each(['.git.zip', '.vscode.zip', 'git~1.zip'])('rejects the archive name %s', (name) => {
        expect(() => getImportDestination(path.join(tempDirectory, name))).toThrow('valid destination directory');
    });

    it('accepts an archive with the name of a Git file that is not a repository as a folder', () => {
        expect(getImportDestination(path.join(tempDirectory, 'head.zip'))).toBe(path.join(tempDirectory, 'head'));
    });

    it('verifies and extracts listed files while creating archive directories', () => {
        const index = Buffer.from('# Architecture');
        const spec = Buffer.from('{"nodes":[]}');
        const manifest = makeManifest([
            { path: 'index.md', data: index },
            { path: 'docs/spec.json', data: spec },
        ]);
        const result = runImport([
            makeEntry('index.md', index),
            makeEntry('docs/', '', true),
            makeEntry('docs/spec.json', spec),
            makeEntry('manifest.json', manifest),
        ]);

        expect(result.fileCount).toBe(3);
        expect(fs.readFileSync(path.join(result.destinationPath, 'index.md'), 'utf8')).toBe('# Architecture');
        expect(fs.readFileSync(path.join(result.destinationPath, 'docs', 'spec.json'), 'utf8')).toBe('{"nodes":[]}');
    });

    const validBundle = () => {
        const data = Buffer.from('# Architecture');
        return [makeEntry('index.md', data), makeEntry('manifest.json', makeManifest([{ path: 'index.md', data }]))];
    };

    it('refuses a folder that already has files, and does not change it', () => {
        const destination = path.join(tempDirectory, 'bundle');
        fs.mkdirSync(destination);
        fs.writeFileSync(path.join(destination, 'index.md'), 'mine');

        expect(() => runImport(validBundle())).toThrow('already exists');
        expect(fs.readdirSync(destination)).toEqual(['index.md']);
        expect(fs.readFileSync(path.join(destination, 'index.md'), 'utf8')).toBe('mine');
    });

    it('refuses an empty folder, a file and a dangling symbolic link at the destination', () => {
        const destination = path.join(tempDirectory, 'bundle');

        fs.mkdirSync(destination);
        expect(() => runImport(validBundle())).toThrow('already exists');
        expect(fs.readdirSync(destination)).toEqual([]);
        fs.rmdirSync(destination);

        fs.writeFileSync(destination, 'mine');
        expect(() => runImport(validBundle())).toThrow('already exists');
        expect(fs.readFileSync(destination, 'utf8')).toBe('mine');
        fs.rmSync(destination);

        const outside = path.join(tempDirectory, 'outside');
        fs.symlinkSync(outside, destination);
        expect(() => runImport(validBundle())).toThrow('already exists');
        expect(fs.readlinkSync(destination)).toBe(outside);
        expect(fs.existsSync(outside)).toBe(false);
    });

    it('imports into a new folder with another name', () => {
        fs.mkdirSync(path.join(tempDirectory, 'bundle'));

        const result = runImport(validBundle(), tempDirectory, 'bundle-2');

        expect(result.destinationPath).toBe(path.join(tempDirectory, 'bundle-2'));
        expect(fs.readFileSync(path.join(result.destinationPath, 'index.md'), 'utf8')).toBe('# Architecture');
        expect(fs.readdirSync(path.join(tempDirectory, 'bundle'))).toEqual([]);
    });

    it.each(['', '.', '..', '../other', 'a/b', '/absolute', 'bundle/', '.vscode', '.git'])(
        'rejects %j as the name of the new folder',
        (name) => {
            expect(() => runImport(validBundle(), tempDirectory, name)).toThrow('valid destination directory');
        },
    );

    it('rejects invalid archives before extraction', () => {
        expect(() => runImport([makeEntry('../escape.txt', 'x')])).toThrow('Unsafe ZIP entry path');
        expect(() => runImport([])).toThrow('manifest.json not found');
        expect(() => runImport([makeEntry('manifest.json', '{')])).toThrow('not valid JSON');
        expect(() => runImport([makeEntry('manifest.json', JSON.stringify({ files: [], fileCount: 0 }))]))
            .toThrow('invalid manifest structure');
    });

    it('rejects duplicate, unlisted, and integrity-mismatched files', () => {
        const content = Buffer.from('good');
        const manifest = makeManifest([{ path: 'index.md', data: content }]);
        expect(() => runImport([
            makeEntry('index.md', content),
            makeEntry('index.md', content),
            makeEntry('manifest.json', manifest),
        ])).toThrow('Duplicate ZIP entry');
        expect(() => runImport([
            makeEntry('index.md', content),
            makeEntry('extra.md', 'extra'),
            makeEntry('manifest.json', manifest),
        ])).toThrow('unlisted file');
        expect(() => runImport([
            makeEntry('index.md', 'tampered'),
            makeEntry('manifest.json', manifest),
        ])).toThrow('integrity check failed');
    });

    it('rejects missing and malformed manifest entries', () => {
        const content = Buffer.from('index');
        const valid = makeManifest([{ path: 'index.md', data: content }]);
        const malformed = JSON.stringify({
            entryPoint: 'index.md',
            fileCount: 1,
            files: [{ path: '../index.md', sha256: 'a'.repeat(64), size: 5 }],
        });
        expect(() => runImport([makeEntry('manifest.json', valid)])).toThrow('missing file');
        expect(() => runImport([makeEntry('manifest.json', malformed)])).toThrow('Unsafe ZIP entry path');
        expect(() => runImport([
            makeEntry('index.md', content),
            makeEntry('manifest.json', JSON.stringify({
                entryPoint: 'index.md', fileCount: 1,
                files: [{ path: 'index.md', sha256: 'bad', size: content.length }],
            })),
        ])).toThrow('invalid file entry');
    });

    it('rejects non-ZIP input and symlink extraction destinations', () => {
        archivePath = path.join(tempDirectory, 'bundle.txt');
        fs.renameSync(path.join(tempDirectory, 'bundle.zip'), archivePath);
        expect(() => runImport([])).toThrow('.zip file');
        archivePath = path.join(tempDirectory, 'bundle.zip');
        fs.writeFileSync(archivePath, 'mock zip');

        const content = Buffer.from('index');
        const manifest = makeManifest([{ path: 'index.md', data: content }]);
        const destination = path.join(tempDirectory, 'bundle');
        const outside = path.join(tempDirectory, 'outside');
        fs.mkdirSync(outside);
        fs.symlinkSync(outside, destination);
        expect(() => runImport([
            makeEntry('index.md', content),
            makeEntry('manifest.json', manifest),
        ])).toThrow('already exists');
        expect(fs.readdirSync(outside)).toEqual([]);
    });
});