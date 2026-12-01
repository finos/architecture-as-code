import { Command } from 'commander';
import { Mock } from 'vitest';
import { getFormattedOutput, validate, ValidationOutcome, validationEnrichmentTest, ChainReferenceResolver, CalmReferenceResolver } from '@finos/calm-shared';
import { mkdirp } from 'mkdirp';
import { writeFileSync } from 'fs';
import { mkdtemp, rm, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';
import { runValidate, writeOutputFile, checkValidateOptions, exitBasedOffOfValidationOutcome, ValidateOptions } from './validate';


const dummyArch = { dummy: 'arch' };
const dummyPattern = { dummy: 'pattern' };
const dummyArchOfAPattern = { '$schema': 'pattern.json', dummy: 'arch' };
const dummyArchOfCalmSchema = { '$schema': 'calm-schema.json', dummy: 'arch' };
const dummyCalmSchema = { '$id': 'calm-schema.json', dummy: 'calm schema' };
const dummyTimeline = { '$schema': 'calm-timeline-schema.json', dummy: 'timeline' };
const dummyCalmTimelineSchema = { '$id': 'calm-timeline-schema.json', dummy: 'calm timeline schema' };

const mocks = vi.hoisted(() => ({
    validate: vi.fn(),
    getFormattedOutput: vi.fn(),
    loggerError: vi.fn(),
    loggerDebug: vi.fn(),
    initLogger: vi.fn(function () { return { error: mocks.loggerError, debug: mocks.loggerDebug }; }),
    processExit: vi.fn(),
    mkdirpSync: vi.fn(),
    writeFileSync: vi.fn(),
    parseDocumentLoaderConfig: vi.fn(),
    findWorkspaceManifestPath: vi.fn<() => string | null>(() => null),
    buildDocumentLoader: vi.fn(function () { return {
        loadMissingDocument: mocks.loadMissingDocument
    }; }),
    loadSchemas: vi.fn(),
    getSchema: vi.fn(),
    loadMissingDocument: vi.fn()
}));

vi.mock('@finos/calm-shared', async () => ({
    ...(await vi.importActual('@finos/calm-shared')),
    validate: mocks.validate,
    getFormattedOutput: mocks.getFormattedOutput,
    initLogger: mocks.initLogger,
    loadSchemas: mocks.loadSchemas,
    buildDocumentLoader: mocks.buildDocumentLoader
}));

vi.mock('mkdirp', () => ({
    mkdirp: { sync: mocks.mkdirpSync },
}));

vi.mock('fs', async () => ({
    ...(await vi.importActual('fs')),
    writeFileSync: mocks.writeFileSync,
}));

vi.mock('../document-loader-config', () => ({
    parseDocumentLoaderConfig: mocks.parseDocumentLoaderConfig,
}));

vi.mock('../workspace-resolver', () => ({
    findWorkspaceManifestPath: mocks.findWorkspaceManifestPath,
}));

vi.mock('../cli', async () => ({
    ...(await vi.importActual('../cli')),
    buildSchemaDirectory: vi.fn(function () { return {
        loadSchemas: mocks.loadSchemas,
        getSchema: mocks.getSchema,
        loadDocument: mocks.loadMissingDocument
    }; }),
}));

describe('runValidate', () => {
    const fakeOutcome = { valid: true };

    beforeEach(() => {
        vi.resetAllMocks();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        process.exit = mocks.processExit as any;

        mocks.findWorkspaceManifestPath.mockReturnValue(null);
        mocks.parseDocumentLoaderConfig.mockResolvedValue({});
        // Inline mock for loadMissingDocument
        mocks.loadMissingDocument.mockImplementation(function (filePath: string, _: string) {
            if (filePath.endsWith('arch.json')) return Promise.resolve(dummyArch);
            if (filePath.endsWith('arch-of-pattern.json')) return Promise.resolve(dummyArchOfAPattern);
            if (filePath.endsWith('arch-of-calm.json')) return Promise.resolve(dummyArchOfCalmSchema);
            if (filePath.endsWith('pattern.json')) return Promise.resolve(dummyPattern);
            if (filePath.endsWith('timeline.json')) return Promise.resolve(dummyTimeline);
            return Promise.resolve();
        });
        mocks.getSchema.mockImplementation(function (schemaId: string) {
            // Handle both relative and resolved absolute paths
            if (schemaId === 'calm-schema.json' || schemaId.endsWith('calm-schema.json')) return dummyCalmSchema;
            if (schemaId === 'calm-timeline-schema.json' || schemaId.endsWith('calm-timeline-schema.json')) return dummyCalmTimelineSchema;
            throw new Error(`Schema ${schemaId} not found`);
        });
        (validate as Mock).mockResolvedValue(fakeOutcome);
        (getFormattedOutput as Mock).mockReturnValue('formatted output');
    });

    it('should process validation successfully with both architecture and pattern', async () => {
        const options: ValidateOptions = {
            architecturePath: 'arch.json',
            patternPath: 'pattern.json',
            schemaDirectory: 'schemas',
            verbose: true,
            outputFormat: 'json',
            outputPath: 'out.json',
            strict: false,
        };


        await runValidate(options);

        expect(mocks.loadSchemas).toHaveBeenCalled();
        expect(mocks.loadMissingDocument).toHaveBeenCalledWith(path.resolve('arch.json'), 'architecture');
        expect(mocks.loadMissingDocument).toHaveBeenCalledWith(path.resolve('pattern.json'), 'pattern');
        expect(validate).toHaveBeenCalledWith(dummyArch, dummyPattern, undefined, expect.anything(), true, undefined);
        expect(getFormattedOutput).toHaveBeenCalledWith(fakeOutcome, 'json', expect.anything());
        expect(mocks.processExit).toHaveBeenCalledWith(0);

        expect(mkdirp.sync).toHaveBeenCalledWith(path.dirname('out.json'));
        expect(writeFileSync).toHaveBeenCalledWith('out.json', 'formatted output');
    });

    it('should forward schemaDirectory to parseDocumentLoaderConfig', async () => {
        const options: ValidateOptions = {
            architecturePath: 'arch.json',
            patternPath: 'pattern.json',
            schemaDirectory: 'custom-schemas',
            verbose: false,
            outputFormat: 'json',
            outputPath: 'out.json',
            strict: false,
        };

        await runValidate(options);

        expect(mocks.parseDocumentLoaderConfig).toHaveBeenCalledWith(
            expect.objectContaining({ schemaDirectory: 'custom-schemas' }),
            expect.any(Map),
            expect.any(String)
        );
    });

    it('should resolve the architecture path against the working directory, not the pattern folder', async () => {
        const options: ValidateOptions = {
            architecturePath: 'arch.json',
            patternPath: 'patterns/pattern.json',
            schemaDirectory: 'schemas',
            verbose: true,
            outputFormat: 'json',
            outputPath: 'out.json',
            strict: false,
        };

        await runValidate(options);

        expect(mocks.loadMissingDocument).toHaveBeenCalledWith(path.resolve('arch.json'), 'architecture');
        expect(mocks.loadMissingDocument).toHaveBeenCalledWith(path.resolve('patterns/pattern.json'), 'pattern');
        expect(mocks.parseDocumentLoaderConfig).toHaveBeenCalledWith(options, expect.any(Map), path.resolve('patterns'));
    });

    it('should resolve workspace-tracked document ids before falling back to the working directory', async () => {
        const bundleDir = await mkdtemp(path.join(os.tmpdir(), 'calm-validate-ws-'));
        try {
            const trackedArchPath = path.join(bundleDir, 'tracked-arch.json');
            const trackedPatternPath = path.join(bundleDir, 'patterns', 'tracked-pattern.json');
            await writeFile(
                path.join(bundleDir, 'workspace-manifest.json'),
                JSON.stringify({
                    'my-arch': { path: trackedArchPath, type: 'architecture' },
                    'my-pattern': { path: trackedPatternPath, type: 'pattern' }
                })
            );
            mocks.findWorkspaceManifestPath.mockReturnValue(bundleDir);

            const options: ValidateOptions = {
                architecturePath: 'my-arch',
                patternPath: 'my-pattern',
                schemaDirectory: 'schemas',
                verbose: true,
                outputFormat: 'json',
                outputPath: 'out.json',
                strict: false,
            };

            await runValidate(options);

            expect(mocks.loadMissingDocument).toHaveBeenCalledWith(trackedArchPath, 'architecture');
            expect(mocks.loadMissingDocument).toHaveBeenCalledWith(trackedPatternPath, 'pattern');
            expect(mocks.parseDocumentLoaderConfig).toHaveBeenCalledWith(options, expect.any(Map), path.dirname(trackedPatternPath));
            expect(validate).toHaveBeenCalledWith(dummyArch, dummyPattern, undefined, expect.anything(), true, undefined);
            expect(mocks.processExit).toHaveBeenCalledWith(0);
        } finally {
            await rm(bundleDir, { recursive: true, force: true });
        }
    });

    it('should process validation successfully with architecture only', async () => {
        const options: ValidateOptions = {
            architecturePath: 'arch.json',
            patternPath: undefined,
            schemaDirectory: 'schemas',
            verbose: true,
            outputFormat: 'json',
            outputPath: 'out.json',
            strict: false,
        };


        await runValidate(options);

        expect(mocks.loadSchemas).toHaveBeenCalled();
        expect(mocks.loadMissingDocument).toHaveBeenCalledWith(path.resolve('arch.json'), 'architecture');
        expect(validate).toHaveBeenCalledWith(dummyArch, undefined, undefined, expect.anything(), true, undefined);
        expect(getFormattedOutput).toHaveBeenCalledWith(fakeOutcome, 'json', expect.anything());
        expect(mocks.processExit).toHaveBeenCalledWith(0);

        expect(mkdirp.sync).toHaveBeenCalledWith(path.dirname('out.json'));
        expect(writeFileSync).toHaveBeenCalledWith('out.json', 'formatted output');
    });

    it('should process validation successfully with architecture only and architecture has a pattern', async () => {
        const options: ValidateOptions = {
            architecturePath: 'arch-of-pattern.json',
            patternPath: undefined,
            schemaDirectory: 'schemas',
            verbose: true,
            outputFormat: 'json',
            outputPath: 'out.json',
            strict: false,
        };


        await runValidate(options);

        expect(mocks.loadSchemas).toHaveBeenCalled();
        // $schema reference is resolved to absolute path relative to architecture file
        const resolvedPatternPath = path.resolve(process.cwd(), 'pattern.json');
        expect(mocks.getSchema).toHaveBeenCalledWith(resolvedPatternPath);
        expect(mocks.loadMissingDocument).toHaveBeenCalledWith(path.resolve('arch-of-pattern.json'), 'architecture');
        expect(mocks.loadMissingDocument).toHaveBeenCalledWith(resolvedPatternPath, 'pattern');
        expect(validate).toHaveBeenCalledWith(dummyArchOfAPattern, dummyPattern, undefined, expect.anything(), true, undefined);
        expect(getFormattedOutput).toHaveBeenCalledWith(fakeOutcome, 'json', expect.anything());
        expect(mocks.processExit).toHaveBeenCalledWith(0);

        expect(mkdirp.sync).toHaveBeenCalledWith(path.dirname('out.json'));
        expect(writeFileSync).toHaveBeenCalledWith('out.json', 'formatted output');
    });

    it('should process validation successfully with architecture only and architecture references CALM schema', async () => {
        const options: ValidateOptions = {
            architecturePath: 'arch-of-calm.json',
            patternPath: undefined,
            schemaDirectory: 'schemas',
            verbose: true,
            outputFormat: 'json',
            outputPath: 'out.json',
            strict: false,
        };


        await runValidate(options);

        expect(mocks.loadSchemas).toHaveBeenCalled();
        // $schema reference is resolved to absolute path relative to architecture file
        const resolvedSchemaPath = path.resolve(process.cwd(), 'calm-schema.json');
        expect(mocks.getSchema).toHaveBeenCalledWith(resolvedSchemaPath);
        expect(mocks.loadMissingDocument).toHaveBeenCalledWith(path.resolve('arch-of-calm.json'), 'architecture');
        expect(mocks.loadMissingDocument).toHaveBeenCalledOnce();
        expect(validate).toHaveBeenCalledWith(dummyArchOfCalmSchema, dummyCalmSchema, undefined, expect.anything(), true, undefined);
        expect(getFormattedOutput).toHaveBeenCalledWith(fakeOutcome, 'json', expect.anything());
        expect(mocks.processExit).toHaveBeenCalledWith(0);

        expect(mkdirp.sync).toHaveBeenCalledWith(path.dirname('out.json'));
        expect(writeFileSync).toHaveBeenCalledWith('out.json', 'formatted output');
    });

    it('should process validation successfully with pattern only', async () => {
        const options: ValidateOptions = {
            architecturePath: undefined,
            patternPath: 'pattern.json',
            schemaDirectory: 'schemas',
            verbose: true,
            outputFormat: 'json',
            outputPath: 'out.json',
            strict: false,
        };


        await runValidate(options);

        expect(mocks.loadSchemas).toHaveBeenCalled();
        expect(mocks.loadMissingDocument).toHaveBeenCalledWith(path.resolve('pattern.json'), 'pattern');
        expect(validate).toHaveBeenCalledWith(undefined, dummyPattern, undefined, expect.anything(), true, undefined);
        expect(getFormattedOutput).toHaveBeenCalledWith(fakeOutcome, 'json', expect.anything());
        expect(mocks.processExit).toHaveBeenCalledWith(0);

        expect(mkdirp.sync).toHaveBeenCalledWith(path.dirname('out.json'));
        expect(writeFileSync).toHaveBeenCalledWith('out.json', 'formatted output');
    });

    it('should process validation successfully with timeline', async () => {
        const options: ValidateOptions = {
            architecturePath: undefined,
            patternPath: undefined,
            timelinePath: 'timeline.json',
            schemaDirectory: 'schemas',
            verbose: true,
            outputFormat: 'json',
            outputPath: 'out.json',
            strict: false,
        };


        await runValidate(options);

        expect(mocks.loadSchemas).toHaveBeenCalled();
        // $schema reference is resolved to absolute path relative to architecture file
        const resolvedSchemaPath = path.resolve(process.cwd(), 'calm-timeline-schema.json');
        expect(mocks.getSchema).toHaveBeenCalledWith(resolvedSchemaPath);
        expect(mocks.loadMissingDocument).toHaveBeenCalledWith(path.resolve('timeline.json'), 'timeline');
        expect(validate).toHaveBeenCalledWith(undefined, dummyCalmTimelineSchema, dummyTimeline, expect.anything(), true, undefined);
        expect(getFormattedOutput).toHaveBeenCalledWith(fakeOutcome, 'json', expect.anything());
        expect(mocks.processExit).toHaveBeenCalledWith(0);

        expect(mkdirp.sync).toHaveBeenCalledWith(path.dirname('out.json'));
        expect(writeFileSync).toHaveBeenCalledWith('out.json', 'formatted output');
    });

    it('should pass CURIE resolver chain when calmHubUrl and assetsPath are provided', async () => {
        const options: ValidateOptions = {
            architecturePath: 'arch.json',
            patternPath: 'pattern.json',
            schemaDirectory: 'schemas',
            calmHubUrl: 'https://hub.example.com',
            assetsPath: '/tmp/assets',
            verbose: false,
            outputFormat: 'json',
            outputPath: 'out.json',
            strict: false,
        };

        await runValidate(options);

        const resolverArg = (validate as Mock).mock.calls[0][5];
        expect(resolverArg).toBeInstanceOf(ChainReferenceResolver);
        expect(resolverArg.canResolve('https://example.com/doc.json')).toBe(false);
    });

    it('should pass undefined CURIE resolver when neither calmHubUrl nor assetsPath is set', async () => {
        const options: ValidateOptions = {
            architecturePath: 'arch.json',
            patternPath: 'pattern.json',
            schemaDirectory: 'schemas',
            verbose: false,
            outputFormat: 'json',
            outputPath: 'out.json',
            strict: false,
        };

        await runValidate(options);

        const resolverArg = (validate as Mock).mock.calls[0][5];
        expect(resolverArg).toBeUndefined();
    });

    it('should use SchemaDirectoryReferenceResolver as Hub delegate for CURIE resolution', async () => {
        const hubDocument = { id: 'from-hub' };
        mocks.loadMissingDocument.mockImplementation(function (id: string, _: string) {
            if (id.endsWith('arch.json')) return Promise.resolve(dummyArch);
            if (id.endsWith('pattern.json')) return Promise.resolve(dummyPattern);
            return Promise.resolve(hubDocument);
        });

        let resolvedValue: unknown;
        (validate as Mock).mockImplementation(async function (_a: unknown, _p: unknown, _t: unknown, _sd: unknown, _v: boolean, resolver?: CalmReferenceResolver) {
            if (resolver) {
                resolvedValue = await resolver.resolve('finos:architectures:my-arch@1.0.0');
            }
            return fakeOutcome;
        });

        const options: ValidateOptions = {
            architecturePath: 'arch.json',
            patternPath: 'pattern.json',
            schemaDirectory: 'schemas',
            calmHubUrl: 'https://hub.example.com',
            verbose: false,
            outputFormat: 'json',
            outputPath: 'out.json',
            strict: false,
        };

        await runValidate(options);

        expect(resolvedValue).toEqual(hubDocument);
        expect(mocks.loadMissingDocument).toHaveBeenCalledWith(
            'https://hub.example.com/calm/namespaces/finos/architectures/my-arch/versions/1.0.0',
            'architecture'
        );
    });

    it('should exit 1 when neither architecture, pattern, nor timeline is resolved', async () => {
        await runValidate({
            architecturePath: undefined,
            patternPath: undefined,
            timelinePath: undefined,
            schemaDirectory: 'schemas',
            verbose: false,
            outputFormat: 'json',
            outputPath: '',
            strict: false,
        });

        expect(mocks.processExit).toHaveBeenCalledWith(1);
    });

    it('should call process.exit(1) when an error occurs', async () => {
        const options: ValidateOptions = {
            architecturePath: 'arch.json',
            patternPath: 'pattern.json',
            schemaDirectory: 'schemas',
            verbose: true,
            outputFormat: 'json',
            outputPath: 'out.json',
            strict: false,
        };

        mocks.parseDocumentLoaderConfig.mockResolvedValue({});
        mocks.buildDocumentLoader.mockReturnValue({
            loadMissingDocument: vi.fn(function (filePath: string) {
                if (filePath.endsWith('arch.json')) return dummyArch;
                if (filePath.endsWith('pattern.json')) return dummyPattern;
                return undefined;
            })
        });

        const error = new Error('Validation failed');
        (validate as Mock).mockRejectedValue(error);

        await runValidate(options);
        expect(mocks.processExit).toHaveBeenCalledWith(1);
    });

    it('should log nested causes when verbose mode is enabled', async () => {
        const options: ValidateOptions = {
            architecturePath: 'arch.json',
            patternPath: 'pattern.json',
            schemaDirectory: 'schemas',
            verbose: true,
            outputFormat: 'json',
            outputPath: 'out.json',
            strict: false,
        };

        const rootCause = new Error('token request failed');
        const error = new Error('Direct URL authentication failed');
        error.cause = rootCause;
        (validate as Mock).mockRejectedValue(error);

        await runValidate(options);

        expect(mocks.loggerError).toHaveBeenCalledWith('An error occurred while validating: Direct URL authentication failed');
        expect(mocks.loggerError).toHaveBeenCalledWith('Cause: token request failed');
    });

    it('should not log nested causes when verbose mode is disabled', async () => {
        const options: ValidateOptions = {
            architecturePath: 'arch.json',
            patternPath: 'pattern.json',
            schemaDirectory: 'schemas',
            verbose: false,
            outputFormat: 'json',
            outputPath: 'out.json',
            strict: false,
        };

        const rootCause = new Error('token request failed');
        const error = new Error('Direct URL authentication failed');
        error.cause = rootCause;
        (validate as Mock).mockRejectedValue(error);

        await runValidate(options);

        expect(mocks.loggerError).toHaveBeenCalledWith('An error occurred while validating: Direct URL authentication failed');
        expect(mocks.loggerError).not.toHaveBeenCalledWith('Cause: token request failed');
    });
});

describe('exitBasedOffOfValidationOutcome', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        process.exit = mocks.processExit as any;
    });

    it('exits 1 when there are errors', () => {
        exitBasedOffOfValidationOutcome(new ValidationOutcome([], [], true, false), false);
        expect(mocks.processExit).toHaveBeenCalledWith(1);
    });

    it('exits 0 on warnings when failOnWarnings is false', () => {
        exitBasedOffOfValidationOutcome(new ValidationOutcome([], [], false, true), false);
        expect(mocks.processExit).toHaveBeenCalledWith(0);
    });

    it('exits 1 on warnings when failOnWarnings is true', () => {
        exitBasedOffOfValidationOutcome(new ValidationOutcome([], [], false, true), true);
        expect(mocks.processExit).toHaveBeenCalledWith(1);
    });

    it('exits 0 when there are no errors or warnings', () => {
        exitBasedOffOfValidationOutcome(new ValidationOutcome([], [], false, false), true);
        expect(mocks.processExit).toHaveBeenCalledWith(0);
    });
});

