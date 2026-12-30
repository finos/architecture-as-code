import fs from 'fs';
import path from 'path';
import { TemplateProcessor } from './template-processor';
import { CalmTemplateTransformer, IndexFile } from './types';
import { Mock } from 'vitest';
import { WidgetEngine, WidgetRegistry } from '@finos/calm-widgets';

import { HttpReferenceResolver } from '../resolver/calm-reference-resolver';

vi.mock('fs');
vi.mock('@finos/calm-widgets');

const fakeConfig: IndexFile = {
    name: 'Test Bundle',
    transformer: 'mock-transformer',
    templates: [
        { template: 'main.hbs', from: 'data', output: 'output.txt', 'output-type': 'single' },
        { template: 'main.hbs', from: 'users', output: '{{id}}.txt', 'output-type': 'repeated' }
    ]
};

const fakeTemplateFiles = {
    'main.hbs': 'User: {{name}}'
};

const mockTemplateLoader = {
    getConfig: vi.fn().mockReturnValue(fakeConfig),
    getTemplateFiles: vi.fn().mockReturnValue(fakeTemplateFiles),
};

vi.mock('./template-bundle-file-loader', () => ({
    TemplateBundleFileLoader: vi.fn().mockImplementation(function () { return mockTemplateLoader; }),
    SelfProvidedTemplateLoader: vi.fn().mockImplementation(function () { return mockTemplateLoader; }),
    SelfProvidedDirectoryTemplateLoader: vi.fn().mockImplementation(function () { return mockTemplateLoader; })
}));

const mockTemplateEngine = {
    generate: vi.fn()
};

vi.mock('./template-engine', () => ({
    TemplateEngine: vi.fn().mockImplementation(function () { return mockTemplateEngine; })
}));

const mockDereferencer = {
    dereferenceCalmDoc: vi.fn().mockResolvedValue('{"some": "dereferencedData"}')
};

vi.mock('./template-calm-file-dereferencer', () => ({
    TemplateCalmFileDereferencer: vi.fn().mockImplementation(function () { return mockDereferencer; }),
    FileReferenceResolver: vi.fn()
}));

const mappedResolverSpy = vi.fn();
vi.mock('../resolver/calm-reference-resolver', async () => {
    return {
        MappedReferenceResolver: vi.fn().mockImplementation(function (map, _resolver) {
            mappedResolverSpy(map);
            return {}; // stub implementation
        }),
        FileReferenceResolver: vi.fn(),
        HttpReferenceResolver: vi.fn()
    };
});

vi.mock('../resolver/chain-reference-resolver', async () => {
    return {
        ChainReferenceResolver: vi.fn()
    };
});

const dereferenceVisitMock = vi.fn();
vi.mock('../model-visitor/dereference-visitor', async () => {
    return {
        DereferencingVisitor: vi.fn().mockImplementation(function () { return {
            visit: dereferenceVisitMock
        }; })
    };
});

