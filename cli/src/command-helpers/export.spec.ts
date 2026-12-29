import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import path from 'path';
import AdmZip from 'adm-zip';
import {
    discoverDependencies,
    extractMarkdownReferences,
    extractJsonReferences,
    computeCommonBaseDir,
    runExportCommand,
    ExportManifest,
} from './export';
import { runImportCommand } from './import';

let tempDir: string;

beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'calm-export-'));
});

afterEach(() => {
    if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
    vi.restoreAllMocks();
});

function write(relativePath: string, content: string): string {
    const filePath = path.join(tempDir, relativePath);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content);
    return filePath;
}

function buildSampleProject(): { indexPath: string; architecturePath: string } {
    const architecturePath = write('main-architecture.calm.json', JSON.stringify({
        'unique-id': 'export-example',
        nodes: [
            { 'unique-id': 'api-service', details: { 'building-block': './building-blocks/auth-service.json' } },
        ],
    }));
    write('building-blocks/auth-service.json', JSON.stringify({ 'unique-id': 'auth-service' }));
    write('building-blocks/auth-service.md', '---\nid: auth-service\n---\n# Authentication Service\n');
    write('docs/architecture.md', '# Architecture\n\n![diagram](../images/diagram.png)\n');
    write('images/diagram.png', 'not-a-real-png');
    const indexPath = write('index.md', `---
id: export-example
calm-file: ./main-architecture.calm.json
---

# Export Example

See [architecture docs](./docs/architecture.md).
`);
    return { indexPath, architecturePath };
}

describe('extractMarkdownReferences', () => {
    it('extracts front matter calm-file references', () => {
        const refs = extractMarkdownReferences('---\ncalm-file: ./main-architecture.calm.json\n---\nbody');
        expect(refs).toContain('./main-architecture.calm.json');
    });

    it('extracts calm-file lists and explicit artifact paths', () => {
        const content = `---
calm-file:
    - business-context.calm.json
    - business-context.md
artifacts:
    - type: business-requirements
    - path: business-requirements.md
    - type: images
    - path: images/architecture.png
---
body`;

        expect(extractMarkdownReferences(content)).toEqual([
            'business-context.calm.json',
            'business-context.md',
            'business-requirements.md',
            'images/architecture.png',
        ]);
    });

    it('extracts markdown link and image targets, ignoring remote/anchor links', () => {
        const content = '[docs](./docs/architecture.md) ![img](../images/diagram.png) [external](https://example.com/x.md) [protocol](//cdn.example.com/x.png) [anchor](#section)';
        const refs = extractMarkdownReferences(content);
        expect(refs).toEqual(['./docs/architecture.md', '../images/diagram.png']);
    });
});

describe('extractJsonReferences', () => {
    it('recursively finds local .json/.md string references and ignores others', () => {
        const refs = extractJsonReferences({
            details: { 'building-block': './building-blocks/auth-service.json' },
            nested: [{ doc: './readme.md' }, { url: 'https://calm.finos.org/release/1.2/meta/calm.json' }],
            unrelated: 'just a string',
        });
        expect(refs).toEqual(['./building-blocks/auth-service.json', './readme.md']);
    });
});

describe('computeCommonBaseDir', () => {
    it('finds the deepest common ancestor directory', () => {
        const base = computeCommonBaseDir([
            '/a/b/c/one.json',
            '/a/b/d/two.md',
        ]);
        expect(base).toBe('/a/b');
    });
});