describe('writeOutputFile', () => {
    beforeEach(() => {
        vi.resetAllMocks();
    });

    it('should write output to file if output is provided', () => {
        const output = 'dir/out.txt';
        const content = 'some content';
        writeOutputFile(output, content);
        expect(mkdirp.sync).toHaveBeenCalledWith(path.dirname(output));
        expect(writeFileSync).toHaveBeenCalledWith(output, content);
    });

    it('should write output to stdout if no output is provided', () => {
        const content = 'stdout content';
        const stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation(function () { return true; });
        writeOutputFile('', content);
        expect(stdoutSpy).toHaveBeenCalledWith(content);
        stdoutSpy.mockRestore();
    });
});


describe('checkValidateOptions', () => {
    it('should call program.error if neither pattern, architecture nor timeline is provided', () => {
        const program = new Command();
        const errorSpy = vi.spyOn(program, 'error').mockImplementation(function (msg: string) { throw new Error(msg); });
        const options = {};
        expect(() => checkValidateOptions(program, options, '-p, --pattern <file>',
            '-a, --architecture <file>', '--timeline <file>')).toThrow(/one of the required options/);
        errorSpy.mockRestore();
    });

    it('should not call program.error if a pattern is provided', () => {
        const program = new Command();
        const errorSpy = vi.spyOn(program, 'error').mockImplementation(function (msg: string) { throw new Error(msg); });
        const options = { pattern: 'pattern.json' };
        expect(() => checkValidateOptions(program, options, '-p, --pattern <file>',
            '-a, --architecture <file>', '--timeline <file>')).not.toThrow();
        errorSpy.mockRestore();
    });

    it('should not call program.error if an architecture is provided', () => {
        const program = new Command();
        const errorSpy = vi.spyOn(program, 'error').mockImplementation(function (msg: string) { throw new Error(msg); });
        const options = { architecture: 'arch.json' };
        expect(() => checkValidateOptions(program, options, '-p, --pattern <file>',
            '-a, --architecture <file>', '--timeline <file>')).not.toThrow();
        errorSpy.mockRestore();
    });

    it('should call program.error if pattern and timeline are provided', () => {
        const program = new Command();
        const errorSpy = vi.spyOn(program, 'error').mockImplementation(function (msg: string) { throw new Error(msg); });
        const options = { pattern: 'pattern.json', timeline: 'timeline.json' };
        expect(() => checkValidateOptions(program, options, '-p, --pattern <file>',
            '-a, --architecture <file>', '--timeline <file>')).toThrow(/cannot be used with either of the options/);
        errorSpy.mockRestore();
    });

    it('should call program.error if architecture and timeline are provided', () => {
        const program = new Command();
        const errorSpy = vi.spyOn(program, 'error').mockImplementation(function (msg: string) { throw new Error(msg); });
        const options = { architecture: 'arch.json', timeline: 'timeline.json' };
        expect(() => checkValidateOptions(program, options, '-p, --pattern <file>',
            '-a, --architecture <file>', '--timeline <file>')).toThrow(/cannot be used with either of the options/);
        errorSpy.mockRestore();
    });

    it('should not call program.error if an timeline is provided', () => {
        const program = new Command();
        const errorSpy = vi.spyOn(program, 'error').mockImplementation(function (msg: string) { throw new Error(msg); });
        const options = { timeline: 'timeline.json' };
        expect(() => checkValidateOptions(program, options, '-p, --pattern <file>',
            '-a, --architecture <file>', '--timeline <file>')).not.toThrow();
        errorSpy.mockRestore();
    });
});


