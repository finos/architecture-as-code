import {
    Docifier,
    DocifyMode,
    TemplateProcessingMode,
    TemplateProcessor,
    DocumentLoader
} from '@finos/calm-shared';
import { Command } from 'commander';
import { mkdtemp, rm, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';
import { MockInstance } from 'vitest';

let calmShared: typeof import('@finos/calm-shared');
let validateModule: typeof import('./command-helpers/validate');
let templateModule: typeof import('./command-helpers/template');
let optionsModule: typeof import('./command-helpers/generate-options');
let diffModule: typeof import('./command-helpers/diff');
let exportModule: typeof import('./command-helpers/export');
let importModule: typeof import('./command-helpers/import');
let hubCommandsModule: typeof import('./command-helpers/hub-commands');
let documentLoaderModule: typeof import('../../shared/src/document-loader/node-document-loader');
let setupCLI: typeof import('./cli').setupCLI;
let cliConfigModule: typeof import('./cli-config');

describe('CLI Commands', () => {
    let program: Command;
    let mockDocLoader: DocumentLoader;

    beforeEach(async () => {
        vi.resetModules();
        vi.clearAllMocks();

        calmShared = await import('@finos/calm-shared');
        validateModule = await import('./command-helpers/validate');
        templateModule = await import('./command-helpers/template');
        optionsModule = await import('./command-helpers/generate-options');
        diffModule = await import('./command-helpers/diff');
        exportModule = await import('./command-helpers/export');
        importModule = await import('./command-helpers/import');
        documentLoaderModule = await import('../../shared/src/document-loader/node-document-loader');
        cliConfigModule = await import('./cli-config');
        vi.spyOn(cliConfigModule, 'loadCliConfig').mockResolvedValue({});

        vi.spyOn(calmShared, 'runGenerate').mockResolvedValue(undefined);
        vi.spyOn(calmShared.TemplateProcessor.prototype, 'processTemplate').mockResolvedValue(undefined);
        vi.spyOn(calmShared.Docifier.prototype, 'docify').mockResolvedValue(undefined);

        vi.spyOn(validateModule, 'runValidate').mockResolvedValue(undefined);
        vi.spyOn(validateModule, 'checkValidateOptions').mockResolvedValue(undefined);

        vi.spyOn(diffModule, 'runDiffCommand').mockResolvedValue(false);

        vi.spyOn(exportModule, 'runExportCommand').mockResolvedValue(undefined);
        vi.spyOn(importModule, 'runImportCommand').mockReturnValue({
            archivePath: 'archive.zip',
            destinationPath: 'archive',
            fileCount: 1,
        });

        vi.spyOn(templateModule, 'getUrlToLocalFileMap').mockReturnValue(new Map());

        vi.spyOn(optionsModule, 'promptUserForOptions').mockResolvedValue([]);

        mockDocLoader = {
            initialise: vi.fn().mockResolvedValue(undefined),
            loadMissingDocument: vi.fn().mockResolvedValue({}),
            resolvePath: vi.fn().mockReturnValue(undefined)
        };
        vi.spyOn(calmShared, 'buildDocumentLoader').mockReturnValue(mockDocLoader);

        // Mock buildDocumentLoader to return a mock DocumentLoader.
        // The generate command now uses buildDocumentLoader() which creates a
        // MultiStrategyDocumentLoader internally. We mock it to return a simple
        // loader whose loadMissingDocument resolves with an empty object.
        vi.spyOn(documentLoaderModule, 'buildDocumentLoader').mockReturnValue({
            initialise: vi.fn().mockResolvedValue(undefined),
            loadMissingDocument: vi.fn().mockResolvedValue({}),
            resolvePath: vi.fn().mockReturnValue(undefined),
        });

        const cliModule = await import('./cli');
        setupCLI = cliModule.setupCLI;

        program = new Command();
        setupCLI(program);
    });

    describe('Generate Command', () => {
        it('should call runGenerate with correct arguments', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'generate',
                '-p', 'pattern.json',
                '-o', 'output.json',
                '--verbose',
                '--schema-directory', 'schemas',
            ]);

            expect(mockDocLoader.loadMissingDocument).toHaveBeenCalledWith('pattern.json', 'pattern');
            expect(optionsModule.promptUserForOptions).toHaveBeenCalled();

            expect(calmShared.buildDocumentLoader).toHaveBeenCalledWith(expect.objectContaining({
                schemaDirectoryPath: 'schemas',
                debug: true,
                basePath: process.cwd()
            }));

            expect(calmShared.runGenerate).toHaveBeenCalledWith(
                {}, 'output.json', true, expect.any(calmShared.SchemaDirectory), []
            );
        });

        it('should use pre-defined choices and skip prompting when --option-choices is provided', async () => {
            const preDefinedChoices = [{ description: 'Use HTTP', nodes: ['node-a'], relationships: ['rel-a'] }];
            vi.spyOn(optionsModule, 'loadChoicesFromInput').mockReturnValue(preDefinedChoices);

            await program.parseAsync([
                'node', 'cli.js', 'generate',
                '-p', 'pattern.json',
                '-o', 'output.json',
                '--option-choices', '{"connection-options": "Use HTTP"}',
            ]);

            expect(optionsModule.loadChoicesFromInput).toHaveBeenCalledWith('{"connection-options": "Use HTTP"}', {}, false);
            expect(optionsModule.promptUserForOptions).not.toHaveBeenCalled();
            expect(calmShared.runGenerate).toHaveBeenCalledWith(
                {}, 'output.json', false, expect.any(calmShared.SchemaDirectory), preDefinedChoices
            );
        });
    });

    describe('Validate Command', () => {
        it('should call runValidate with correct options', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'validate',
                '-p', 'pattern.json',
                '-a', 'arch.json',
            ]);

            expect(validateModule.checkValidateOptions).toHaveBeenCalled();
            expect(validateModule.runValidate).toHaveBeenCalledWith(expect.objectContaining({
                patternPath: 'pattern.json',
                architecturePath: 'arch.json',
                schemaDirectory: undefined,
            }));
        });

        it('should forward --schema-directory to runValidate', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'validate',
                '-a', 'arch.json',
                '-s', 'custom-schemas',
            ]);

            expect(validateModule.runValidate).toHaveBeenCalledWith(expect.objectContaining({
                architecturePath: 'arch.json',
                schemaDirectory: 'custom-schemas',
            }));
        });
    });

    describe('Diff Command', () => {
        it('should call runDiffCommand with correct options', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'diff',
                '-a', 'before.json',
                '-b', 'after.json',
                '--format', 'summary',
                '--exit-code',
            ]);

            expect(diffModule.runDiffCommand).toHaveBeenCalledWith(expect.objectContaining({
                documentAPath: 'before.json',
                documentBPath: 'after.json',
                outputFormat: 'summary',
            }));
        });

        it('should pass --include-layout through', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'diff', '-a', 'before.json', '-b', 'after.json', '--include-layout',
            ]);

            expect(diffModule.runDiffCommand).toHaveBeenCalledWith(expect.objectContaining({ includeLayout: true }));
        });

        it('should pass the document type through when --type is set', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'diff',
                '-a', 'before.pattern.json',
                '-b', 'after.pattern.json',
                '--type', 'pattern',
            ]);

            expect(diffModule.runDiffCommand).toHaveBeenCalledWith(expect.objectContaining({
                documentType: 'pattern',
            }));
        });

        it('should accept the deprecated --architecture-a/--architecture-b aliases', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'diff',
                '--architecture-a', 'before.json',
                '--architecture-b', 'after.json',
            ]);

            expect(diffModule.runDiffCommand).toHaveBeenCalledWith(expect.objectContaining({
                documentAPath: 'before.json',
                documentBPath: 'after.json',
            }));
        });

        it('should default to json format', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'diff',
                '-a', 'before.json',
                '-b', 'after.json',
            ]);

            expect(diffModule.runDiffCommand).toHaveBeenCalledWith(expect.objectContaining({
                outputFormat: 'json',
            }));
        });

        it('should exit 1 when --exit-code is set and runDiffCommand reports changes', async () => {
            vi.mocked(diffModule.runDiffCommand).mockResolvedValueOnce(true);
            const exitSpy = vi.spyOn(process, 'exit').mockImplementationOnce(function () {
                throw new Error('process.exit called');
            });

            await expect(program.parseAsync([
                'node', 'cli.js', 'diff',
                '-a', 'before.json',
                '-b', 'after.json',
                '--exit-code',
            ])).rejects.toThrow('process.exit called');

            expect(exitSpy).toHaveBeenCalledWith(1);
            exitSpy.mockRestore();
        });

        it('should not exit when --exit-code is set but no changes were reported', async () => {
            vi.mocked(diffModule.runDiffCommand).mockResolvedValueOnce(false);
            const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);

            await program.parseAsync([
                'node', 'cli.js', 'diff',
                '-a', 'before.json',
                '-b', 'after.json',
                '--exit-code',
            ]);

            expect(exitSpy).not.toHaveBeenCalled();
            exitSpy.mockRestore();
        });

        it('should not exit when changes are detected but --exit-code is not set', async () => {
            vi.mocked(diffModule.runDiffCommand).mockResolvedValueOnce(true);
            const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);

            await program.parseAsync([
                'node', 'cli.js', 'diff',
                '-a', 'before.json',
                '-b', 'after.json',
            ]);

            expect(exitSpy).not.toHaveBeenCalled();
            exitSpy.mockRestore();
        });
    });

    describe('Template Command', () => {
        let processorConstructorSpy: MockInstance<(this: TemplateProcessor, inputPath: string, templateBundlePath: string, outputPath: string, urlToLocalPathMapping: Map<string, string>, mode?: TemplateProcessingMode) => TemplateProcessor>;

        beforeEach(() => {
            processorConstructorSpy = vi
                .spyOn(calmShared, 'TemplateProcessor')
                .mockImplementation(function () {
                    return {
                        processTemplate: vi.fn().mockResolvedValue(undefined),
                    } as unknown as TemplateProcessor; //This works to get round any but prob not spying properly (used in other tests)
                });
        });

        it('should handle --bundle mode correctly', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'template',
                '--architecture', 'model.json',
                '--bundle', 'templateDir',
                '--output', 'outDir',
                '--verbose',
            ]);

            expect(processorConstructorSpy).toHaveBeenCalledWith(
                'model.json',
                'templateDir',
                'outDir',
                expect.any(Map),
                'bundle',
                false,
                false,
                false,
                undefined,
                mockDocLoader
            );
        });

        it('fetches references with the document loader that validate uses, from the CLI config', async () => {
            vi.mocked(cliConfigModule.loadCliConfig).mockResolvedValue({ calmHubUrl: 'http://localhost:8080', allowedRemoteHosts: ['hub.example.com'] });
            const documentLoader = { initialise: vi.fn(), loadMissingDocument: vi.fn(), resolvePath: vi.fn() };
            const buildDocumentLoaderSpy = vi.spyOn(calmShared, 'buildDocumentLoader').mockReturnValue(documentLoader);

            await program.parseAsync([
                'node', 'cli.js', 'template',
                '--architecture', 'model.json',
                '--bundle', 'templateDir',
                '--output', 'outDir',
            ]);

            expect(buildDocumentLoaderSpy).toHaveBeenCalledWith(expect.objectContaining({ calmHubUrl: 'http://localhost:8080', allowedRemoteHosts: ['hub.example.com'] }));
            expect(processorConstructorSpy.mock.calls[0][9]).toBe(documentLoader);
        });

        it('should handle --template mode correctly', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'template',
                '--architecture', 'model.json',
                '--template', 'template.hbs',
                '--output', 'outDir',
            ]);

            expect(processorConstructorSpy).toHaveBeenCalledWith(
                'model.json',
                'template.hbs',
                'outDir',
                expect.any(Map),
                'template',
                false,
                false,
                false,
                undefined,
                mockDocLoader
            );
        });

        it('should handle --template-dir mode correctly', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'template',
                '--architecture', 'model.json',
                '--template-dir', 'templates/',
                '--output', 'outDir',
            ]);

            expect(processorConstructorSpy).toHaveBeenCalledWith(
                'model.json',
                'templates/',
                'outDir',
                expect.any(Map),
                'template-directory',
                false,
                false,
                false,
                undefined,
                mockDocLoader
            );
        });

        it('should honour --clear-output-directory', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'template',
                '--architecture', 'model.json',
                '--template-dir', 'templates/',
                '--output', 'outDir',
                '--clear-output-directory'
            ]);

            expect(processorConstructorSpy).toHaveBeenCalledWith(
                'model.json',
                'templates/',
                'outDir',
                expect.any(Map),
                'template-directory',
                false,
                true,
                false,
                undefined,
                mockDocLoader
            );
        });

        it('should exit if multiple template flags are provided', async () => {
            const exitSpy = vi.spyOn(process, 'exit').mockImplementationOnce(function () {
                throw new Error('process.exit called');
            });

            const errorSpy = vi.spyOn(console, 'error').mockImplementation(function () { });

            await expect(program.parseAsync([
                'node', 'cli.js', 'template',
                '--architecture', 'model.json',
                '--template', 't1.hbs',
                '--bundle', 'bundle',
                '--output', 'outDir'
            ])).rejects.toThrow('process.exit called');

            expect(errorSpy).toHaveBeenCalledWith('❌ Please specify exactly one of --template, --template-dir, or --bundle');
            expect(exitSpy).toHaveBeenCalledWith(1);

            exitSpy.mockRestore();
            errorSpy.mockRestore();
        });
    });


    describe('Docify Command', () => {
        let docifierConstructorSpy: MockInstance<
            (this: Docifier,
                mode: DocifyMode,
                inputPath: string,
                outputPath: string,
                urlMappingPath?: string,
                templateProcessingMode?: TemplateProcessingMode,
                templatePath?: string) => Docifier
        >;

        beforeEach(() => {
            docifierConstructorSpy = vi
                .spyOn(calmShared, 'Docifier')
                .mockImplementation(function () { return {
                    docify: vi.fn().mockResolvedValue(undefined),
                } as unknown as Docifier; });
        });

        it('should default to WEBSITE mode with bundle', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'docify',
                '--architecture', 'model.json',
                '--output', 'outDir',
            ]);

            expect(docifierConstructorSpy).toHaveBeenCalledWith(
                'WEBSITE',
                'model.json',
                'outDir',
                undefined,
                'bundle',
                undefined,
                false,
                false,
                undefined,
                undefined,
                undefined,
                mockDocLoader
            );
        });

        it('fetches references with the document loader that validate uses, from the CLI config', async () => {
            vi.mocked(cliConfigModule.loadCliConfig).mockResolvedValue({ calmHubUrl: 'http://localhost:8080', allowedRemoteHosts: ['hub.example.com'] });
            const documentLoader = { initialise: vi.fn(), loadMissingDocument: vi.fn(), resolvePath: vi.fn() };
            const buildDocumentLoaderSpy = vi.spyOn(calmShared, 'buildDocumentLoader').mockReturnValue(documentLoader);

            await program.parseAsync([
                'node', 'cli.js', 'docify',
                '--architecture', 'model.json',
                '--output', 'outDir',
            ]);

            expect(buildDocumentLoaderSpy).toHaveBeenCalledWith(expect.objectContaining({ calmHubUrl: 'http://localhost:8080', allowedRemoteHosts: ['hub.example.com'] }));
            expect(docifierConstructorSpy.mock.calls[0][11]).toBe(documentLoader);
        });

        it('gives the widgets the mapping from --c4-mapping', async () => {
            const dir = await mkdtemp(path.join(os.tmpdir(), 'docify-c4-'));
            const file = path.join(dir, 'acme.json');
            await writeFile(file, JSON.stringify({ 'unique-id': 'acme', 'node-types': { 'aws:lambda': 'container' } }));
            const setC4MappingSpy = vi.spyOn(calmShared, 'setC4Mapping');

            await program.parseAsync(['node', 'cli.js', 'docify', '--architecture', 'model.json', '--output', 'outDir', '--c4-mapping', file]);

            expect(setC4MappingSpy).toHaveBeenCalledWith(expect.objectContaining({ 'unique-id': 'acme' }));
            expect(docifierConstructorSpy).toHaveBeenCalled();
            await rm(dir, { recursive: true, force: true });
        });

        it('gives the document loader the --url-to-local-file-mapping', async () => {
            const urlMap = new Map([['https://example.com/c4-mapping.json', '/local/c4-mapping.json']]);
            vi.mocked(templateModule.getUrlToLocalFileMap).mockReturnValue(urlMap);

            await program.parseAsync(['node', 'cli.js', 'docify', '--architecture', 'model.json', '--output', 'outDir', '--url-to-local-file-mapping', 'url-map.json']);

            expect(templateModule.getUrlToLocalFileMap).toHaveBeenCalledWith('url-map.json');
            expect(calmShared.buildDocumentLoader).toHaveBeenCalledWith(expect.objectContaining({ urlToLocalMap: urlMap }));
        });

        it('stops when the --c4-mapping cannot be loaded', async () => {
            const exitSpy = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => { throw new Error(`exit ${code}`); }) as never);
            const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

            await expect(program.parseAsync(['node', 'cli.js', 'docify', '--architecture', 'model.json', '--output', 'outDir', '--c4-mapping', 'no-such-mapping.json']))
                .rejects.toThrow('exit 1');

            expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('❌ Cannot load the C4 mapping:'));
            expect(docifierConstructorSpy).not.toHaveBeenCalled();
            exitSpy.mockRestore();
            errorSpy.mockRestore();
        });

        it('should honour --clear-output-directory', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'docify',
                '--architecture', 'model.json',
                '--output', 'outDir',
                '--clear-output-directory'
            ]);

            expect(docifierConstructorSpy).toHaveBeenCalledWith(
                'WEBSITE',
                'model.json',
                'outDir',
                undefined,
                'bundle',
                undefined,
                true,
                false,
                undefined,
                undefined,
                undefined,
                mockDocLoader
            );
        });

        it('should use template mode if --template is specified', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'docify',
                '--architecture', 'model.json',
                '--output', 'outDir',
                '--template', 'template.hbs',
            ]);

            expect(docifierConstructorSpy).toHaveBeenCalledWith(
                'USER_PROVIDED',
                'model.json',
                'outDir',
                undefined,
                'template',
                'template.hbs',
                false,
                false,
                undefined,
                undefined,
                undefined,
                mockDocLoader
            );
        });

        it('should use template-directory mode if --template-dir is specified', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'docify',
                '--architecture', 'model.json',
                '--output', 'outDir',
                '--template-dir', 'templateDir',
            ]);

            expect(docifierConstructorSpy).toHaveBeenCalledWith(
                'USER_PROVIDED',
                'model.json',
                'outDir',
                undefined,
                'template-directory',
                'templateDir',
                false,
                false,
                undefined,
                undefined,
                undefined,
                mockDocLoader
            );
        });

        it('should exit if both --template and --template-dir are specified', async () => {
            const exitSpy = vi.spyOn(process, 'exit').mockImplementationOnce(function () {
                throw new Error('process.exit called');
            });
            const errorSpy = vi.spyOn(console, 'error').mockImplementation(function () { });

            await expect(program.parseAsync([
                'node', 'cli.js', 'docify',
                '--architecture', 'model.json',
                '--output', 'outDir',
                '--template', 't1.hbs',
                '--template-dir', 'templateDir'
            ])).rejects.toThrow('process.exit called');

            expect(errorSpy).toHaveBeenCalledWith('❌ Please specify only one of --template or --template-dir');
            expect(exitSpy).toHaveBeenCalledWith(1);

            exitSpy.mockRestore();
            errorSpy.mockRestore();
        });

        it('should use WEBSITE mode by default', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'docify',
                '--architecture', 'model.json',
                '--output', 'outDir',
            ]);

            expect(docifierConstructorSpy).toHaveBeenCalledWith(
                'WEBSITE',
                'model.json',
                'outDir',
                undefined,
                'bundle',
                undefined,
                false,
                false,
                undefined,
                undefined,
                undefined,
                mockDocLoader
            );
        });

        it('should use USER_PROVIDED mode when --template is specified', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'docify',
                '--architecture', 'model.json',
                '--output', 'outDir',
                '--template', 'template.hbs',
            ]);

            expect(docifierConstructorSpy).toHaveBeenCalledWith(
                'USER_PROVIDED',
                'model.json',
                'outDir',
                undefined,
                'template',
                'template.hbs',
                false,
                false,
                undefined,
                undefined,
                undefined,
                mockDocLoader
            );
        });

        it('should exit if --export-diagrams is combined with --scaffold', async () => {
            const exitSpy = vi.spyOn(process, 'exit').mockImplementationOnce(function () {
                throw new Error('process.exit called');
            });
            const errorSpy = vi.spyOn(console, 'error').mockImplementation(function () { });

            await expect(program.parseAsync([
                'node', 'cli.js', 'docify',
                '--architecture', 'model.json',
                '--output', 'outDir',
                '--scaffold',
                '--export-diagrams', 'svg',
            ])).rejects.toThrow('process.exit called');

            expect(errorSpy).toHaveBeenCalledWith('❌ --export-diagrams cannot be combined with --scaffold (scaffold output is unrendered)');
            expect(exitSpy).toHaveBeenCalledWith(1);

            exitSpy.mockRestore();
            errorSpy.mockRestore();
        });

        it('should pass --export-diagrams through to the Docifier', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'docify',
                '--architecture', 'model.json',
                '--output', 'outDir',
                '--export-diagrams', 'svg',
            ]);

            expect(docifierConstructorSpy).toHaveBeenCalledWith(
                'WEBSITE',
                'model.json',
                'outDir',
                undefined,
                'bundle',
                undefined,
                false,
                false,
                'svg',
                undefined,
                undefined,
                mockDocLoader
            );
        });

        it('should pass --export-diagrams and --browser-path through to the Docifier', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'docify',
                '--architecture', 'model.json',
                '--output', 'outDir',
                '--export-diagrams', 'png',
                '--browser-path', '/path/to/chrome',
            ]);

            expect(docifierConstructorSpy).toHaveBeenCalledWith(
                'WEBSITE',
                'model.json',
                'outDir',
                undefined,
                'bundle',
                undefined,
                false,
                false,
                'png',
                '/path/to/chrome',
                undefined,
                mockDocLoader
            );
        });

        it('should pass --diagram-render-timeout through to the Docifier', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'docify',
                '--architecture', 'model.json',
                '--output', 'outDir',
                '--export-diagrams', 'svg',
                '--diagram-render-timeout', '30000',
            ]);

            expect(docifierConstructorSpy).toHaveBeenCalledWith(
                'WEBSITE',
                'model.json',
                'outDir',
                undefined,
                'bundle',
                undefined,
                false,
                false,
                'svg',
                undefined,
                30000,
                mockDocLoader
            );
        });

        it('should exit if --diagram-render-timeout is specified without --export-diagrams', async () => {
            const exitSpy = vi.spyOn(process, 'exit').mockImplementationOnce(function () {
                throw new Error('process.exit called');
            });
            const errorSpy = vi.spyOn(console, 'error').mockImplementation(function () { });

            await expect(program.parseAsync([
                'node', 'cli.js', 'docify',
                '--architecture', 'model.json',
                '--output', 'outDir',
                '--diagram-render-timeout', '30000',
            ])).rejects.toThrow('process.exit called');

            expect(errorSpy).toHaveBeenCalledWith('❌ --diagram-render-timeout requires --export-diagrams <svg|png>');
            expect(exitSpy).toHaveBeenCalledWith(1);

            exitSpy.mockRestore();
            errorSpy.mockRestore();
        });

        it('should exit if --diagram-render-timeout is not a positive number', async () => {
            const exitSpy = vi.spyOn(process, 'exit').mockImplementationOnce(function () {
                throw new Error('process.exit called');
            });
            const errorSpy = vi.spyOn(console, 'error').mockImplementation(function () { });

            await expect(program.parseAsync([
                'node', 'cli.js', 'docify',
                '--architecture', 'model.json',
                '--output', 'outDir',
                '--export-diagrams', 'svg',
                '--diagram-render-timeout', '0',
            ])).rejects.toThrow('process.exit called');

            expect(errorSpy).toHaveBeenCalledWith('❌ --diagram-render-timeout must be a positive number of milliseconds');
            expect(exitSpy).toHaveBeenCalledWith(1);

            exitSpy.mockRestore();
            errorSpy.mockRestore();
        });

        it('should exit if --browser-path is specified without --export-diagrams', async () => {
            const exitSpy = vi.spyOn(process, 'exit').mockImplementationOnce(function () {
                throw new Error('process.exit called');
            });
            const errorSpy = vi.spyOn(console, 'error').mockImplementation(function () { });

            await expect(program.parseAsync([
                'node', 'cli.js', 'docify',
                '--architecture', 'model.json',
                '--output', 'outDir',
                '--browser-path', '/path/to/chrome',
            ])).rejects.toThrow('process.exit called');

            expect(errorSpy).toHaveBeenCalledWith('❌ --browser-path requires --export-diagrams <svg|png>');
            expect(exitSpy).toHaveBeenCalledWith(1);

            exitSpy.mockRestore();
            errorSpy.mockRestore();
        });
    });

    describe('Export Command', () => {
        it('should export using --input', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'export',
                '--input', 'project',
                '--output', 'out.zip',
                '--verbose',
            ]);

            expect(exportModule.runExportCommand).toHaveBeenCalledWith({
                entryPath: 'project',
                outputPath: 'out.zip',
                verbose: true,
            });
        });

        it('passes an explicit index.md as --input', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'export',
                '--input', 'project/index.md',
                '--output', 'out.zip',
            ]);

            expect(exportModule.runExportCommand).toHaveBeenCalledWith({
                entryPath: 'project/index.md',
                outputPath: 'out.zip',
                verbose: false,
            });
        });

        it('should require --input', async () => {
            const exitSpy = vi.spyOn(process, 'exit').mockImplementationOnce(() => {
                throw new Error('process.exit called');
            });

            await expect(program.parseAsync([
                'node', 'cli.js', 'export',
                '--output', 'out.zip',
            ])).rejects.toThrow('process.exit called');
            expect(exportModule.runExportCommand).not.toHaveBeenCalled();
            expect(exitSpy).toHaveBeenCalledWith(1);
            exitSpy.mockRestore();
        });
    });

    describe('Import Command', () => {
        it('passes the input archive and optional output directory', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'import',
                '--input', 'archive.zip',
                '--output', 'imports',
                '--verbose',
            ]);

            expect(importModule.runImportCommand).toHaveBeenCalledWith({
                inputPath: 'archive.zip',
                outputDir: 'imports',
                verbose: true,
            });
        });

        it('requires an input archive', async () => {
            const exitSpy = vi.spyOn(process, 'exit').mockImplementationOnce(() => {
                throw new Error('process.exit called');
            });

            await expect(program.parseAsync([
                'node', 'cli.js', 'import',
            ])).rejects.toThrow('process.exit called');
            expect(importModule.runImportCommand).not.toHaveBeenCalled();
            expect(exitSpy).toHaveBeenCalledWith(1);
            exitSpy.mockRestore();
        });
    });

    describe('push architecture command', () => {
        beforeEach(async () => {
            hubCommandsModule = await import('./command-helpers/hub-commands');
            vi.spyOn(hubCommandsModule, 'runPushArchitecture').mockResolvedValue(undefined);
        });

        it('calls runPushArchitecture with correct arguments', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'push', 'architecture',
                'arch.json',
                '--name', 'my-arch',
                '--calm-hub-url', 'http://hub',
            ]);

            // namespace is derived from the document $id, not a CLI option, so it is not passed here
            expect(hubCommandsModule.runPushArchitecture).toHaveBeenCalledWith(expect.objectContaining({
                file: 'arch.json',
                name: 'my-arch',
                calmHubOptions: expect.objectContaining({ calmHubUrl: 'http://hub' }),
            }));
        });

        it('passes the change type through for a versioned push', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'push', 'architecture',
                'arch.json',
                '--name', 'my-arch',
                '--calm-hub-url', 'http://hub',
                '--change-type', 'minor',
            ]);

            expect(hubCommandsModule.runPushArchitecture).toHaveBeenCalledWith(expect.objectContaining({
                changeType: 'MINOR',
            }));
        });

        it('defaults the change type to PATCH when not provided', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'push', 'architecture',
                'arch.json',
                '--name', 'my-arch',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runPushArchitecture).toHaveBeenCalledWith(expect.objectContaining({
                changeType: 'PATCH',
            }));
        });

        it('passes --fail-if-modified through to the architecture handler', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'push', 'architecture',
                'arch.json',
                '--calm-hub-url', 'http://hub',
                '--fail-if-modified',
            ]);

            expect(hubCommandsModule.runPushArchitecture).toHaveBeenCalledWith(expect.objectContaining({
                failIfModified: true,
            }));
        });

        it('defaults --fail-if-modified to false when not provided', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'push', 'architecture',
                'arch.json',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runPushArchitecture).toHaveBeenCalledWith(expect.objectContaining({
                failIfModified: false,
            }));
        });

        it('passes --format pretty through to the handler', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'push', 'architecture',
                'arch.json',
                '--name', 'my-arch',
                '--format', 'pretty',
            ]);

            expect(hubCommandsModule.runPushArchitecture).toHaveBeenCalledWith(expect.objectContaining({
                format: 'pretty',
            }));
        });

        it('rejects --format table', async () => {
            const exitSpy = vi.spyOn(process, 'exit').mockImplementationOnce(function () {
                throw new Error('process.exit called');
            });
            const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(function () { return true; });

            await expect(program.parseAsync([
                'node', 'cli.js', 'hub', 'push', 'architecture',
                'arch.json',
                '--name', 'my-arch',
                '--format', 'table',
            ])).rejects.toThrow('process.exit called');

            expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining('Allowed choices are json, pretty.'));
            expect(exitSpy).toHaveBeenCalledWith(1);

            exitSpy.mockRestore();
            stderrSpy.mockRestore();
        });
    });

    describe('pull architecture command', () => {
        beforeEach(async () => {
            hubCommandsModule = await import('./command-helpers/hub-commands');
            vi.spyOn(hubCommandsModule, 'runPullArchitecture').mockResolvedValue(undefined);
        });

        it('calls runPullArchitecture with correct arguments', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'pull', 'architecture',
                '--mapping', 'my-arch',
                '--namespace', 'finos',
                '--ver', '1.0.0',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runPullArchitecture).toHaveBeenCalledWith(expect.objectContaining({
                mapping: 'my-arch',
                namespace: 'finos',
                version: '1.0.0',
                calmHubOptions: expect.objectContaining({ calmHubUrl: 'http://hub' }),
            }));
        });

        it('passes --output when provided', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'pull', 'architecture',
                '--mapping', 'my-arch',
                '--namespace', 'finos',
                '--ver', '1.0.0',
                '--calm-hub-url', 'http://hub',
                '--output', 'out.json',
            ]);

            expect(hubCommandsModule.runPullArchitecture).toHaveBeenCalledWith(expect.objectContaining({
                output: 'out.json',
            }));
        });
    });

    describe('list architectures command', () => {
        beforeEach(async () => {
            hubCommandsModule = await import('./command-helpers/hub-commands');
            vi.spyOn(hubCommandsModule, 'runListArchitectures').mockResolvedValue(undefined);
        });

        it('calls runListArchitectures with namespace and hub url', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'list', 'architectures',
                '--namespace', 'finos',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runListArchitectures).toHaveBeenCalledWith(expect.objectContaining({
                namespace: 'finos',
                calmHubOptions: expect.objectContaining({ calmHubUrl: 'http://hub' }),
            }));
        });

        it('defaults namespace to "default"', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'list', 'architectures',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runListArchitectures).toHaveBeenCalledWith(expect.objectContaining({
                namespace: 'default',
            }));
        });

        it('passes --format pretty through to the handler', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'list', 'architectures',
                '--format', 'pretty',
            ]);

            expect(hubCommandsModule.runListArchitectures).toHaveBeenCalledWith(expect.objectContaining({
                format: 'pretty',
            }));
        });
    });

    describe('list namespaces command', () => {
        beforeEach(async () => {
            hubCommandsModule = await import('./command-helpers/hub-commands');
            vi.spyOn(hubCommandsModule, 'runListNamespaces').mockResolvedValue(undefined);
        });

        it('calls runListNamespaces with hub url', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'list', 'namespaces',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runListNamespaces).toHaveBeenCalledWith(expect.objectContaining({
                calmHubOptions: expect.objectContaining({ calmHubUrl: 'http://hub' }),
            }));
        });

        it('passes --format pretty through to the handler', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'list', 'namespaces',
                '--format', 'pretty',
            ]);

            expect(hubCommandsModule.runListNamespaces).toHaveBeenCalledWith(expect.objectContaining({
                format: 'pretty',
            }));
        });
    });

    describe('create namespace command', () => {
        beforeEach(async () => {
            hubCommandsModule = await import('./command-helpers/hub-commands');
            vi.spyOn(hubCommandsModule, 'runCreateNamespace').mockResolvedValue(undefined);
        });

        it('calls runCreateNamespace with name and description', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'create', 'namespace',
                '--name', 'my-org',
                '--description', 'My organisation',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runCreateNamespace).toHaveBeenCalledWith(expect.objectContaining({
                name: 'my-org',
                description: 'My organisation',
                calmHubOptions: expect.objectContaining({ calmHubUrl: 'http://hub' }),
            }));
        });

        it('passes --format pretty through to the handler', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'create', 'namespace',
                '--name', 'my-org',
                '--description', 'My organisation',
                '--format', 'pretty',
            ]);

            expect(hubCommandsModule.runCreateNamespace).toHaveBeenCalledWith(expect.objectContaining({
                format: 'pretty',
            }));
        });
    });

    describe('whoami command', () => {
        beforeEach(async () => {
            hubCommandsModule = await import('./command-helpers/hub-commands');
            vi.spyOn(hubCommandsModule, 'runWhoami').mockResolvedValue(undefined);
        });

        it('calls runWhoami with hub url and format', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'whoami',
                '--calm-hub-url', 'http://hub',
                '--format', 'pretty',
            ]);

            expect(hubCommandsModule.runWhoami).toHaveBeenCalledWith(expect.objectContaining({
                calmHubOptions: expect.objectContaining({ calmHubUrl: 'http://hub' }),
                format: 'pretty',
            }));
        });
    });

    describe('create my-namespace command', () => {
        beforeEach(async () => {
            hubCommandsModule = await import('./command-helpers/hub-commands');
            vi.spyOn(hubCommandsModule, 'runCreateMyNamespace').mockResolvedValue(undefined);
        });

        it('calls runCreateMyNamespace with hub url and format', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'create', 'my-namespace',
                '--calm-hub-url', 'http://hub',
                '--format', 'pretty',
            ]);

            expect(hubCommandsModule.runCreateMyNamespace).toHaveBeenCalledWith(expect.objectContaining({
                calmHubOptions: expect.objectContaining({ calmHubUrl: 'http://hub' }),
                format: 'pretty',
            }));
        });
    });

    describe('create domain command', () => {
        beforeEach(async () => {
            hubCommandsModule = await import('./command-helpers/hub-commands');
            vi.spyOn(hubCommandsModule, 'runCreateDomain').mockResolvedValue(undefined);
        });

        it('calls runCreateDomain with name and hub url', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'create', 'domain',
                '--name', 'risk',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runCreateDomain).toHaveBeenCalledWith(expect.objectContaining({
                name: 'risk',
                calmHubOptions: expect.objectContaining({ calmHubUrl: 'http://hub' }),
            }));
        });

        it('passes --format pretty through to the handler', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'create', 'domain',
                '--name', 'risk',
                '--format', 'pretty',
            ]);

            expect(hubCommandsModule.runCreateDomain).toHaveBeenCalledWith(expect.objectContaining({
                format: 'pretty',
            }));
        });
    });

    describe('list domains command', () => {
        beforeEach(async () => {
            hubCommandsModule = await import('./command-helpers/hub-commands');
            vi.spyOn(hubCommandsModule, 'runListDomains').mockResolvedValue(undefined);
        });

        it('calls runListDomains with hub url', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'list', 'domains',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runListDomains).toHaveBeenCalledWith(expect.objectContaining({
                calmHubOptions: expect.objectContaining({ calmHubUrl: 'http://hub' }),
            }));
        });

        it('passes --format pretty through to the handler', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'list', 'domains',
                '--format', 'pretty',
            ]);

            expect(hubCommandsModule.runListDomains).toHaveBeenCalledWith(expect.objectContaining({
                format: 'pretty',
            }));
        });
    });

    describe('list controls command', () => {
        beforeEach(async () => {
            hubCommandsModule = await import('./command-helpers/hub-commands');
            vi.spyOn(hubCommandsModule, 'runListControls').mockResolvedValue(undefined);
        });

        it('calls runListControls with domain and hub url', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'list', 'controls',
                '--domain', 'risk',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runListControls).toHaveBeenCalledWith(expect.objectContaining({
                domain: 'risk',
                calmHubOptions: expect.objectContaining({ calmHubUrl: 'http://hub' }),
            }));
        });

        it('passes --format pretty through to the handler', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'list', 'controls',
                '--domain', 'risk',
                '--format', 'pretty',
            ]);

            expect(hubCommandsModule.runListControls).toHaveBeenCalledWith(expect.objectContaining({
                format: 'pretty',
            }));
        });
    });

    describe('push control-requirement command', () => {
        beforeEach(async () => {
            hubCommandsModule = await import('./command-helpers/hub-commands');
            vi.spyOn(hubCommandsModule, 'runPushControlRequirement').mockResolvedValue(undefined);
        });

        it('calls runPushControlRequirement with the file and change type (addressing derived from $id)', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'push', 'control-requirement', 'req.json',
                '--change-type', 'minor',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runPushControlRequirement).toHaveBeenCalledWith(expect.objectContaining({
                file: 'req.json',
                changeType: 'MINOR',
                calmHubOptions: expect.objectContaining({ calmHubUrl: 'http://hub' }),
            }));
        });

        it('defaults the change type to PATCH when not provided', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'push', 'control-requirement', 'req.json',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runPushControlRequirement).toHaveBeenCalledWith(expect.objectContaining({
                file: 'req.json',
                changeType: 'PATCH',
            }));
        });

        it('passes --fail-if-modified through to the handler', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'push', 'control-requirement', 'req.json',
                '--calm-hub-url', 'http://hub',
                '--fail-if-modified',
            ]);

            expect(hubCommandsModule.runPushControlRequirement).toHaveBeenCalledWith(expect.objectContaining({
                failIfModified: true,
            }));
        });
    });

    describe('pull control-requirement command', () => {
        beforeEach(async () => {
            hubCommandsModule = await import('./command-helpers/hub-commands');
            vi.spyOn(hubCommandsModule, 'runPullControlRequirement').mockResolvedValue(undefined);
        });

        it('calls runPullControlRequirement with domain, control name and version', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'pull', 'control-requirement',
                '--domain', 'risk',
                '--control-name', 'access-control',
                '--ver', '1.0.0',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runPullControlRequirement).toHaveBeenCalledWith(expect.objectContaining({
                domain: 'risk',
                controlName: 'access-control',
                version: '1.0.0',
                calmHubOptions: expect.objectContaining({ calmHubUrl: 'http://hub' }),
            }));
        });

        it('passes --output through to the handler', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'pull', 'control-requirement',
                '--domain', 'risk',
                '--control-name', 'access-control',
                '--ver', '1.0.0',
                '--output', 'out.json',
            ]);

            expect(hubCommandsModule.runPullControlRequirement).toHaveBeenCalledWith(expect.objectContaining({
                output: 'out.json',
            }));
        });
    });

    describe('push control-configuration command', () => {
        beforeEach(async () => {
            hubCommandsModule = await import('./command-helpers/hub-commands');
            vi.spyOn(hubCommandsModule, 'runPushControlConfiguration').mockResolvedValue(undefined);
        });

        it('calls runPushControlConfiguration with the file and change type (addressing derived from $id)', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'push', 'control-configuration', 'cfg.json',
                '--change-type', 'minor',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runPushControlConfiguration).toHaveBeenCalledWith(expect.objectContaining({
                file: 'cfg.json',
                changeType: 'MINOR',
                calmHubOptions: expect.objectContaining({ calmHubUrl: 'http://hub' }),
            }));
        });
    });

    describe('pull control-configuration command', () => {
        beforeEach(async () => {
            hubCommandsModule = await import('./command-helpers/hub-commands');
            vi.spyOn(hubCommandsModule, 'runPullControlConfiguration').mockResolvedValue(undefined);
        });

        it('calls runPullControlConfiguration with domain, control name, config name and version', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'pull', 'control-configuration',
                '--domain', 'risk',
                '--control-name', 'access-control',
                '--config-name', 'prod',
                '--ver', '1.0.0',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runPullControlConfiguration).toHaveBeenCalledWith(expect.objectContaining({
                domain: 'risk',
                controlName: 'access-control',
                configName: 'prod',
                version: '1.0.0',
                calmHubOptions: expect.objectContaining({ calmHubUrl: 'http://hub' }),
            }));
        });

        it('passes --output through to the handler', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'pull', 'control-configuration',
                '--domain', 'risk',
                '--control-name', 'access-control',
                '--config-name', 'prod',
                '--ver', '1.0.0',
                '--output', 'out.json',
            ]);

            expect(hubCommandsModule.runPullControlConfiguration).toHaveBeenCalledWith(expect.objectContaining({
                output: 'out.json',
            }));
        });
    });

    describe('list control-configurations command', () => {
        beforeEach(async () => {
            hubCommandsModule = await import('./command-helpers/hub-commands');
            vi.spyOn(hubCommandsModule, 'runListControlConfigurations').mockResolvedValue(undefined);
        });

        it('calls runListControlConfigurations with domain and control name', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'list', 'control-configurations',
                '--domain', 'risk',
                '--control-name', 'access-control',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runListControlConfigurations).toHaveBeenCalledWith(expect.objectContaining({
                domain: 'risk',
                controlName: 'access-control',
                calmHubOptions: expect.objectContaining({ calmHubUrl: 'http://hub' }),
            }));
        });

        it('passes --format pretty through to the handler', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'list', 'control-configurations',
                '--domain', 'risk',
                '--control-name', 'access-control',
                '--format', 'pretty',
            ]);

            expect(hubCommandsModule.runListControlConfigurations).toHaveBeenCalledWith(expect.objectContaining({
                format: 'pretty',
            }));
        });

    });

    describe('convention commands', () => {
        beforeEach(async () => {
            hubCommandsModule = await import('./command-helpers/hub-commands');
            vi.spyOn(hubCommandsModule, 'runPushConvention').mockResolvedValue(undefined);
            vi.spyOn(hubCommandsModule, 'runPullConvention').mockResolvedValue(undefined);
            vi.spyOn(hubCommandsModule, 'runListConventions').mockResolvedValue(undefined);
        });

        it('passes the type, file, namespace, change type and --set-default to runPushConvention', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'push', 'convention', 'c4-mapping', 'acme.json',
                '--namespace', 'org', '--change-type', 'minor', '--set-default', '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runPushConvention).toHaveBeenCalledWith(expect.objectContaining({
                conventionType: 'c4-mapping',
                file: 'acme.json',
                namespace: 'org',
                changeType: 'MINOR',
                setDefault: true,
                calmHubOptions: { calmHubUrl: 'http://hub' },
            }));
        });

        it('passes the type, namespace, ID and version to runPullConvention', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'pull', 'convention', 'c4-mapping',
                '--namespace', 'org.team', '--id', '3', '--ver', '1.0.0', '--output', 'out.json',
            ]);

            expect(hubCommandsModule.runPullConvention).toHaveBeenCalledWith(expect.objectContaining({
                conventionType: 'c4-mapping',
                namespace: 'org.team',
                id: '3',
                version: '1.0.0',
                output: 'out.json',
            }));
        });

        it('passes the type and namespace to runListConventions', async () => {
            await program.parseAsync(['node', 'cli.js', 'hub', 'list', 'conventions', 'c4-mapping', '--namespace', 'org', '--format', 'pretty']);

            expect(hubCommandsModule.runListConventions).toHaveBeenCalledWith(expect.objectContaining({
                conventionType: 'c4-mapping',
                namespace: 'org',
                format: 'pretty',
            }));
        });
    });

    describe('push pattern command', () => {
        beforeEach(async () => {
            hubCommandsModule = await import('./command-helpers/hub-commands');
            vi.spyOn(hubCommandsModule, 'runPushPattern').mockResolvedValue(undefined);
        });

        it('calls runPushPattern with file and hub url', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'push', 'pattern', 'pattern.json',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runPushPattern).toHaveBeenCalledWith(expect.objectContaining({
                file: 'pattern.json',
                calmHubOptions: expect.objectContaining({ calmHubUrl: 'http://hub' }),
            }));
        });

        it('passes the change type through for a versioned push', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'push', 'pattern', 'pattern.json',
                '--change-type', 'major',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runPushPattern).toHaveBeenCalledWith(expect.objectContaining({
                changeType: 'MAJOR',
            }));
        });

        it('defaults the change type to PATCH when not provided', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'push', 'pattern', 'pattern.json',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runPushPattern).toHaveBeenCalledWith(expect.objectContaining({
                changeType: 'PATCH',
            }));
        });
    });

    describe('pull pattern command', () => {
        beforeEach(async () => {
            hubCommandsModule = await import('./command-helpers/hub-commands');
            vi.spyOn(hubCommandsModule, 'runPullPattern').mockResolvedValue(undefined);
        });

        it('calls runPullPattern with namespace, mapping, version and hub url', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'pull', 'pattern',
                '--namespace', 'finos',
                '--mapping', 'my-pattern',
                '--ver', '1.0.0',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runPullPattern).toHaveBeenCalledWith(expect.objectContaining({
                namespace: 'finos',
                mapping: 'my-pattern',
                version: '1.0.0',
                calmHubOptions: expect.objectContaining({ calmHubUrl: 'http://hub' }),
            }));
        });

        it('passes --output when provided', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'pull', 'pattern',
                '--namespace', 'finos',
                '--mapping', 'my-pattern',
                '--output', 'out.json',
            ]);

            expect(hubCommandsModule.runPullPattern).toHaveBeenCalledWith(expect.objectContaining({
                output: 'out.json',
            }));
        });
    });

    describe('push standard command', () => {
        beforeEach(async () => {
            hubCommandsModule = await import('./command-helpers/hub-commands');
            vi.spyOn(hubCommandsModule, 'runPushStandard').mockResolvedValue(undefined);
        });

        it('calls runPushStandard with file and hub url', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'push', 'standard', 'standard.json',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runPushStandard).toHaveBeenCalledWith(expect.objectContaining({
                file: 'standard.json',
                calmHubOptions: expect.objectContaining({ calmHubUrl: 'http://hub' }),
            }));
        });

        it('passes the change type through for a versioned push', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'push', 'standard', 'standard.json',
                '--change-type', 'minor',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runPushStandard).toHaveBeenCalledWith(expect.objectContaining({
                changeType: 'MINOR',
            }));
        });

        it('defaults the change type to PATCH when not provided', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'push', 'standard', 'standard.json',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runPushStandard).toHaveBeenCalledWith(expect.objectContaining({
                changeType: 'PATCH',
            }));
        });
    });

    describe('pull standard command', () => {
        beforeEach(async () => {
            hubCommandsModule = await import('./command-helpers/hub-commands');
            vi.spyOn(hubCommandsModule, 'runPullStandard').mockResolvedValue(undefined);
        });

        it('calls runPullStandard with namespace, mapping, version and hub url', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'pull', 'standard',
                '--namespace', 'finos',
                '--mapping', 'my-standard',
                '--ver', '2.0.0',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runPullStandard).toHaveBeenCalledWith(expect.objectContaining({
                namespace: 'finos',
                mapping: 'my-standard',
                version: '2.0.0',
                calmHubOptions: expect.objectContaining({ calmHubUrl: 'http://hub' }),
            }));
        });

        it('passes --output when provided', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'pull', 'standard',
                '--namespace', 'finos',
                '--mapping', 'my-standard',
                '--output', 'out.json',
            ]);

            expect(hubCommandsModule.runPullStandard).toHaveBeenCalledWith(expect.objectContaining({
                output: 'out.json',
            }));
        });
    });

    describe('list patterns command', () => {
        beforeEach(async () => {
            hubCommandsModule = await import('./command-helpers/hub-commands');
            vi.spyOn(hubCommandsModule, 'runListPatterns').mockResolvedValue(undefined);
        });

        it('calls runListPatterns with namespace and hub url', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'list', 'patterns',
                '--namespace', 'finos',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runListPatterns).toHaveBeenCalledWith(expect.objectContaining({
                namespace: 'finos',
                calmHubOptions: expect.objectContaining({ calmHubUrl: 'http://hub' }),
            }));
        });

        it('defaults namespace to "default"', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'list', 'patterns',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runListPatterns).toHaveBeenCalledWith(expect.objectContaining({
                namespace: 'default',
            }));
        });
    });

    describe('list standards command', () => {
        beforeEach(async () => {
            hubCommandsModule = await import('./command-helpers/hub-commands');
            vi.spyOn(hubCommandsModule, 'runListStandards').mockResolvedValue(undefined);
        });

        it('calls runListStandards with namespace and hub url', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'list', 'standards',
                '--namespace', 'finos',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runListStandards).toHaveBeenCalledWith(expect.objectContaining({
                namespace: 'finos',
                calmHubOptions: expect.objectContaining({ calmHubUrl: 'http://hub' }),
            }));
        });

        it('defaults namespace to "default"', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'list', 'standards',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runListStandards).toHaveBeenCalledWith(expect.objectContaining({
                namespace: 'default',
            }));
        });
    });

    describe('push interface command', () => {
        beforeEach(async () => {
            hubCommandsModule = await import('./command-helpers/hub-commands');
            vi.spyOn(hubCommandsModule, 'runPushInterface').mockResolvedValue(undefined);
        });

        it('calls runPushInterface with file and hub url', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'push', 'interface', 'interface.json',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runPushInterface).toHaveBeenCalledWith(expect.objectContaining({
                file: 'interface.json',
                calmHubOptions: expect.objectContaining({ calmHubUrl: 'http://hub' }),
            }));
        });

        it('passes the change type through for a versioned push', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'push', 'interface', 'interface.json',
                '--change-type', 'major',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runPushInterface).toHaveBeenCalledWith(expect.objectContaining({
                changeType: 'MAJOR',
            }));
        });

        it('defaults the change type to PATCH when not provided', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'push', 'interface', 'interface.json',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runPushInterface).toHaveBeenCalledWith(expect.objectContaining({
                changeType: 'PATCH',
            }));
        });
    });

    describe('pull interface command', () => {
        beforeEach(async () => {
            hubCommandsModule = await import('./command-helpers/hub-commands');
            vi.spyOn(hubCommandsModule, 'runPullInterface').mockResolvedValue(undefined);
        });

        it('calls runPullInterface with namespace, mapping, version and hub url', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'pull', 'interface',
                '--namespace', 'finos',
                '--mapping', 'my-interface',
                '--ver', '1.0.0',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runPullInterface).toHaveBeenCalledWith(expect.objectContaining({
                namespace: 'finos',
                mapping: 'my-interface',
                version: '1.0.0',
                calmHubOptions: expect.objectContaining({ calmHubUrl: 'http://hub' }),
            }));
        });

        it('passes --output when provided', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'pull', 'interface',
                '--namespace', 'finos',
                '--mapping', 'my-interface',
                '--output', 'out.json',
            ]);

            expect(hubCommandsModule.runPullInterface).toHaveBeenCalledWith(expect.objectContaining({
                output: 'out.json',
            }));
        });
    });

    describe('list interfaces command', () => {
        beforeEach(async () => {
            hubCommandsModule = await import('./command-helpers/hub-commands');
            vi.spyOn(hubCommandsModule, 'runListInterfaces').mockResolvedValue(undefined);
        });

        it('calls runListInterfaces with namespace and hub url', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'list', 'interfaces',
                '--namespace', 'finos',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runListInterfaces).toHaveBeenCalledWith(expect.objectContaining({
                namespace: 'finos',
                calmHubOptions: expect.objectContaining({ calmHubUrl: 'http://hub' }),
            }));
        });

        it('defaults namespace to "default"', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'list', 'interfaces',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runListInterfaces).toHaveBeenCalledWith(expect.objectContaining({
                namespace: 'default',
            }));
        });
    });

    describe('push flow command', () => {
        beforeEach(async () => {
            hubCommandsModule = await import('./command-helpers/hub-commands');
            vi.spyOn(hubCommandsModule, 'runPushFlow').mockResolvedValue(undefined);
        });

        it('calls runPushFlow with file, name, description and hub url', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'push', 'flow', 'flow.json',
                '--name', 'Payment Processing',
                '--description', 'End-to-end payment flow',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runPushFlow).toHaveBeenCalledWith(expect.objectContaining({
                file: 'flow.json',
                name: 'Payment Processing',
                description: 'End-to-end payment flow',
                calmHubOptions: expect.objectContaining({ calmHubUrl: 'http://hub' }),
            }));
        });

        it('passes the change type and --fail-if-modified through', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'push', 'flow', 'flow.json',
                '--change-type', 'minor',
                '--fail-if-modified',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runPushFlow).toHaveBeenCalledWith(expect.objectContaining({
                changeType: 'MINOR',
                failIfModified: true,
            }));
        });

        it('defaults the change type to PATCH when not provided', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'push', 'flow', 'flow.json',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runPushFlow).toHaveBeenCalledWith(expect.objectContaining({
                changeType: 'PATCH',
            }));
        });
    });

    describe('pull flow command', () => {
        beforeEach(async () => {
            hubCommandsModule = await import('./command-helpers/hub-commands');
            vi.spyOn(hubCommandsModule, 'runPullFlow').mockResolvedValue(undefined);
        });

        it('calls runPullFlow with namespace, mapping, version and hub url', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'pull', 'flow',
                '--namespace', 'finos',
                '--mapping', 'my-flow',
                '--ver', '1.0.0',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runPullFlow).toHaveBeenCalledWith(expect.objectContaining({
                namespace: 'finos',
                mapping: 'my-flow',
                version: '1.0.0',
                calmHubOptions: expect.objectContaining({ calmHubUrl: 'http://hub' }),
            }));
        });

        it('passes --output when provided', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'pull', 'flow',
                '--namespace', 'finos',
                '--mapping', 'my-flow',
                '--output', 'out.json',
            ]);

            expect(hubCommandsModule.runPullFlow).toHaveBeenCalledWith(expect.objectContaining({
                output: 'out.json',
            }));
        });
    });

    describe('list flows command', () => {
        beforeEach(async () => {
            hubCommandsModule = await import('./command-helpers/hub-commands');
            vi.spyOn(hubCommandsModule, 'runListFlows').mockResolvedValue(undefined);
        });

        it('calls runListFlows with namespace and hub url', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'list', 'flows',
                '--namespace', 'finos',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runListFlows).toHaveBeenCalledWith(expect.objectContaining({
                namespace: 'finos',
                calmHubOptions: expect.objectContaining({ calmHubUrl: 'http://hub' }),
            }));
        });

        it('defaults namespace to "default"', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'list', 'flows',
                '--calm-hub-url', 'http://hub',
            ]);

            expect(hubCommandsModule.runListFlows).toHaveBeenCalledWith(expect.objectContaining({
                namespace: 'default',
            }));
        });
    });

    describe('init-config command', () => {
        it('saves all supported authentication options', async () => {
            const saveCliConfig = vi.spyOn(cliConfigModule, 'saveCliConfig').mockResolvedValue(undefined);

            await program.parseAsync([
                'node', 'cli.js', 'init-config',
                '--calm-hub-url', 'https://calmhub.example.com',
                '--allowed-remote-hosts', 'schemas.example.com, calm.finos.org',
                '--auth-plugin-path', '~/plugins/auth-plugin.js',
                '--direct-url-auth-module', '~/plugins/direct-url-auth.js',
                '--direct-url-auth-config-path', '~/plugins/direct-url-auth.config.json',
                '--direct-url-auth-authenticated-hosts', 'protected.example.com, secure.example.com',
            ]);

            expect(saveCliConfig).toHaveBeenCalledWith({
                calmHubUrl: 'https://calmhub.example.com',
                allowedRemoteHosts: ['schemas.example.com', 'calm.finos.org'],
                authPluginPath: '~/plugins/auth-plugin.js',
                directUrlAuthModule: '~/plugins/direct-url-auth.js',
                directUrlAuthConfigPath: '~/plugins/direct-url-auth.config.json',
                directUrlAuthAuthenticatedHosts: ['protected.example.com', 'secure.example.com'],
            });
        });

        it('saves a relative direct URL auth module path unchanged', async () => {
            const saveCliConfig = vi.spyOn(cliConfigModule, 'saveCliConfig').mockResolvedValue(undefined);

            await program.parseAsync([
                'node', 'cli.js', 'init-config',
                '--direct-url-auth-module', './dist/direct-url-auth.js',
                '--direct-url-auth-authenticated-hosts', 'protected.example.com',
            ]);

            expect(saveCliConfig).toHaveBeenCalledWith({
                directUrlAuthModule: './dist/direct-url-auth.js',
                directUrlAuthAuthenticatedHosts: ['protected.example.com'],
            });
        });

        it('preserves existing values and deduplicates authenticated hosts', async () => {
            vi.mocked(cliConfigModule.loadCliConfig).mockResolvedValue({
                calmHubUrl: 'https://existing.example.com',
                authPluginPath: '/existing/auth-plugin.js',
                directUrlAuthModule: '/existing/direct-url-auth.js',
                directUrlAuthAuthenticatedHosts: ['protected.example.com'],
            });
            const saveCliConfig = vi.spyOn(cliConfigModule, 'saveCliConfig').mockResolvedValue(undefined);

            await program.parseAsync([
                'node', 'cli.js', 'init-config',
                '--direct-url-auth-authenticated-hosts', ' protected.example.com, secure.example.com, ',
            ]);

            expect(saveCliConfig).toHaveBeenCalledWith({
                calmHubUrl: 'https://existing.example.com',
                authPluginPath: '/existing/auth-plugin.js',
                directUrlAuthModule: '/existing/direct-url-auth.js',
                directUrlAuthAuthenticatedHosts: ['protected.example.com', 'secure.example.com'],
            });
        });

        it('replaces scalar values when they are supplied', async () => {
            vi.mocked(cliConfigModule.loadCliConfig).mockResolvedValue({
                authPluginPath: '/old/auth-plugin.js',
                directUrlAuthModule: '/old/direct-url-auth.js',
                directUrlAuthConfigPath: '/old/config.json',
                directUrlAuthAuthenticatedHosts: ['protected.example.com'],
            });
            const saveCliConfig = vi.spyOn(cliConfigModule, 'saveCliConfig').mockResolvedValue(undefined);

            await program.parseAsync([
                'node', 'cli.js', 'init-config',
                '--auth-plugin-path', '/new/auth-plugin.js',
                '--direct-url-auth-module', '/new/direct-url-auth.js',
                '--direct-url-auth-config-path', '/new/config.json',
            ]);

            expect(saveCliConfig).toHaveBeenCalledWith({
                authPluginPath: '/new/auth-plugin.js',
                directUrlAuthModule: '/new/direct-url-auth.js',
                directUrlAuthConfigPath: '/new/config.json',
                directUrlAuthAuthenticatedHosts: ['protected.example.com'],
            });
        });

        it('fails when --direct-url-auth-module is set without --direct-url-authenticated-hosts', async () => {
            const saveCliConfig = vi.spyOn(cliConfigModule, 'saveCliConfig').mockResolvedValue(undefined);

            await expect(program.parseAsync([
                'node', 'cli.js', 'init-config',
                '--direct-url-auth-module', './dist/direct-url-auth.js',
            ])).rejects.toThrow(/directUrlAuth\.authenticatedHosts must be a non-empty array/);

            expect(saveCliConfig).not.toHaveBeenCalled();
        });

        it('fails when --direct-url-auth-authenticated-hosts is set without --direct-url-auth-module', async () => {
            const saveCliConfig = vi.spyOn(cliConfigModule, 'saveCliConfig').mockResolvedValue(undefined);

            await expect(program.parseAsync([
                'node', 'cli.js', 'init-config',
                '--direct-url-auth-authenticated-hosts', 'protected.example.com',
            ])).rejects.toThrow(/directUrlAuth\.module must be a non-empty string/);

            expect(saveCliConfig).not.toHaveBeenCalled();
        });
    });

    describe('hub extensions commands', () => {
        beforeEach(async () => {
            hubCommandsModule = await import('./command-helpers/hub-commands');
            vi.spyOn(hubCommandsModule, 'runListExtensions').mockResolvedValue(undefined);
            vi.spyOn(hubCommandsModule, 'runDescribeExtension').mockResolvedValue(undefined);
            vi.spyOn(hubCommandsModule, 'runExtensionCommand').mockResolvedValue(undefined);
        });

        it('calls runListExtensions with the hub url and format', async () => {
            await program.parseAsync(['node', 'cli.js', 'hub', 'extensions', 'list', '-c', 'http://hub', '-f', 'pretty']);

            expect(hubCommandsModule.runListExtensions).toHaveBeenCalledWith({
                calmHubOptions: { calmHubUrl: 'http://hub' }, format: 'pretty',
            });
        });

        it('calls runDescribeExtension without a command', async () => {
            await program.parseAsync(['node', 'cli.js', 'hub', 'extensions', 'describe', 'example']);

            expect(hubCommandsModule.runDescribeExtension).toHaveBeenCalledWith({
                calmHubOptions: { calmHubUrl: undefined }, id: 'example', command: undefined, format: 'json',
            });
        });

        it('calls runDescribeExtension with a command', async () => {
            await program.parseAsync(['node', 'cli.js', 'hub', 'extensions', 'describe', 'example', 'list-services']);

            expect(hubCommandsModule.runDescribeExtension).toHaveBeenCalledWith(expect.objectContaining({
                id: 'example', command: 'list-services',
            }));
        });

        it('calls runExtensionCommand with the input and every --arg', async () => {
            await program.parseAsync([
                'node', 'cli.js', 'hub', 'ext', 'example', 'add-service',
                '--input', '-', '--arg', 'namespace=finos', '--arg', 'name=a=b', '--timeout', '90', '-c', 'http://hub',
            ]);

            expect(hubCommandsModule.runExtensionCommand).toHaveBeenCalledWith({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                id: 'example',
                command: 'add-service',
                input: '-',
                args: ['namespace=finos', 'name=a=b'],
                timeout: '90',
                format: 'json',
            });
        });

        it('passes no args when --arg is not given', async () => {
            await program.parseAsync(['node', 'cli.js', 'hub', 'ext', 'example', 'list-services']);

            expect(hubCommandsModule.runExtensionCommand).toHaveBeenCalledWith(expect.objectContaining({ input: undefined, args: undefined }));
        });

        it('prints help for ext without a CALM Hub', async () => {
            let help = '';
            const ext = program.commands.find(c => c.name() === 'hub')!.commands.find(c => c.name() === 'ext')!;
            ext.exitOverride().configureOutput({ writeOut: (text) => { help += text; } });

            await expect(program.parseAsync(['node', 'cli.js', 'hub', 'ext', '--help'])).rejects.toMatchObject({ code: 'commander.helpDisplayed' });

            expect(help).toContain('--input <file>');
            expect(help).toContain('--arg <key=value>');
            expect(help).toContain('--timeout <seconds>');
            expect(cliConfigModule.loadCliConfig).not.toHaveBeenCalled();
            expect(hubCommandsModule.runExtensionCommand).not.toHaveBeenCalled();
        });

        it('keeps extension commands out of the built-in hub command names', () => {
            const hub = program.commands.find(c => c.name() === 'hub')!;

            expect(hub.commands.map(c => c.name()).sort()).toEqual(['create', 'ext', 'extensions', 'list', 'pull', 'push', 'whoami']);
        });
    });

});