describe('discoverDependencies', () => {
    it('recursively discovers all files reachable from index.md', () => {
        const { indexPath } = buildSampleProject();
        const discovered = discoverDependencies(indexPath);
        const names = discovered.files.map((p) => path.relative(tempDir, p)).sort();

        expect(names).toEqual([
            'building-blocks/auth-service.json',
            'building-blocks/auth-service.md',
            'docs/architecture.md',
            'images/diagram.png',
            'index.md',
            'main-architecture.calm.json',
        ]);
        expect(discovered.files).toHaveLength(6);
    });

    it('does not loop forever on circular references', () => {
        const a = write('a.md', '[b](./b.md)');
        write('b.md', '[a](./a.md)');
        const discovered = discoverDependencies(a);
        expect(discovered.files.length).toBe(2);
    });

    it('warns when a declared artifact is missing', () => {
        const indexPath = write('index.md', `---
artifacts:
  - type: samples
    path: samples/missing-file.calm.json
---
`);
        const warn = vi.fn();
        const logger = { debug: vi.fn(), info: vi.fn(), warn, error: vi.fn(), log: vi.fn() };

        const discovered = discoverDependencies(indexPath, logger);

        expect(discovered.files).toEqual([indexPath]);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('samples/missing-file.calm.json'));
    });

    it('rejects absolute references to prevent arbitrary file disclosure', () => {
        const indexPath = write('index.md', '[secret](/etc/passwd)');
        const warn = vi.fn();
        const logger = { debug: vi.fn(), info: vi.fn(), warn, error: vi.fn(), log: vi.fn() };

        const discovered = discoverDependencies(indexPath, logger);

        expect(discovered.files).toEqual([indexPath]);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('Skipping absolute reference'));
    });

    it('rejects paths escaping project root (path traversal)', () => {
        const indexPath = write('index.md', '[secret](../../etc/passwd)');
        const warn = vi.fn();
        const logger = { debug: vi.fn(), info: vi.fn(), warn, error: vi.fn(), log: vi.fn() };

        const discovered = discoverDependencies(indexPath, logger);

        expect(discovered.files).toEqual([indexPath]);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('Skipping path escaping project root'));
    });

    it('skips symlinks pointing outside project root', () => {
        // Create a directory outside the tempDir (project root) to hold the secret file
        // Use mkdtempSync for secure temporary directory creation
        const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'calm-export-outside-'));
        const secretFile = path.join(outsideDir, 'secret.txt');
        fs.writeFileSync(secretFile, 'secret');
        const symlinkPath = path.join(tempDir, 'secret-link.md');
        fs.symlinkSync(secretFile, symlinkPath);

        // Reference the symlink from index.md so it gets discovered
        const indexPath = write('index.md', '[secret](./secret-link.md)');

        const warn = vi.fn();
        const logger = { debug: vi.fn(), info: vi.fn(), warn, error: vi.fn(), log: vi.fn() };

        const discovered = discoverDependencies(indexPath, logger);

        // Only index.md should be included, not the symlink
        expect(discovered.files).toEqual([indexPath]);
        // Symlink is caught by path escaping check since it resolves outside project root
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('Skipping'));

        fs.unlinkSync(symlinkPath);
        fs.unlinkSync(secretFile);
        fs.rmdirSync(outsideDir);
    });

});