describe('TemplateProcessor', () => {
    let mockTransformer: ReturnType<typeof vi.mocked<CalmTemplateTransformer>>;
    let loggerInfoSpy: ReturnType<typeof vi.spyOn>;
    let loggerWarnSpy: ReturnType<typeof vi.spyOn>;
    let loggerErrorSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        // Reset all mocks before each test to ensure call counts are correct.
        vi.clearAllMocks();

        mockTransformer = {
            registerTemplateHelpers: vi.fn().mockReturnValue({}),
            getTransformedModel: vi.fn().mockReturnValue({ transformed: true }),
        } as unknown as ReturnType<typeof vi.mocked<CalmTemplateTransformer>>;

        loggerInfoSpy = vi.spyOn(TemplateProcessor['logger'], 'info').mockImplementation(vi.fn());
        loggerWarnSpy = vi.spyOn(TemplateProcessor['logger'], 'warn').mockImplementation(vi.fn());
        loggerErrorSpy = vi.spyOn(TemplateProcessor['logger'], 'error').mockImplementation(vi.fn());

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        vi.spyOn(TemplateProcessor.prototype as any, 'loadTransformer').mockReturnValue(mockTransformer);

        (fs.existsSync as Mock).mockImplementation(function (filePath: string) {
            return !filePath.includes('missing');
        });
        (fs.readdirSync as Mock).mockReturnValue([]);
        (fs.statSync as Mock).mockReturnValue({ isDirectory: () => false });
        (fs.realpathSync as Mock).mockImplementation((targetPath: string) => path.resolve(targetPath));
        (fs.readFileSync as Mock).mockImplementation(function (filePath: string) {
            if (filePath.includes('simple-nodes.json')) return '{"some": "data"}';
            if (filePath.includes('./input')) return '{"test": "data"}';
            // Return valid JSON for any other file reads
            return '{"mock": "data"}';
        });
        (fs.rmSync as Mock).mockImplementation(function () { });
        (fs.mkdirSync as Mock).mockImplementation(function () { });
        mockDereferencer.dereferenceCalmDoc.mockReset().mockResolvedValue('{"some": "dereferencedData"}');
        dereferenceVisitMock.mockReset().mockResolvedValue(undefined);
    });

    it('should successfully process a template', async () => {
        const processor = new TemplateProcessor('simple-nodes.json', 'bundle', 'output', new Map<string, string>());
        await processor.processTemplate();
        expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining('✅ Output directory exists'));
        expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining('✅ Template Generation Completed!'));
        expect(mockTemplateEngine.generate).toHaveBeenCalled();
        expect(mockTransformer.getTransformedModel).toHaveBeenCalledWith(
            expect.objectContaining({
                originalJson: expect.objectContaining({
                    some: 'data'
                })
            })
        );

    });

    it('should throw an error if the input file is missing', async () => {
        (fs.existsSync as Mock).mockImplementation(function (filePath: string) {
            return !filePath.includes('simple-nodes.json');
        });
        const processor = new TemplateProcessor('simple-nodes.json', 'bundle', 'output', new Map<string, string>());
        await expect(processor.processTemplate()).rejects.toThrow('CALM model file not found: ' + path.resolve('simple-nodes.json'));
        expect(loggerErrorSpy).toHaveBeenCalledWith(expect.stringContaining('❌ CALM model file not found'));
    });

    it('should throw an error if loadTransformer fails', async () => {
        const configWithBadTransformer = {
            name: 'Test Bundle',
            templates: [],
            transformer: 'NonExistentTransformer'
        };
        mockTemplateLoader.getConfig.mockReturnValue(configWithBadTransformer);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        vi.spyOn(TemplateProcessor.prototype as any, 'loadTransformer').mockImplementation(function () {
            throw new Error('TransformerClass is undefined.');
        });
        const processor = new TemplateProcessor('simple-nodes.json', 'bundle', 'output', new Map<string, string>());
        await expect(processor.processTemplate()).rejects.toThrow('❌ Error generating template: TransformerClass is undefined.');
        expect(loggerErrorSpy).toHaveBeenCalledWith(expect.stringContaining('❌ Error generating template: TransformerClass is undefined.'));
    });

    it('should throw an error if dereferencing the CALM doc fails (via DereferencingVisitor)', async () => {
        dereferenceVisitMock.mockRejectedValueOnce(new Error('Dereference failed'));
        const processor = new TemplateProcessor('simple-nodes.json', 'bundle', 'output', new Map<string, string>());
        await expect(processor.processTemplate()).rejects.toThrow('Dereference failed');
        expect(loggerErrorSpy).toHaveBeenCalledWith(expect.stringContaining('Dereference failed'));
    });

    it('should pass the urlToLocalPathMapping to MappedReferenceResolver and use it in DereferencingVisitor', async () => {
        const mapping = new Map<string, string>([['http://example.com/file', '/local/path/file']]);
        const processor = new TemplateProcessor('simple-nodes.json', 'bundle', 'output', mapping);
        await processor.processTemplate();
        expect(mappedResolverSpy).toHaveBeenCalledWith(mapping);
    });

    it('fetches remote references with the document loader it is given', async () => {
        const documentLoader = { initialise: vi.fn(), loadMissingDocument: vi.fn(), resolvePath: vi.fn() };
        const processor = new TemplateProcessor('simple-nodes.json', 'bundle', 'output', new Map(), 'bundle', false, false, false, undefined, documentLoader);
        await processor.processTemplate();
        expect(HttpReferenceResolver).toHaveBeenCalledWith(documentLoader);
    });

    it('should process using SelfProvidedTemplateLoader when mode is "template"', async () => {
        const { SelfProvidedTemplateLoader } = await vi.importMock('./template-bundle-file-loader');
        const processor = new TemplateProcessor('simple-nodes.json', 'some-template.md', 'output', new Map(), 'template');
        await processor.processTemplate();
        expect(SelfProvidedTemplateLoader).toHaveBeenCalledWith('some-template.md', 'output');
        expect(mockTemplateEngine.generate).toHaveBeenCalled();
    });

    it('should process using SelfProvidedDirectoryTemplateLoader when mode is "template-directory"', async () => {
        const { SelfProvidedDirectoryTemplateLoader } = await vi.importMock('./template-bundle-file-loader');
        const processor = new TemplateProcessor('simple-nodes.json', 'templates/', 'output', new Map(), 'template-directory');
        await processor.processTemplate();
        expect(SelfProvidedDirectoryTemplateLoader).toHaveBeenCalledWith('templates/');
        expect(mockTemplateEngine.generate).toHaveBeenCalled();
    });

    it('should fallback to TemplateBundleFileLoader in "bundle" mode', async () => {
        const { TemplateBundleFileLoader } = await vi.importMock('./template-bundle-file-loader');
        const processor = new TemplateProcessor('simple-nodes.json', 'bundle-dir', 'output', new Map(), 'bundle');
        await processor.processTemplate();
        expect(TemplateBundleFileLoader).toHaveBeenCalledWith('bundle-dir');
    });

    it('should create output directory if it does not exist', async () => {
        (fs.existsSync as Mock).mockImplementation(function (filePath: string) {
            return !filePath.includes('output');
        });
        const processor = new TemplateProcessor('simple-nodes.json', 'bundle', 'output', new Map());
        await processor.processTemplate();
        expect(fs.mkdirSync).toHaveBeenCalledWith(expect.stringMatching('output$'), { recursive: true });
        expect(fs.rmSync).not.toHaveBeenCalled();
    });

    it('should not create output directory if it exists', async () => {
        (fs.existsSync as Mock).mockImplementation(function (_: string) {
            return true;
        });
        (fs.readdirSync as Mock).mockReturnValue([]);
        const processor = new TemplateProcessor('simple-nodes.json', 'bundle', 'output', new Map());
        await processor.processTemplate();
        expect(fs.mkdirSync).not.toHaveBeenCalled();
        expect(fs.rmSync).not.toHaveBeenCalled();
        expect(fs.readdirSync).toHaveBeenCalledWith(expect.stringMatching('output$'));
    });

    it('should have warned about non-empty output directory if it exists and is non-empty', async () => {
        (fs.existsSync as Mock).mockImplementation(function (_: string) {
            return true;
        });
        (fs.readdirSync as Mock).mockReturnValue(['existing-file.txt']);
        const processor = new TemplateProcessor('simple-nodes.json', 'bundle', 'output', new Map());
        await processor.processTemplate();
        expect(fs.mkdirSync).not.toHaveBeenCalled();
        expect(fs.rmSync).not.toHaveBeenCalled();
        expect(fs.readdirSync).toHaveBeenCalledWith(expect.stringMatching('output$'));
        expect(loggerWarnSpy).toHaveBeenCalledWith(expect.stringContaining('⚠️ Output directory is not empty.'));
    });

    it('should have cleared output directory if told to', async () => {
        (fs.existsSync as Mock).mockImplementation(function (_: string) {
            return true;
        });
        const processor = new TemplateProcessor('simple-nodes.json', 'bundle', 'output', new Map(), 'bundle', false, true);
        await processor.processTemplate();
        expect(fs.rmSync).toHaveBeenCalledWith(expect.stringMatching('output$'), { recursive: true, force: true });
        expect(fs.mkdirSync).toHaveBeenCalledWith(expect.stringMatching('output$'), { recursive: true });
        expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining('🗑️ Clearing output directory'));
    });

    describe('output path resolution and --clear-output-directory safety guards', () => {
        it('should treat dotted directory names as directories in bundle mode when clearing', async () => {
            const processor = new TemplateProcessor(
                'simple-nodes.json',
                'bundle',
                './docs-v1.2',
                new Map(),
                'bundle',
                false,
                true
            );
            await processor.processTemplate();

            const expectedOutputDir = path.resolve('./docs-v1.2');
            expect(fs.rmSync).toHaveBeenCalledWith(expectedOutputDir, { recursive: true, force: true });
            expect(fs.mkdirSync).toHaveBeenCalledWith(expectedOutputDir, { recursive: true });
            expect(mockTemplateEngine.generate).toHaveBeenCalledWith(
                expect.anything(),
                expectedOutputDir,
                false,
                expect.anything()
            );
        });

        it('should treat dotted directory names as directories in template-directory mode when clearing', async () => {
            const processor = new TemplateProcessor(
                'simple-nodes.json',
                'templates/',
                './docs-v1.2',
                new Map(),
                'template-directory',
                false,
                true
            );
            await processor.processTemplate();

            const expectedOutputDir = path.resolve('./docs-v1.2');
            expect(fs.rmSync).toHaveBeenCalledWith(expectedOutputDir, { recursive: true, force: true });
            expect(fs.mkdirSync).toHaveBeenCalledWith(expectedOutputDir, { recursive: true });
            expect(mockTemplateEngine.generate).toHaveBeenCalledWith(
                expect.anything(),
                expectedOutputDir,
                false,
                expect.anything()
            );
        });

        it('should treat dotted directory names as directories in bundle mode without clearing', async () => {
            const processor = new TemplateProcessor(
                'simple-nodes.json',
                'bundle',
                './docs-v1.2',
                new Map(),
                'bundle',
                false,
                false
            );
            await processor.processTemplate();

            const expectedOutputDir = path.resolve('./docs-v1.2');
            expect(fs.rmSync).not.toHaveBeenCalled();
            expect(mockTemplateEngine.generate).toHaveBeenCalledWith(
                expect.anything(),
                expectedOutputDir,
                false,
                expect.anything()
            );
        });

        it('should reject --clear-output-directory when --output is a file path in template mode', async () => {
            const processor = new TemplateProcessor(
                'simple-nodes.json',
                'some-template.md',
                './README.md',
                new Map(),
                'template',
                false,
                true
            );

            await expect(processor.processTemplate()).rejects.toThrow(
                'Cannot use --clear-output-directory when --output points to a file'
            );
            expect(fs.rmSync).not.toHaveBeenCalled();
            expect(fs.mkdirSync).not.toHaveBeenCalled();
        });

        it('should preserve single-file output in template mode when --clear-output-directory is false', async () => {
            const processor = new TemplateProcessor(
                'simple-nodes.json',
                'some-template.md',
                './out-dir/README.md',
                new Map(),
                'template',
                false,
                false
            );
            await processor.processTemplate();

            const expectedParentDir = path.dirname(path.resolve('./out-dir/README.md'));
            expect(fs.rmSync).not.toHaveBeenCalled();
            expect(mockTemplateEngine.generate).toHaveBeenCalledWith(
                expect.anything(),
                expectedParentDir,
                false,
                expect.anything()
            );
        });

        it('should allow clearing an existing dotted directory in template mode without deleting its parent', async () => {
            (fs.statSync as Mock).mockImplementation((file) => ({ isDirectory: () => file === path.resolve('./docs-v1.2') }));

            const processor = new TemplateProcessor(
                'simple-nodes.json',
                'some-template.md',
                './docs-v1.2',
                new Map(),
                'template',
                false,
                true
            );
            await processor.processTemplate();

            const expectedOutputDir = path.resolve('./docs-v1.2');
            expect(fs.rmSync).toHaveBeenCalledWith(expectedOutputDir, { recursive: true, force: true });
            expect(fs.mkdirSync).toHaveBeenCalledWith(expectedOutputDir, { recursive: true });
        });

        it('should allow clearing a dotted directory with trailing slash in template mode', async () => {
            const processor = new TemplateProcessor(
                'simple-nodes.json',
                'some-template.md',
                './docs-v1.2/',
                new Map(),
                'template',
                false,
                true
            );
            await processor.processTemplate();

            const expectedOutputDir = path.resolve('./docs-v1.2/');
            expect(fs.rmSync).toHaveBeenCalledWith(expectedOutputDir, { recursive: true, force: true });
            expect(fs.mkdirSync).toHaveBeenCalledWith(expectedOutputDir, { recursive: true });
        });

        it('should refuse to clear the filesystem root directory', async () => {
            const rootDir = path.parse(process.cwd()).root;
            const processor = new TemplateProcessor(
                'simple-nodes.json',
                'bundle',
                rootDir,
                new Map(),
                'bundle',
                false,
                true
            );

            await expect(processor.processTemplate()).rejects.toThrow(
                'Refusing to clear filesystem root directory'
            );
            expect(fs.rmSync).not.toHaveBeenCalled();
        });

        it('should refuse to clear the current working directory', async () => {
            const processor = new TemplateProcessor(
                'simple-nodes.json',
                'bundle',
                '.',
                new Map(),
                'bundle',
                false,
                true
            );

            await expect(processor.processTemplate()).rejects.toThrow(
                'current working directory'
            );
            expect(fs.rmSync).not.toHaveBeenCalled();
        });

        it('should refuse to clear an ancestor of the current working directory', async () => {
            const processor = new TemplateProcessor(
                'simple-nodes.json',
                'bundle',
                '..',
                new Map(),
                'bundle',
                false,
                true
            );

            await expect(processor.processTemplate()).rejects.toThrow(
                'current working directory'
            );
            expect(fs.rmSync).not.toHaveBeenCalled();
        });

        it('should refuse to clear a directory that contains the input file', async () => {
            const processor = new TemplateProcessor(
                path.resolve('output-parent', 'sub', 'simple-nodes.json'),
                'bundle',
                path.resolve('output-parent'),
                new Map(),
                'bundle',
                false,
                true
            );

            await expect(processor.processTemplate()).rejects.toThrow(
                'contains the input file'
            );
            expect(fs.rmSync).not.toHaveBeenCalled();
        });

        it('should refuse to clear a directory that is or contains the template bundle', async () => {
            const processor = new TemplateProcessor(
                'simple-nodes.json',
                path.resolve('output-parent', 'my-bundle'),
                path.resolve('output-parent'),
                new Map(),
                'bundle',
                false,
                true
            );

            await expect(processor.processTemplate()).rejects.toThrow(
                'template path'
            );
            expect(fs.rmSync).not.toHaveBeenCalled();
        });

        it('should allow clearing a sibling directory sharing a name prefix with input and bundle directories', async () => {
            const processor = new TemplateProcessor(
                path.resolve('docs-input', 'simple-nodes.json'),
                path.resolve('docs-bundle'),
                path.resolve('docs'),
                new Map(),
                'bundle',
                false,
                true
            );
            await processor.processTemplate();

            expect(fs.rmSync).toHaveBeenCalledWith(path.resolve('docs'), { recursive: true, force: true });
            expect(fs.mkdirSync).toHaveBeenCalledWith(path.resolve('docs'), { recursive: true });
        });
    });

    describe('widget engine support', () => {
        it('should initialize widget engine when supportWidgetEngine is true', async () => {
            const mockWidgetEngine = {
                registerDefaultWidgets: vi.fn()
            } as unknown as WidgetEngine;

            const mockWidgetRegistry = {
                register: vi.fn(),
                getWidget: vi.fn(),
                getAllWidgets: vi.fn()
            } as unknown as WidgetRegistry;

            const { WidgetEngine, WidgetRegistry } = await import('@finos/calm-widgets');
            vi.mocked(WidgetEngine).mockImplementation(function () { return mockWidgetEngine; });
            vi.mocked(WidgetRegistry).mockImplementation(function () { return mockWidgetRegistry; });

            const processor = new TemplateProcessor(
                './input',
                './template',
                './output',
                new Map(),
                'bundle',
                true
            );

            await processor.processTemplate();

            expect(WidgetEngine).toHaveBeenCalledWith(expect.anything(), expect.anything());
            expect(WidgetRegistry).toHaveBeenCalledWith(expect.anything());
            expect(mockWidgetEngine.registerDefaultWidgets).toHaveBeenCalled();
        });

        it('should not initialize widget engine when supportWidgetEngine is false', async () => {
            const { WidgetEngine, WidgetRegistry } = await import('@finos/calm-widgets');

            // Clear any previous calls
            vi.clearAllMocks();

            const processor = new TemplateProcessor(
                './input',
                './template',
                './output',
                new Map(),
                'bundle',
                false
            );

            await processor.processTemplate();

            expect(WidgetEngine).not.toHaveBeenCalled();
            expect(WidgetRegistry).not.toHaveBeenCalled();
        });

        it('should default supportWidgetEngine to false when not provided', async () => {
            const { WidgetEngine, WidgetRegistry } = await import('@finos/calm-widgets');

            // Clear any previous calls
            vi.clearAllMocks();

            const processor = new TemplateProcessor(
                './input',
                './template',
                './output',
                new Map(),
                'bundle'
            );

            await processor.processTemplate();

            expect(WidgetEngine).not.toHaveBeenCalled();
            expect(WidgetRegistry).not.toHaveBeenCalled();
        });
    });
});