describe('rewritePathWithIds', () => {
    const { rewritePathWithIds } = validationEnrichmentTest;

    const document = {
        nodes: [
            {
                'unique-id': 'api-producer',
                interfaces: [
                    {
                        'unique-id': 'producer-ingress',
                        port: 8080
                    },
                    {
                        'unique-id': 'http-config',
                        config: {
                            targets: [
                                { 'unique-id': 'target-a', url: 'a' },
                                { url: 'b' }
                            ]
                        }
                    }
                ]
            },
            {
                interfaces: [
                    {
                        port: 9090
                    }
                ]
            }
        ],
        meta: { id: 'root' }
    } as const;

    it('rewrites simple object paths unchanged', () => {
        expect(rewritePathWithIds('/meta/id', document)).toBe('/meta/id');
    });

    it('uses array unique-ids when present', () => {
        expect(rewritePathWithIds('/nodes/0/interfaces/0/port', document))
            .toBe('/nodes/api-producer/interfaces/producer-ingress/port');
    });

    it('falls back to array index when no unique-id is present', () => {
        expect(rewritePathWithIds('/nodes/1/interfaces/0/port', document))
            .toBe('/nodes/1/interfaces/0/port');
    });

    it('handles nested array segments combining ids and indexes', () => {
        expect(rewritePathWithIds('/nodes/0/interfaces/1/config/targets/1/url', document))
            .toBe('/nodes/api-producer/interfaces/http-config/config/targets/1/url');
    });

    it('returns undefined when pointer path is empty or data missing', () => {
        expect(rewritePathWithIds('', document)).toBeUndefined();
        expect(rewritePathWithIds('/anything', undefined)).toBeUndefined();
    });
});
