import { EventEmitter } from 'node:events';
import type { Writable } from 'node:stream';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    computeCommonBaseDir,
    computeZipEntryNames,
    discoverDependencies,
    extractJsonReferences,
    extractMarkdownReferences,
    runExportCommand,
    runExportCommandSimple,
    type ExportCommandOptions,
    type SimpleZipArchive,
} from './export-core.js';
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
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'calm-shared-export-'));
    vi.clearAllMocks();
});

afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
});

function write(relativePath: string, content: string): string {
    const filePath = path.join(tempDir, relativePath);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content);
    return filePath;
}

class MemoryArchive implements SimpleZipArchive {
    readonly entries = new Map<string, Buffer>();
    finalized = false;

    append(data: Buffer | string, options: { name: string }): void {
        this.entries.set(options.name, Buffer.isBuffer(data) ? data : Buffer.from(data));
    }

    async finalize(): Promise<void> {
        this.finalized = true;
    }
}

class WritableArchive extends EventEmitter {
    private output?: Writable;

    pipe(output: Writable): Writable {
        this.output = output;
        return output;
    }

    append(_data: Buffer | string, _options: { name: string }): this {
        return this;
    }

    async finalize(): Promise<void> {
        this.output?.end();
    }
}

function options(entryPath: string, outputPath = path.join(tempDir, 'out', 'bundle.zip')): ExportCommandOptions {
    return { entryPath, outputPath, verbose: false };
}

describe('extractMarkdownReferences', () => {
    it('extracts local front matter paths and Markdown links, and skips remote and anchor links', () => {
        const content = `---
calm-file:
  - architecture.calm.json
artifacts:
  - type: design
    path: docs/design.md
---
[details](./docs/details.md) ![diagram](./diagram.png)
[remote](https://example.test/file.md) [anchor](#section)`;

        expect(extractMarkdownReferences(content)).toEqual([
            'architecture.calm.json',
            'docs/design.md',
            './docs/details.md',
            './diagram.png',
        ]);
    });

    it('supports scalar and comma-separated calm-file references', () => {
        expect(extractMarkdownReferences('---\ncalm-file: a.json, b.md\n---\n'))
            .toEqual(['a.json', 'b.md']);
    });

    it('strips YAML comments before removing quoted filenames', () => {
        expect(extractMarkdownReferences('---\ncalm-file: "payment.json" # main\n---\n'))
            .toEqual(['payment.json']);
    });

    it('handles path fields with long whitespace', () => {
        const whitespace = ' '.repeat(100_000);
        const content = `---\npath:${whitespace}\npath:a.json${whitespace}\n---`;

        expect(extractMarkdownReferences(content)).toEqual(['a.json']);
    });

    it('handles key-value fields with long whitespace after a dash key', () => {
        const whitespace = ' '.repeat(100_000);

        expect(extractMarkdownReferences(`---\n-:${whitespace}\ncalm-file:\n- ${whitespace}\n- a${whitespace}\n---`))
            .toEqual(['a']);
    });

    it('handles long malformed Markdown links', () => {
        const openingBrackets = '['.repeat(50_000);
        const repeatedTargets = '[](('.repeat(10_000);

        expect(extractMarkdownReferences(openingBrackets)).toEqual([]);
        expect(extractMarkdownReferences(`${repeatedTargets})`)).toHaveLength(1);
    });
});

describe('extractJsonReferences', () => {
    it('recursively collects local JSON and Markdown references', () => {
        expect(extractJsonReferences({
            node: { reference: './node.json' },
            nested: [{ doc: './guide.md' }, { external: 'https://example.test/other.json' }],
            ignored: 'plain text',
        })).toEqual(['./node.json', './guide.md']);
    });
});

describe('path helpers', () => {
    it('finds the common directory and creates relative ZIP entry names', () => {
        expect(computeCommonBaseDir(['/a/b/one.json', '/a/b/docs/two.md'])).toBe('/a/b');
        expect(computeZipEntryNames({ files: ['/a/b/one.json', '/a/b/docs/two.md'] }))
            .toEqual(new Map([
                ['/a/b/one.json', 'one.json'],
                ['/a/b/docs/two.md', 'docs/two.md'],
            ]));
        expect(computeCommonBaseDir([])).toBe(path.parse(path.resolve('/')).root);
    });
});

describe('discoverDependencies', () => {
    it('follows Markdown and CALM references, companion documents, and circular links once', () => {
        write('architecture.json', JSON.stringify({ reference: './building-block.json' }));
        write('architecture.md', '# Companion');
        write('building-block.json', JSON.stringify({ documentation: './guide.md' }));
        write('guide.md', '[index](./index.md)');
        const index = write('index.md', '---\ncalm-file: architecture.json\n---\n');

        const result = discoverDependencies(index);
        expect(result.files.map(file => path.relative(tempDir, file)).sort()).toEqual([
            'architecture.json',
            'architecture.md',
            'building-block.json',
            'guide.md',
            'index.md',
        ]);
    });

    it('warns and skips missing, absolute, and escaping references', () => {
        const index = write('index.md', '[missing](./missing.md) [absolute](/etc/passwd) [escape](../../outside.md)');

        const result = discoverDependencies(index, logger);

        expect(result.files).toEqual([index]);
        expect(logger.warn).toHaveBeenCalledTimes(3);
    });

    it('does not include a symlink that resolves outside the project', () => {
        const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'calm-shared-outside-'));
        const secret = path.join(outside, 'secret.md');
        fs.writeFileSync(secret, 'secret');
        fs.symlinkSync(secret, path.join(tempDir, 'secret.md'));
        const index = write('index.md', '[secret](./secret.md)');

        try {
            expect(discoverDependencies(index, logger).files).toEqual([index]);
            expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('path escaping project root'));
        } finally {
            fs.rmSync(outside, { recursive: true, force: true });
        }
    });
});