describe('runExportCommand', () => {
    it('exports an explicit index.md and referenced files but not unrelated files', async () => {
        const { indexPath } = buildSampleProject();
        write('unlinked/note.txt', 'not referenced');
        const outputPath = path.join(tempDir, 'indexed.zip');
        const original = fs.readFileSync(indexPath, 'utf8');

        await runExportCommand({ entryPath: indexPath, outputPath, verbose: false });

        const zip = new AdmZip(outputPath);
        expect(zip.getEntries().map(entry => entry.entryName).sort()).toEqual([
            'building-blocks/auth-service.json',
            'building-blocks/auth-service.md',
            'docs/architecture.md',
            'images/diagram.png',
            'index.md',
            'main-architecture.calm.json',
            'manifest.json',
        ]);
        expect(zip.readAsText('index.md')).toBe(original);
        const manifest: ExportManifest = JSON.parse(zip.readAsText('manifest.json'));
        expect(manifest.entryPoint).toBe('index.md');
        expect(manifest.fileCount).toBe(6);

        const imported = runImportCommand({
            inputPath: outputPath,
            outputDir: path.join(tempDir, 'imports'),
            verbose: false,
        });
        expect(fs.readFileSync(path.join(imported.destinationPath, 'index.md'), 'utf8')).toBe(original);
        expect(fs.existsSync(path.join(imported.destinationPath, 'unlinked/note.txt'))).toBe(false);
    });

    it('rejects a non-index file as explicit input', async () => {
        const input = write('other.md', '# Other');
        const outputPath = path.join(tempDir, 'other.zip');
        const exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => {
            throw new Error('process.exit called');
        });

        await expect(runExportCommand({ entryPath: input, outputPath, verbose: false }))
            .rejects.toThrow('process.exit called');
        expect(exitSpy).toHaveBeenCalledWith(1);
        expect(fs.existsSync(outputPath)).toBe(false);
    });

    it('follows references of an existing directory index and skips unreferenced files', async () => {
        const { indexPath } = buildSampleProject();
        const original = fs.readFileSync(indexPath, 'utf8');
        write('unlinked/note.txt', 'not referenced');
        const archivePath = path.join(os.tmpdir(), `calm-${path.basename(tempDir)}.zip`);
        await runExportCommand({ entryPath: tempDir, outputPath: archivePath, verbose: false });
        try {
            const zip = new AdmZip(archivePath);
            expect(zip.getEntry('unlinked/note.txt')).toBeNull();
            expect(zip.getEntry('index.md')).not.toBeNull();
            expect(JSON.parse(zip.readAsText('manifest.json')).entryPoint).toBe('index.md');
            expect(fs.readFileSync(indexPath, 'utf8')).toBe(original);
        } finally {
            fs.rmSync(archivePath, { force: true });
        }
    });

    it('adds a generated OKF index to the zip only and bundles nested files', async () => {
        write('project/nested/diagram.svg', '<svg/>');
        write('project/architecture.calm.json', '{}');
        const project = path.join(tempDir, 'project');
        const outputPath = path.join(tempDir, 'export.zip');
        await runExportCommand({ entryPath: project, outputPath, verbose: false });

        const zip = new AdmZip(outputPath);
        expect(zip.getEntries().map(entry => entry.entryName).sort()).toEqual([
            'architecture.calm.json', 'index.md', 'manifest.json', 'nested/diagram.svg',
        ]);
        expect(zip.readAsText('index.md')).toContain('path: "nested/diagram.svg"');
        expect(zip.readAsText('index.md')).toContain('path: "nested/diagram.svg"');
        expect(fs.existsSync(path.join(project, 'index.md'))).toBe(false);

        const imported = runImportCommand({
            inputPath: outputPath,
            outputDir: path.join(tempDir, 'imports'),
            verbose: false,
        });
        expect(fs.readFileSync(path.join(imported.destinationPath, 'nested/diagram.svg'), 'utf8')).toBe('<svg/>');
        expect(fs.readFileSync(path.join(imported.destinationPath, 'index.md'), 'utf8')).toBe(zip.readAsText('index.md'));
    });

    it('excludes an output ZIP inside the input directory, including on repeat export', async () => {
        const project = path.join(tempDir, 'project');
        fs.mkdirSync(project);
        write('project/architecture.calm.json', '{}');
        const outputPath = path.join(project, 'out.zip');
        await runExportCommand({ entryPath: project, outputPath, verbose: false });
        await runExportCommand({ entryPath: project, outputPath, verbose: false });
        expect(new AdmZip(outputPath).getEntries().map(entry => entry.entryName).sort()).toEqual([
            'architecture.calm.json', 'index.md', 'manifest.json',
        ]);
        expect(new AdmZip(outputPath).readAsText('index.md')).not.toContain('out.zip');
        expect(fs.existsSync(path.join(project, 'index.md'))).toBe(false);
    });

    it('rejects a reserved manifest without changing the input', async () => {
        const project = path.join(tempDir, 'project');
        write('project/manifest.json', '{}');
        vi.spyOn(process, 'exit').mockImplementation(() => { throw new Error('process.exit called'); });
        await expect(runExportCommand({ entryPath: project, outputPath: path.join(tempDir, 'out.zip'), verbose: false }))
            .rejects.toThrow('process.exit called');
        expect(fs.existsSync(path.join(project, 'index.md'))).toBe(false);
    });

    it('skips symlinks instead of bundling files outside the input directory', async () => {
        const project = path.join(tempDir, 'project');
        fs.mkdirSync(project);
        write('secret.txt', 'private');
        fs.symlinkSync(path.join(tempDir, 'secret.txt'), path.join(project, 'secret.txt'));
        const outputPath = path.join(tempDir, 'out.zip');
        await runExportCommand({ entryPath: project, outputPath, verbose: false });
        expect(new AdmZip(outputPath).getEntries().map(entry => entry.entryName).sort()).toEqual([
            'index.md', 'manifest.json',
        ]);
    });

    it('bundles all discovered files into a zip with a sha256 manifest and no absolute paths', async () => {
        const { indexPath } = buildSampleProject();
        const outputPath = path.join(os.tmpdir(), `calm-${path.basename(tempDir)}.zip`);

        await runExportCommand({ entryPath: path.dirname(indexPath), outputPath, verbose: false });

        expect(fs.existsSync(outputPath)).toBe(true);
        const zip = new AdmZip(outputPath);
        const entryNames = zip.getEntries().map((e) => e.entryName).sort();

        expect(entryNames).toEqual([
            'building-blocks/auth-service.json',
            'building-blocks/auth-service.md',
            'docs/architecture.md',
            'images/diagram.png',
            'index.md',
            'main-architecture.calm.json',
            'manifest.json',
        ]);

        // No absolute path from this machine should be recorded in the archive.
        for (const name of entryNames) {
            expect(path.isAbsolute(name)).toBe(false);
            expect(name.includes(tempDir)).toBe(false);
        }

        const manifest: ExportManifest = JSON.parse(zip.readAsText('manifest.json'));
        expect(manifest.fileCount).toBe(6);
        expect(manifest.entryPoint).toBe('index.md');
        for (const file of manifest.files) {
            expect(file.sha256).toMatch(/^[a-f0-9]{64}$/);
            expect(file.size).toBeGreaterThan(0);
        }
        fs.rmSync(outputPath);
    });

    it('exits with an error when the entry file does not exist', async () => {
        const exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => {
            throw new Error('process.exit called');
        });

        await expect(runExportCommand({
            entryPath: path.join(tempDir, 'missing.md'),
            outputPath: path.join(tempDir, 'export.zip'),
            verbose: false,
        })).rejects.toThrow('process.exit called');

        expect(exitSpy).toHaveBeenCalledWith(1);
    });

    it('rejects output path that would overwrite a discovered file', async () => {
        const exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => {
            throw new Error('process.exit called');
        });
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        buildSampleProject();
        // Try to output to a path that is also a discovered file
        const outputPath = path.join(tempDir, 'index.md');

        await expect(runExportCommand({
            entryPath: tempDir,
            outputPath,
            verbose: false,
        })).rejects.toThrow('process.exit called');

        expect(exitSpy).toHaveBeenCalledWith(1);

        exitSpy.mockRestore();
        errorSpy.mockRestore();
    });
});