describe('runExportCommandSimple', () => {
    it('exports referenced directory files with a manifest and leaves the source index unchanged', async () => {
        const index = write('project/index.md', '---\ncalm-file: architecture.json\n---\n[guide](docs/guide.md)');
        write('project/architecture.json', '{"nodes":[]}');
        write('project/docs/guide.md', '# Guide');
        write('project/unrelated.txt', 'not referenced');
        const originalIndex = fs.readFileSync(index);
        const archive = new MemoryArchive();

        const result = await runExportCommandSimple(
            options(path.dirname(index)),
            archive,
            logger
        );

        const manifest = JSON.parse(archive.entries.get('manifest.json')!.toString());
        expect(result.fileCount).toBe(3);
        expect(archive.finalized).toBe(true);
        expect([...archive.entries.keys()].sort()).toEqual([
            'architecture.json',
            'docs/guide.md',
            'index.md',
            'manifest.json',
        ]);
        expect(manifest.entryPoint).toBe('index.md');
        expect(manifest.files.every((file: { sha256: string; size: number }) =>
            /^[a-f0-9]{64}$/.test(file.sha256) && file.size > 0)).toBe(true);
        expect(fs.readFileSync(index)).toEqual(originalIndex);
        expect(logger.info).toHaveBeenCalledWith(expect.stringContaining('Exported 3 file(s)'));
    });

    it('generates an index for a directory, excludes its output ZIP, and skips symlinks', async () => {
        const project = path.join(tempDir, 'project');
        write('project/nested/diagram.svg', '<svg/>');
        write('project/architecture.calm.json', '{}');
        const outside = write('outside.txt', 'secret');
        fs.symlinkSync(outside, path.join(project, 'secret.txt'));
        const outputPath = path.join(project, 'out.zip');
        const archive = new MemoryArchive();

        await runExportCommandSimple(options(project, outputPath), archive, logger);

        const generatedIndex = archive.entries.get('index.md')!.toString();
        expect([...archive.entries.keys()].sort()).toEqual([
            'architecture.calm.json',
            'index.md',
            'manifest.json',
            'nested/diagram.svg',
        ]);
        expect(generatedIndex).toContain('path: "nested/diagram.svg"');
        expect(fs.existsSync(path.join(project, 'index.md'))).toBe(false);
        expect(fs.existsSync(outputPath)).toBe(false);
        expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('Skipping symbolic link'));
    });

    it('rejects invalid input, output-overwrite attempts, and reserved manifests', async () => {
        const archive = new MemoryArchive();
        await expect(runExportCommandSimple(options(path.join(tempDir, 'missing')), archive, logger))
            .rejects.toThrow('Export input not found');

        const index = write('project/index.md', '# Index');
        await expect(runExportCommandSimple(options(index, index), archive, logger))
            .rejects.toThrow('must not overwrite a discovered file');

        write('reserved/manifest.json', '{}');
        await expect(runExportCommandSimple(options(path.join(tempDir, 'reserved')), archive, logger))
            .rejects.toThrow('reserved manifest.json');
    });

    it('rejects a root-level manifest referenced by an index', async () => {
        const project = write('indexed-project/index.md', '---\ncalm-file: manifest.json\n---\n');
        write('indexed-project/manifest.json', '{}');
        const archive = new MemoryArchive();

        await expect(runExportCommandSimple(options(project), archive, logger))
            .rejects.toThrow('reserved manifest.json');
    });

    it('rejects symbolic input directories and non-index files', async () => {
        const project = path.join(tempDir, 'project');
        fs.mkdirSync(project);
        const alias = path.join(tempDir, 'project-link');
        fs.symlinkSync(project, alias, 'dir');
        await expect(runExportCommandSimple(options(alias), new MemoryArchive(), logger))
            .rejects.toThrow('must not be a symbolic link');

        const markdown = write('notes.md', '# Notes');
        await expect(runExportCommandSimple(options(markdown), new MemoryArchive(), logger))
            .rejects.toThrow('directory or index.md file');
    });
});

describe('runExportCommand', () => {
    it('writes through the injected archive factory', async () => {
        write('project/index.md', '# Index');
        const archive = new WritableArchive();

        await runExportCommand(
            options(path.join(tempDir, 'project')),
            () => archive,
            logger
        );

        expect(fs.existsSync(path.join(tempDir, 'out', 'bundle.zip'))).toBe(true);
        expect(logger.info).toHaveBeenCalledWith(expect.stringContaining('Exported 1 file(s)'));
    });

    it('logs and rethrows archive errors', async () => {
        const archive = new MemoryArchive();
        const brokenArchive = {
            append: archive.append.bind(archive),
            finalize: async () => {
                throw new Error('archive failed');
            },
        };
        write('project/index.md', '# Index');

        await expect(runExportCommandSimple(
            options(path.join(tempDir, 'project')),
            brokenArchive,
            logger
        )).rejects.toThrow('archive failed');
        expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('archive failed'));
    });
});
