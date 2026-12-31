import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs/promises';
import * as cliConfig from '../cli-config';
import * as hubOutput from './hub-output';
import { runCreateNamespace, runListArchitectures, runListNamespaces, runWhoami, runCreateMyNamespace,
    runPullArchitecture, runPushArchitecture,  printPushResult,
    resolveCalmHubOptions,
    runCreateDomain, runListDomains, runListControls,
    runPushControlRequirement, runPullControlRequirement, runPushControlConfiguration, runPullControlConfiguration,
    printIdCreateResult,
    runListControlConfigurations,
    runPushInterface, runPullInterface, runListInterfaces,
    runPushFlow, runPullFlow, runListFlows,
    runPushTimeline, runPullTimeline, runListTimelines,
    runListExtensions, runDescribeExtension, runExtensionCommand,
    runPushConvention, runPullConvention, runListConventions } from './hub-commands';
import { mkdtempSync, rmSync, symlinkSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { Readable } from 'stream';

// We stub the @finos/calm-shared HTTP client so no real HTTP is made, but keep the
// real (pure) document-id-utils helpers that orchestratePush relies on.
vi.mock('@finos/calm-shared', async () => {
    const actual = await vi.importActual<typeof import('@finos/calm-shared')>('@finos/calm-shared');
    const mockClient = {
        createNamespace: vi.fn(),
        getPersonalNamespace: vi.fn(),
        createPersonalNamespace: vi.fn(),
        listNamespaces: vi.fn(),
        // type-scoped mapping list used by runListMappedResources (architectures/patterns/standards)
        getNamespaceMappings: vi.fn(),
        // mapping-based push/pull primitives used by orchestratePush/pullDocument
        getMappedResourceVersions: vi.fn(),
        createMappedResourceVersion: vi.fn(),
        getMappedResourceLatestVersion: vi.fn(),
        getMappedResourceByVersion: vi.fn(),
        createDomain: vi.fn(),
        listDomains: vi.fn(),
        listControls: vi.fn(),
        listControlConfigurations: vi.fn(),
        getControlRequirementVersions: vi.fn(),
        getControlRequirementVersion: vi.fn(),
        createControlRequirementVersion: vi.fn(),
        getControlConfigurationVersions: vi.fn(),
        getControlConfigurationVersion: vi.fn(),
        createControlConfigurationVersion: vi.fn(),
        listExtensions: vi.fn(),
        callExtension: vi.fn(),
        listConventions: vi.fn(),
        createConvention: vi.fn(),
        createConventionVersion: vi.fn(),
        getConventionVersions: vi.fn(),
        getConventionVersion: vi.fn(),
        getNamespaceDefaultConvention: vi.fn(),
        setNamespaceDefaultConvention: vi.fn()
    };
    return {
        // Keep all the real (pure) helpers — document-id-utils, semver and canonical — that
        // orchestratePush relies on, then override just the HTTP-touching pieces below. The
        // vi.fn(...) overrides must come after this spread, or the spread would clobber them.
        ...actual,
        extractDocumentMetadata: vi.fn(actual.extractDocumentMetadata),
        CalmHubClient: vi.fn(function () { return mockClient; }),
        HubClientError: class HubClientError extends Error {
            constructor(public status: number, public error: string, public request: string, public body?: unknown) {
                super(`${status} ${error}`);
                this.name = 'HubClientError';
            }
        }
    };
});

vi.mock('fs/promises');
vi.mock('../cli-config');
vi.mock('./hub-output');

async function getSharedMocks() {
    const shared = await import('@finos/calm-shared');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockClient = new (shared.CalmHubClient as any)();
    return { shared, mockClient };
}

/**
 * Builds a minimal CALM document whose `$id` encodes the namespace, type, mapping and version.
 * orchestratePush derives the namespace and mapping from this `$id` (via the real
 * extractDocumentMetadata), not from the CLI options. The `title` becomes the resource name
 * when `--name` is not supplied.
 */
function pushDoc(mapping: string, type = 'architectures', namespace = 'finos', version = '1.0.0'): string {
    return JSON.stringify({
        $id: `http://hub/calm/namespaces/${namespace}/${type}/${mapping}/versions/${version}`,
        title: mapping,
        nodes: []
    });
}

describe('hub-commands', () => {
    let exitSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(async () => {
        vi.clearAllMocks();
        exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {
            throw new Error('process.exit');
        }) as () => never);

        // Default: hub URL always resolves from options
        vi.mocked(cliConfig.loadCliConfig).mockResolvedValue(null);
        // Default: file read succeeds with a valid CALM document carrying a parseable $id
        vi.mocked(fs.readFile).mockResolvedValue(pushDoc('my-arch') as unknown as Uint8Array);
        vi.mocked(fs.writeFile).mockResolvedValue(undefined);
        // Silence output helpers
        vi.mocked(hubOutput.printJsonSuccess).mockImplementation(function () { return undefined; });
        vi.mocked(hubOutput.printTableSuccess).mockImplementation(function () { return undefined; });
        vi.mocked(hubOutput.printError).mockImplementation(function () { return undefined; });
        vi.mocked(hubOutput.parseOutputFormat).mockImplementation(function (v) { return v === 'pretty' ? 'pretty' : 'json'; });

        // Default: mapping has no existing versions, so push creates a new mapped resource
        const { mockClient } = await getSharedMocks();
        vi.mocked(mockClient.getMappedResourceVersions).mockResolvedValue([]);
    });

    afterEach(() => {
        exitSpy.mockRestore();
    });

    // ── resolveHubUrl ──────────────────────────────────────────────────────

    describe('resolveCalmHubOptions', () => {
        it('uses options.calmHubUrl when provided', async () => {
            const opts = await resolveCalmHubOptions({ calmHubUrl: 'http://hub.example.com' });
            expect(opts.calmHubUrl).toBe('http://hub.example.com');
        });

        it('falls back to ~/.calm.json calmHubUrl', async () => {
            vi.mocked(cliConfig.loadCliConfig).mockResolvedValue({ calmHubUrl: 'http://from-config.example.com' });
            const opts = await resolveCalmHubOptions({});
            expect(opts.calmHubUrl).toBe('http://from-config.example.com');
        });

        it('throws when no hub URL is available', async () => {
            await expect(resolveCalmHubOptions({})).rejects.toMatchObject({
                name: 'HubCommandError',
                status: 0,
                error: 'No CALM Hub URL provided. Use --calm-hub-url or set calmHubUrl in ~/.calm.json',
                request: 'resolve hub URL'
            });
            expect(hubOutput.printError).not.toHaveBeenCalled();
            expect(exitSpy).not.toHaveBeenCalled();
        });
        
        it('loads plugin when configured', async () => {
            vi.mocked(cliConfig.loadCliConfig).mockResolvedValue({ calmHubUrl: 'http://from-config.example.com', authPluginPath: './auth-plugin.js' });
            const plugin = { getAuthHeaders: vi.fn().mockResolvedValue({ 'Authorization': 'Bearer token' }) };
            vi.mocked(cliConfig.loadAuthPlugin).mockResolvedValue(plugin);

            const opts = await resolveCalmHubOptions({});
            expect(cliConfig.loadAuthPlugin).toHaveBeenCalledWith('./auth-plugin.js', false);
            expect(opts.authPlugin).toBe(plugin);
        });
    });

    // ── runPushArchitecture ────────────────────────────────────────────────

    describe('runPushArchitecture', () => {
        it('creates a new mapped resource version when the mapping has no versions yet', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.createMappedResourceVersion).mockResolvedValue(
                'http://hub/calm/namespaces/finos/architectures/my-arch/versions/1.0.0'
            );

            await runPushArchitecture({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                namespace: 'finos',
                name: 'my-arch',
                description: 'desc',
                file: 'arch.json'
            });

            expect(mockClient.getMappedResourceVersions).toHaveBeenCalledWith('finos', 'my-arch', 'architectures');
            expect(mockClient.createMappedResourceVersion).toHaveBeenCalledWith(
                expect.objectContaining({
                    namespace: 'finos', mapping: 'my-arch', type: 'architectures', version: '1.0.0', name: 'my-arch', description: 'desc'
                }),
                expect.any(String)
            );
            expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(
                expect.objectContaining({ mapping: 'my-arch', namespace: 'finos', version: '1.0.0' })
            );
        });

        it('creates a bumped version when versions already exist', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceVersions).mockResolvedValue(['1.0.0']);
            vi.mocked(mockClient.createMappedResourceVersion).mockResolvedValue(
                'http://hub/calm/namespaces/finos/architectures/my-arch/versions/2.0.0'
            );

            await runPushArchitecture({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                namespace: 'finos',
                changeType: 'MAJOR',
                file: 'arch.json'
            });

            // name falls back to the document title, description defaults to '' when not provided
            expect(mockClient.createMappedResourceVersion).toHaveBeenCalledWith(
                expect.objectContaining({
                    namespace: 'finos', mapping: 'my-arch', type: 'architectures', version: '2.0.0', name: 'my-arch', description: ''
                }),
                expect.any(String)
            );
            expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(
                expect.objectContaining({ mapping: 'my-arch', namespace: 'finos', version: '2.0.0' })
            );
        });

        it('bumps off the highest release, not a snapshot ranked higher, when versions include one', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceVersions).mockResolvedValue(['1.0.0', '2.0.0-SNAPSHOT']);
            vi.mocked(mockClient.createMappedResourceVersion).mockResolvedValue(
                'http://hub/calm/namespaces/finos/architectures/my-arch/versions/1.1.0'
            );

            await runPushArchitecture({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                namespace: 'finos',
                changeType: 'MINOR',
                file: 'arch.json'
            });

            expect(mockClient.createMappedResourceVersion).toHaveBeenCalledWith(
                expect.objectContaining({ version: '1.1.0' }),
                expect.any(String)
            );
        });

        it.each(['MINOR', 'PATCH'] as const)('releases the highest snapshot\'s version when only snapshots exist (%s)', async (changeType) => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceVersions).mockResolvedValue(['1.0.0-SNAPSHOT']);
            vi.mocked(mockClient.createMappedResourceVersion).mockResolvedValue(
                'http://hub/calm/namespaces/finos/architectures/my-arch/versions/1.0.0'
            );

            await runPushArchitecture({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                namespace: 'finos',
                changeType,
                file: 'arch.json'
            });

            expect(mockClient.createMappedResourceVersion).toHaveBeenCalledWith(
                expect.objectContaining({ version: '1.0.0' }),
                expect.any(String)
            );
        });

        it('refuses a bump that would delete a snapshot of the computed version', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceVersions).mockResolvedValue(['1.0.0', '1.1.0-SNAPSHOT']);

            await expect(runPushArchitecture({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                namespace: 'finos',
                changeType: 'MINOR',
                file: 'arch.json'
            })).rejects.toThrow('process.exit');

            expect(mockClient.createMappedResourceVersion).not.toHaveBeenCalled();
            expect(fs.writeFile).not.toHaveBeenCalled();
            expect(hubOutput.printError).toHaveBeenCalledWith(
                0, expect.stringContaining('Publishing 1.1.0 of \'my-arch\' deletes 1.1.0-SNAPSHOT'), expect.any(String), 'json'
            );
        });

        it('releases a snapshot when the document declares the computed version', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue(pushDoc('my-arch', 'architectures', 'finos', '1.1.0') as unknown as Uint8Array);
            vi.mocked(mockClient.getMappedResourceVersions).mockResolvedValue(['1.0.0', '1.1.0-SNAPSHOT']);
            vi.mocked(mockClient.createMappedResourceVersion).mockResolvedValue(
                'http://hub/calm/namespaces/finos/architectures/my-arch/versions/1.1.0'
            );

            await runPushArchitecture({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                namespace: 'finos',
                changeType: 'MINOR',
                file: 'arch.json'
            });

            expect(mockClient.createMappedResourceVersion).toHaveBeenCalledWith(
                expect.objectContaining({ version: '1.1.0' }),
                expect.any(String)
            );
        });

        it('refuses to release the only snapshot when the document declares another version', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue(pushDoc('my-arch', 'architectures', 'finos', '0.9.0') as unknown as Uint8Array);
            vi.mocked(mockClient.getMappedResourceVersions).mockResolvedValue(['1.0.0-SNAPSHOT']);

            await expect(runPushArchitecture({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                namespace: 'finos',
                file: 'arch.json'
            })).rejects.toThrow('process.exit');

            expect(mockClient.createMappedResourceVersion).not.toHaveBeenCalled();
            expect(hubOutput.printError).toHaveBeenCalledWith(
                0, expect.stringContaining('deletes 1.0.0-SNAPSHOT'), expect.any(String), 'json'
            );
        });

        it('does not compare against a snapshot under --fail-if-modified when only snapshots exist', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceVersions).mockResolvedValue(['1.0.0-SNAPSHOT']);
            vi.mocked(mockClient.createMappedResourceVersion).mockResolvedValue(
                'http://hub/calm/namespaces/finos/architectures/my-arch/versions/1.0.0'
            );

            await runPushArchitecture({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                namespace: 'finos',
                failIfModified: true,
                file: 'arch.json'
            });

            expect(mockClient.getMappedResourceByVersion).not.toHaveBeenCalled();
            expect(mockClient.createMappedResourceVersion).toHaveBeenCalledWith(
                expect.objectContaining({ version: '1.0.0' }),
                expect.any(String)
            );
        });

        describe('snapshot documents', () => {
            const snapshotId = 'http://hub/calm/namespaces/finos/architectures/my-arch/versions/1.1.0-SNAPSHOT';
            const snapshotDoc = (extra: object = {}) => JSON.stringify({ $id: snapshotId, title: 'my-arch', nodes: [], ...extra });

            beforeEach(() => {
                vi.mocked(fs.readFile).mockResolvedValue(snapshotDoc() as unknown as Uint8Array);
            });

            it('pushes a new snapshot at its own version, without bumping', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(mockClient.getMappedResourceVersions).mockResolvedValue(['1.0.0']);

                await runPushArchitecture({
                    calmHubOptions: { calmHubUrl: 'http://hub' },
                    changeType: 'MAJOR',
                    file: 'arch.json'
                });

                expect(mockClient.getMappedResourceByVersion).not.toHaveBeenCalled();
                expect(mockClient.createMappedResourceVersion).toHaveBeenCalledWith(
                    expect.objectContaining({ version: '1.1.0-SNAPSHOT' }),
                    expect.any(String)
                );
                expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(
                    expect.objectContaining({ status: 'created', version: '1.1.0-SNAPSHOT' })
                );
            });

            it('overwrites an existing snapshot that has changed, even with --fail-if-modified', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(mockClient.getMappedResourceVersions).mockResolvedValue(['1.0.0', '1.1.0-SNAPSHOT']);
                vi.mocked(mockClient.getMappedResourceByVersion).mockResolvedValue(
                    JSON.parse(snapshotDoc({ description: '', nodes: [{ 'unique-id': 'old' }] }))
                );

                await runPushArchitecture({
                    calmHubOptions: { calmHubUrl: 'http://hub' },
                    file: 'arch.json',
                    failIfModified: true
                });

                expect(mockClient.getMappedResourceByVersion).toHaveBeenCalledWith('finos', 'my-arch', '1.1.0-SNAPSHOT', 'architectures');
                expect(mockClient.createMappedResourceVersion).toHaveBeenCalledWith(
                    expect.objectContaining({ version: '1.1.0-SNAPSHOT' }),
                    expect.any(String)
                );
            });

            it('skips an existing snapshot whose content is unchanged', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(mockClient.getMappedResourceVersions).mockResolvedValue(['1.1.0-SNAPSHOT']);
                vi.mocked(mockClient.getMappedResourceByVersion).mockResolvedValue(
                    JSON.parse(snapshotDoc({ description: '' }))
                );

                await runPushArchitecture({
                    calmHubOptions: { calmHubUrl: 'http://hub' },
                    file: 'arch.json'
                });

                expect(mockClient.createMappedResourceVersion).not.toHaveBeenCalled();
                expect(fs.writeFile).not.toHaveBeenCalled();
                expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(
                    expect.objectContaining({ status: 'skipped', version: '1.1.0-SNAPSHOT' })
                );
            });
        });

        it('writes the updated document id back to disk after pushing', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.createMappedResourceVersion).mockResolvedValue(
                'http://hub/calm/namespaces/finos/architectures/my-arch/versions/1.0.0'
            );

            await runPushArchitecture({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                namespace: 'finos',
                name: 'my-arch',
                description: 'desc',
                file: 'arch.json'
            });

            expect(fs.writeFile).toHaveBeenCalledWith(
                'arch.json',
                expect.stringContaining('/calm/namespaces/finos/architectures/my-arch/versions/1.0.0'),
                'utf-8'
            );
        });

        it('exits when file cannot be read', async () => {
            vi.mocked(fs.readFile).mockRejectedValue(new Error('ENOENT'));
            await expect(runPushArchitecture({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                namespace: 'finos',
                name: 'my-arch',
                description: 'desc',
                file: 'missing.json'
            })).rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalled();
        });

        it('exits when file is not valid JSON', async () => {
            vi.mocked(fs.readFile).mockResolvedValue('not json' as unknown as Uint8Array);
            await expect(runPushArchitecture({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                namespace: 'finos',
                name: 'my-arch',
                description: 'desc',
                file: 'bad.json'
            })).rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalled();
        });

        it('exits when the document has no parseable $id metadata', async () => {
            vi.mocked(fs.readFile).mockResolvedValue(JSON.stringify({ nodes: [] }) as unknown as Uint8Array);
            await expect(runPushArchitecture({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                namespace: 'finos',
                name: 'my-arch',
                description: 'desc',
                file: 'arch.json'
            })).rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(
                0, expect.stringContaining('Failed to extract document metadata'), expect.any(String), 'json'
            );
        });

        it('prints table output when format is pretty', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.createMappedResourceVersion).mockResolvedValue(
                'http://hub/calm/namespaces/finos/architectures/my-arch/versions/1.0.0'
            );

            await runPushArchitecture({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                namespace: 'finos',
                name: 'my-arch',
                description: 'desc',
                file: 'arch.json',
                format: 'pretty'
            });

            expect(hubOutput.printTableSuccess).toHaveBeenCalled();
            expect(hubOutput.printJsonSuccess).not.toHaveBeenCalled();
        });

        it('writes error output and exits on HubClientError', async () => {
            const { mockClient, shared } = await getSharedMocks();
            vi.mocked(mockClient.createMappedResourceVersion).mockRejectedValue(
                new shared.HubClientError(409, 'Version already exists', 'POST /calm/namespaces/finos/architectures/my-arch/versions/1.0.0')
            );

            await expect(runPushArchitecture({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                namespace: 'finos',
                name: 'my-arch',
                description: 'desc',
                file: 'arch.json'
            })).rejects.toThrow('process.exit');

            expect(hubOutput.printError).toHaveBeenCalledWith(409, 'Version already exists', expect.any(String), 'json');
        });

        it('exits when parsed metadata has no namespace', async () => {
            const { shared } = await getSharedMocks();
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (vi.mocked(shared.extractDocumentMetadata) as any).mockReturnValueOnce({
                rawDocumentId: 'test', baseUrl: 'http://hub',
                namespace: undefined, mapping: 'my-arch',
                type: 'architectures', version: '1.0.0', name: 'my-arch'
            });

            await expect(runPushArchitecture({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                namespace: 'finos',
                name: 'my-arch',
                description: 'desc',
                file: 'arch.json'
            })).rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(
                0, expect.stringContaining('namespace and mapping'), expect.any(String), 'json'
            );
        });

        it('exits without calling the Hub when the $id is for another resource type', async () => {
            const { mockClient, shared } = await getSharedMocks();
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (vi.mocked(shared.extractDocumentMetadata) as any).mockReturnValueOnce({
                rawDocumentId: 'test', baseUrl: 'http://hub',
                namespace: 'finos', mapping: 'my-pattern',
                type: 'patterns', version: '1.0.0', name: 'my-pattern'
            });

            await expect(runPushArchitecture({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                file: 'arch.json'
            })).rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(
                0, 'Document $id is for patterns, but this command pushes architectures: arch.json', expect.any(String), 'json'
            );
            expect(mockClient.getMappedResourceVersions).not.toHaveBeenCalled();
            expect(mockClient.createMappedResourceVersion).not.toHaveBeenCalled();
        });

        describe('--fail-if-modified', () => {
            it('creates 1.0.0 for a brand-new mapping even with the flag set', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(mockClient.getMappedResourceVersions).mockResolvedValue([]);
                vi.mocked(mockClient.createMappedResourceVersion).mockResolvedValue(
                    'http://hub/calm/namespaces/finos/architectures/my-arch/versions/1.0.0'
                );

                await runPushArchitecture({
                    calmHubOptions: { calmHubUrl: 'http://hub' },
                    file: 'arch.json',
                    failIfModified: true
                });

                expect(mockClient.getMappedResourceByVersion).not.toHaveBeenCalled();
                expect(mockClient.createMappedResourceVersion).toHaveBeenCalledWith(
                    expect.objectContaining({ version: '1.0.0' }),
                    expect.any(String)
                );
                expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(
                    expect.objectContaining({ status: 'created', version: '1.0.0' })
                );
            });

            it('skips (does not create a new version) when content is unchanged from the latest published version', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(mockClient.getMappedResourceVersions).mockResolvedValue(['1.0.0']);
                // The stored document is the local doc as Hub normalises it on the way in: $id at the
                // latest version and a defaulted empty description. The local file (pushDoc) has no
                // description and is only compared after the same normalisation, so this must match.
                vi.mocked(mockClient.getMappedResourceByVersion).mockResolvedValue({
                    $id: 'http://hub/calm/namespaces/finos/architectures/my-arch/versions/1.0.0',
                    title: 'my-arch',
                    description: '',
                    nodes: []
                });

                await runPushArchitecture({
                    calmHubOptions: { calmHubUrl: 'http://hub' },
                    file: 'arch.json',
                    failIfModified: true
                });

                expect(mockClient.getMappedResourceByVersion).toHaveBeenCalledWith('finos', 'my-arch', '1.0.0', 'architectures');
                expect(mockClient.createMappedResourceVersion).not.toHaveBeenCalled();
                expect(fs.writeFile).not.toHaveBeenCalled();
                expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(
                    expect.objectContaining({ status: 'skipped', version: '1.0.0' })
                );
            });

            it('does not flag a version-only difference (auto-bumped elsewhere) as modified', async () => {
                const { mockClient } = await getSharedMocks();
                // Hub has moved on to 1.1.0; the local file still declares 1.0.0 but the architecture
                // content is identical. Normalising to the latest version must make these compare equal.
                vi.mocked(mockClient.getMappedResourceVersions).mockResolvedValue(['1.0.0', '1.1.0']);
                vi.mocked(mockClient.getMappedResourceByVersion).mockResolvedValue({
                    $id: 'http://hub/calm/namespaces/finos/architectures/my-arch/versions/1.1.0',
                    title: 'my-arch',
                    description: '',
                    nodes: []
                });

                await runPushArchitecture({
                    calmHubOptions: { calmHubUrl: 'http://hub' },
                    file: 'arch.json',
                    failIfModified: true
                });

                expect(mockClient.getMappedResourceByVersion).toHaveBeenCalledWith('finos', 'my-arch', '1.1.0', 'architectures');
                expect(mockClient.createMappedResourceVersion).not.toHaveBeenCalled();
                expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(
                    expect.objectContaining({ status: 'skipped', version: '1.1.0' })
                );
            });

            it('fails clearly when Hub returns an empty body for the latest version', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(mockClient.getMappedResourceVersions).mockResolvedValue(['1.0.0']);
                vi.mocked(mockClient.getMappedResourceByVersion).mockResolvedValue(undefined as unknown as object);

                await expect(runPushArchitecture({
                    calmHubOptions: { calmHubUrl: 'http://hub' },
                    file: 'arch.json',
                    failIfModified: true
                })).rejects.toThrow('process.exit');

                expect(mockClient.createMappedResourceVersion).not.toHaveBeenCalled();
                expect(hubOutput.printError).toHaveBeenCalledWith(
                    0, expect.stringContaining('Could not read the latest published version'), expect.any(String), 'json'
                );
            });

            it('fails when the document has changed relative to the latest published version', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(mockClient.getMappedResourceVersions).mockResolvedValue(['1.0.0']);
                // Latest published version differs from the local document.
                vi.mocked(mockClient.getMappedResourceByVersion).mockResolvedValue({
                    $id: 'http://hub/calm/namespaces/finos/architectures/my-arch/versions/1.0.0',
                    title: 'my-arch',
                    nodes: [{ 'unique-id': 'added-on-disk' }]
                });

                await expect(runPushArchitecture({
                    calmHubOptions: { calmHubUrl: 'http://hub' },
                    file: 'arch.json',
                    failIfModified: true
                })).rejects.toThrow('process.exit');

                expect(mockClient.createMappedResourceVersion).not.toHaveBeenCalled();
                expect(fs.writeFile).not.toHaveBeenCalled();
                expect(hubOutput.printError).toHaveBeenCalledWith(
                    0, expect.stringContaining('has changed relative to the latest published version'), expect.any(String), 'json'
                );
            });
        });
    });

    // ── runPullArchitecture ────────────────────────────────────────────────

    describe('runPullArchitecture', () => {
        it('pulls a specific version by mapping and prints JSON to stdout', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceByVersion).mockResolvedValue({ id: 1, architecture: '{}' });
            const consoleSpy = vi.spyOn(console, 'log').mockImplementation(function () { return undefined; });

            await runPullArchitecture({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', mapping: 'my-arch', version: '1.0.0' });

            expect(mockClient.getMappedResourceByVersion).toHaveBeenCalledWith('finos', 'my-arch', '1.0.0', 'architectures');
            expect(mockClient.getMappedResourceLatestVersion).not.toHaveBeenCalled();
            expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('"id": 1'));
            consoleSpy.mockRestore();
        });

        it('pulls the latest version when no version is provided', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceLatestVersion).mockResolvedValue({ id: 1 });

            await runPullArchitecture({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', mapping: 'my-arch' });

            expect(mockClient.getMappedResourceLatestVersion).toHaveBeenCalledWith('finos', 'my-arch', 'architectures');
            expect(mockClient.getMappedResourceByVersion).not.toHaveBeenCalled();
        });

        it('writes to file when --output is provided', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceByVersion).mockResolvedValue({ id: 1 });

            await runPullArchitecture({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', mapping: 'my-arch', version: '1.0.0', output: 'out.json' });

            expect(fs.writeFile).toHaveBeenCalledWith(path.resolve('out.json'), expect.any(String), 'utf-8');
        });

        it('exits without writing when --output is a symbolic link', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceByVersion).mockResolvedValue({ id: 1 });
            const folder = mkdtempSync(path.join(tmpdir(), 'calm-pull-'));
            const output = path.join(folder, 'out.json');
            symlinkSync(path.join(folder, 'elsewhere.json'), output);

            try {
                await expect(runPullArchitecture({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', mapping: 'my-arch', version: '1.0.0', output }))
                    .rejects.toThrow('process.exit');
                expect(fs.writeFile).not.toHaveBeenCalled();
            } finally {
                rmSync(folder, { recursive: true, force: true });
            }
        });

        it('exits on HubClientError', async () => {
            const { mockClient, shared } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceByVersion).mockRejectedValue(
                new shared.HubClientError(404, 'Not found', 'GET /calm/namespaces/finos/mappings/my-arch/versions/1.0.0')
            );

            await expect(runPullArchitecture({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', mapping: 'my-arch', version: '1.0.0' }))
                .rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(404, 'Not found', expect.any(String), 'json');
        });
    });

    // ── runListArchitectures ───────────────────────────────────────────────

    describe('runListArchitectures', () => {
        it('prints pretty error when no hub URL is available and format is pretty', async () => {
            await expect(runListArchitectures({ calmHubOptions: {}, namespace: 'finos', format: 'pretty' }))
                .rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(
                0,
                'No CALM Hub URL provided. Use --calm-hub-url or set calmHubUrl in ~/.calm.json',
                'resolve hub URL',
                'pretty'
            );
        });

        it('prints JSON array of architecture ids', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getNamespaceMappings).mockResolvedValue(['arch-a', 'arch-b']);

            await runListArchitectures({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos' });

            expect(mockClient.getNamespaceMappings).toHaveBeenCalledWith('finos', 'architectures');
            expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(['arch-a', 'arch-b']);
        });

        it('renders a single ID column when format is pretty', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getNamespaceMappings).mockResolvedValue(['arch-a', 'arch-b']);

            await runListArchitectures({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', format: 'pretty' });

            expect(hubOutput.printTableSuccess).toHaveBeenCalledWith(
                [{ MAPPING: 'arch-a' }, { MAPPING: 'arch-b' }],
                [{ key: 'MAPPING', header: 'MAPPING' }]
            );
        });

        it('exits on HubClientError from getNamespaceMappings', async () => {
            const { mockClient, shared } = await getSharedMocks();
            vi.mocked(mockClient.getNamespaceMappings).mockRejectedValue(
                new shared.HubClientError(503, 'Service unavailable', 'GET /calm/namespaces/finos/architectures')
            );

            await expect(runListArchitectures({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos' }))
                .rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(503, 'Service unavailable', expect.any(String), 'json');
        });
    });

    // ── runCreateNamespace ─────────────────────────────────────────────────

    describe('runCreateNamespace', () => {
        it('calls createNamespace and prints result', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.createNamespace).mockResolvedValue({ name: 'my-org', location: '/calm/namespaces/my-org' });

            await runCreateNamespace({ calmHubOptions: { calmHubUrl: 'http://hub' }, name: 'my-org', description: 'My org' });

            expect(mockClient.createNamespace).toHaveBeenCalledWith('my-org', 'My org');
            expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith({ name: 'my-org', location: '/calm/namespaces/my-org' });
        });

        it('exits on 409 conflict', async () => {
            const { mockClient, shared } = await getSharedMocks();
            vi.mocked(mockClient.createNamespace).mockRejectedValue(
                new shared.HubClientError(409, 'Namespace already exists', 'POST /calm/namespaces')
            );

            await expect(runCreateNamespace({ calmHubOptions: { calmHubUrl: 'http://hub' }, name: 'my-org', description: 'My org' }))
                .rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(409, 'Namespace already exists', expect.any(String), 'json');
        });

        it('exits when description is missing', async () => {
            await expect(runCreateNamespace({ calmHubOptions: { calmHubUrl: 'http://hub' }, name: 'my-org' }))
                .rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(
                0,
                '--description is required and must not be blank',
                'unknown',
                'json'
            );
        });

        it('exits when description is blank', async () => {
            await expect(runCreateNamespace({ calmHubOptions: { calmHubUrl: 'http://hub' }, name: 'my-org', description: '   ' }))
                .rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(
                0,
                '--description is required and must not be blank',
                'unknown',
                'json'
            );
        });

        it('renders table when format is pretty', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.createNamespace).mockResolvedValue({ name: 'my-org', location: '/calm/namespaces/my-org' });

            await runCreateNamespace({ calmHubOptions: { calmHubUrl: 'http://hub' }, name: 'my-org', description: 'My org', format: 'pretty' });

            expect(hubOutput.printTableSuccess).toHaveBeenCalledWith(
                [{ STATUS: 'Created', ID: 'my-org', LOCATION: '/calm/namespaces/my-org' }],
                expect.arrayContaining([expect.objectContaining({ key: 'STATUS' })])
            );
        });
    });

    // ── runWhoami / runCreateMyNamespace ───────────────────────────────────

    describe('runWhoami', () => {
        it('prints the personal namespace as JSON', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getPersonalNamespace).mockResolvedValue({ name: 'users.alice', exists: false, owned: false });

            await runWhoami({ calmHubOptions: { calmHubUrl: 'http://hub' } });

            expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith({ name: 'users.alice', exists: false, owned: false });
        });

        it.each([
            [false, false, 'Not created'],
            [true, true, 'Yours'],
            [true, false, 'Held by another user'],
        ])('renders exists=%s owned=%s as %s', async (exists, owned, state) => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getPersonalNamespace).mockResolvedValue({ name: 'users.alice', exists, owned });

            await runWhoami({ calmHubOptions: { calmHubUrl: 'http://hub' }, format: 'pretty' });

            expect(hubOutput.printTableSuccess).toHaveBeenCalledWith(
                [{ NAMESPACE: 'users.alice', STATE: state }],
                expect.arrayContaining([expect.objectContaining({ key: 'STATE' })])
            );
        });

        it('exits when personal namespaces are off', async () => {
            const { mockClient, shared } = await getSharedMocks();
            vi.mocked(mockClient.getPersonalNamespace).mockRejectedValue(
                new shared.HubClientError(404, 'Personal namespaces are not enabled', 'GET /api/calm/me/namespace')
            );

            await expect(runWhoami({ calmHubOptions: { calmHubUrl: 'http://hub' } })).rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(404, 'Personal namespaces are not enabled', expect.any(String), 'json');
        });
    });

    describe('runCreateMyNamespace', () => {
        it('prints the created namespace as JSON', async () => {
            const { mockClient } = await getSharedMocks();
            const result = { name: 'users.alice', created: true, location: '/api/calm/namespaces/users.alice' };
            vi.mocked(mockClient.createPersonalNamespace).mockResolvedValue(result);

            await runCreateMyNamespace({ calmHubOptions: { calmHubUrl: 'http://hub' } });

            expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(result);
        });

        it.each([
            [true, 'Created'],
            [false, 'Exists'],
        ])('renders created=%s as %s', async (created, status) => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.createPersonalNamespace).mockResolvedValue({
                name: 'users.alice', created, location: '/api/calm/namespaces/users.alice'
            });

            await runCreateMyNamespace({ calmHubOptions: { calmHubUrl: 'http://hub' }, format: 'pretty' });

            expect(hubOutput.printTableSuccess).toHaveBeenCalledWith(
                [{ STATUS: status, NAME: 'users.alice', LOCATION: '/api/calm/namespaces/users.alice' }],
                expect.arrayContaining([expect.objectContaining({ key: 'STATUS' })])
            );
        });

        it('exits when another user holds the name', async () => {
            const { mockClient, shared } = await getSharedMocks();
            vi.mocked(mockClient.createPersonalNamespace).mockRejectedValue(
                new shared.HubClientError(409, 'Your personal namespace is held by another user', 'PUT /api/calm/me/namespace')
            );

            await expect(runCreateMyNamespace({ calmHubOptions: { calmHubUrl: 'http://hub' } })).rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(409, 'Your personal namespace is held by another user', expect.any(String), 'json');
        });
    });

    // ── runListNamespaces ──────────────────────────────────────────────────

    describe('runListNamespaces', () => {
        it('prints JSON error when no hub URL is available by default', async () => {
            await expect(runListNamespaces({ calmHubOptions: {} })).rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(
                0,
                'No CALM Hub URL provided. Use --calm-hub-url or set calmHubUrl in ~/.calm.json',
                'resolve hub URL',
                'json'
            );
        });

        it('prints JSON list of namespaces', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.listNamespaces).mockResolvedValue([
                { name: 'finos', description: 'FINOS' }
            ]);

            await runListNamespaces({ calmHubOptions: { calmHubUrl: 'http://hub' } });

            expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith([{ name: 'finos', description: 'FINOS' }]);
        });

        it('renders table when format is pretty', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.listNamespaces).mockResolvedValue([{ name: 'finos', description: '' }]);

            await runListNamespaces({ calmHubOptions: { calmHubUrl: 'http://hub' }, format: 'pretty' });

            expect(hubOutput.printTableSuccess).toHaveBeenCalled();
        });

        it('exits on HubClientError from listNamespaces', async () => {
            const { mockClient, shared } = await getSharedMocks();
            vi.mocked(mockClient.listNamespaces).mockRejectedValue(
                new shared.HubClientError(503, 'Service unavailable', 'GET /api/calm/namespaces')
            );

            await expect(runListNamespaces({ calmHubOptions: { calmHubUrl: 'http://hub' } }))
                .rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(503, 'Service unavailable', expect.any(String), 'json');
        });
    });

    // ── printPushResult ────────────────────────────────────────────────────

    describe('printPushResult', () => {
        it('calls printTableSuccess with correct columns when format is pretty', async () => {
            printPushResult(
                { status: 'created', mapping: 'my-arch', version: '1.0.0', namespace: 'finos', location: 'http://hub' },
                'pretty'
            );

            expect(hubOutput.printTableSuccess).toHaveBeenCalledWith(
                [{ STATUS: 'Created', MAPPING: 'my-arch', VERSION: '1.0.0', LOCATION: 'http://hub' }],
                [
                    { key: 'STATUS', header: 'STATUS' },
                    { key: 'MAPPING', header: 'MAPPING' },
                    { key: 'VERSION', header: 'VERSION' },
                    { key: 'LOCATION', header: 'LOCATION' }
                ]
            );
            expect(hubOutput.printJsonSuccess).not.toHaveBeenCalled();
        });

        it('shows an Unchanged status for a skipped push', async () => {
            printPushResult(
                { status: 'skipped', mapping: 'my-arch', version: '1.0.0', namespace: 'finos', location: 'http://hub' },
                'pretty'
            );

            expect(hubOutput.printTableSuccess).toHaveBeenCalledWith(
                [{ STATUS: 'Unchanged', MAPPING: 'my-arch', VERSION: '1.0.0', LOCATION: 'http://hub' }],
                expect.anything()
            );
        });

        it('calls printJsonSuccess when format is json', async () => {
            const result = { status: 'created' as const, mapping: 'my-arch', version: '1.0.0', namespace: 'finos', location: '/loc' };
            printPushResult(result, 'json');

            expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(result);
            expect(hubOutput.printTableSuccess).not.toHaveBeenCalled();
        });
    });

    // ── runPushPattern ─────────────────────────────────────────────────────

    describe('runPushPattern', () => {
        it('creates a new mapped pattern version when the mapping has no versions yet', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue(pushDoc('my-pattern', 'patterns') as unknown as Uint8Array);
            vi.mocked(mockClient.createMappedResourceVersion).mockResolvedValue(
                'http://hub/calm/namespaces/finos/patterns/my-pattern/versions/1.0.0'
            );

            const { runPushPattern } = await import('./hub-commands');
            await runPushPattern({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                namespace: 'finos',
                name: 'my-pattern',
                description: 'desc',
                file: 'pattern.json'
            });

            expect(mockClient.getMappedResourceVersions).toHaveBeenCalledWith('finos', 'my-pattern', 'patterns');
            expect(mockClient.createMappedResourceVersion).toHaveBeenCalledWith(
                expect.objectContaining({
                    namespace: 'finos', mapping: 'my-pattern', type: 'patterns', version: '1.0.0', name: 'my-pattern', description: 'desc'
                }),
                expect.any(String)
            );
            expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(
                expect.objectContaining({ mapping: 'my-pattern', namespace: 'finos', version: '1.0.0' })
            );
        });

        it('creates a bumped pattern version when versions already exist', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue(pushDoc('my-pattern', 'patterns') as unknown as Uint8Array);
            vi.mocked(mockClient.getMappedResourceVersions).mockResolvedValue(['1.0.0']);
            vi.mocked(mockClient.createMappedResourceVersion).mockResolvedValue(
                'http://hub/calm/namespaces/finos/patterns/my-pattern/versions/2.0.0'
            );

            const { runPushPattern } = await import('./hub-commands');
            await runPushPattern({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                namespace: 'finos',
                changeType: 'MAJOR',
                file: 'pattern.json'
            });

            expect(mockClient.createMappedResourceVersion).toHaveBeenCalledWith(
                expect.objectContaining({
                    namespace: 'finos', mapping: 'my-pattern', type: 'patterns', version: '2.0.0', name: 'my-pattern', description: ''
                }),
                expect.any(String)
            );
        });

        it('exits when file cannot be read', async () => {
            vi.mocked(fs.readFile).mockRejectedValue(new Error('ENOENT'));
            const { runPushPattern } = await import('./hub-commands');
            await expect(runPushPattern({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                namespace: 'finos',
                name: 'my-pattern',
                description: 'desc',
                file: 'missing.json'
            })).rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalled();
        });

        it('exits when file is not valid JSON', async () => {
            vi.mocked(fs.readFile).mockResolvedValue('not json' as unknown as Uint8Array);
            const { runPushPattern } = await import('./hub-commands');
            await expect(runPushPattern({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                namespace: 'finos',
                name: 'my-pattern',
                description: 'desc',
                file: 'bad.json'
            })).rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalled();
        });

        it('exits on HubClientError', async () => {
            const { mockClient, shared } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue(pushDoc('my-pattern', 'patterns') as unknown as Uint8Array);
            vi.mocked(mockClient.createMappedResourceVersion).mockRejectedValue(
                new shared.HubClientError(409, 'Pattern already exists', 'POST /calm/namespaces/finos/patterns/my-pattern/versions/1.0.0')
            );

            const { runPushPattern } = await import('./hub-commands');
            await expect(runPushPattern({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                namespace: 'finos',
                name: 'my-pattern',
                description: 'desc',
                file: 'pattern.json'
            })).rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(409, 'Pattern already exists', expect.any(String), 'json');
        });
    });

    // ── runPullPattern ─────────────────────────────────────────────────────

    describe('runPullPattern', () => {
        it('pulls a specific version by mapping and prints JSON to stdout', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceByVersion).mockResolvedValue({ id: 10, patternJson: '{}' });
            const consoleSpy = vi.spyOn(console, 'log').mockImplementation(function () { return undefined; });

            const { runPullPattern } = await import('./hub-commands');
            await runPullPattern({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', mapping: 'my-pattern', version: '1.0.0' });

            expect(mockClient.getMappedResourceByVersion).toHaveBeenCalledWith('finos', 'my-pattern', '1.0.0', 'patterns');
            expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('"id": 10'));
            consoleSpy.mockRestore();
        });

        it('pulls the latest version when no version is provided', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceLatestVersion).mockResolvedValue({ id: 10 });

            const { runPullPattern } = await import('./hub-commands');
            await runPullPattern({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', mapping: 'my-pattern' });

            expect(mockClient.getMappedResourceLatestVersion).toHaveBeenCalledWith('finos', 'my-pattern', 'patterns');
            expect(mockClient.getMappedResourceByVersion).not.toHaveBeenCalled();
        });

        it('writes to file when --output is provided', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceByVersion).mockResolvedValue({ id: 10 });

            const { runPullPattern } = await import('./hub-commands');
            await runPullPattern({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', mapping: 'my-pattern', version: '1.0.0', output: 'out.json' });

            expect(fs.writeFile).toHaveBeenCalledWith(path.resolve('out.json'), expect.any(String), 'utf-8');
        });

        it('exits on HubClientError', async () => {
            const { mockClient, shared } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceByVersion).mockRejectedValue(
                new shared.HubClientError(404, 'Pattern not found', 'GET /calm/namespaces/finos/mappings/my-pattern/versions/1.0.0')
            );

            const { runPullPattern } = await import('./hub-commands');
            await expect(runPullPattern({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', mapping: 'my-pattern', version: '1.0.0' }))
                .rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(404, 'Pattern not found', expect.any(String), 'json');
        });
    });

    // ── runListPatterns ────────────────────────────────────────────────────

    describe('runListPatterns', () => {
        it('prints JSON array of pattern ids', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getNamespaceMappings).mockResolvedValue(['pattern-a', 'pattern-b']);

            const { runListPatterns } = await import('./hub-commands');
            await runListPatterns({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos' });

            expect(mockClient.getNamespaceMappings).toHaveBeenCalledWith('finos', 'patterns');
            expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(['pattern-a', 'pattern-b']);
        });

        it('renders a single ID column when format is pretty', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getNamespaceMappings).mockResolvedValue(['pattern-a']);

            const { runListPatterns } = await import('./hub-commands');
            await runListPatterns({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', format: 'pretty' });

            expect(hubOutput.printTableSuccess).toHaveBeenCalledWith(
                [{ MAPPING: 'pattern-a' }],
                [{ key: 'MAPPING', header: 'MAPPING' }]
            );
        });

        it('exits when no hub URL is available', async () => {
            const { runListPatterns } = await import('./hub-commands');
            await expect(runListPatterns({ calmHubOptions: {}, namespace: 'finos' })).rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalled();
        });
    });

    // ── runPushStandard ────────────────────────────────────────────────────

    describe('runPushStandard', () => {
        it('creates a new mapped standard version when the mapping has no versions yet', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue(pushDoc('my-standard', 'standards') as unknown as Uint8Array);
            vi.mocked(mockClient.createMappedResourceVersion).mockResolvedValue(
                'http://hub/calm/namespaces/finos/standards/my-standard/versions/1.0.0'
            );

            const { runPushStandard } = await import('./hub-commands');
            await runPushStandard({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                namespace: 'finos',
                name: 'my-standard',
                description: 'desc',
                file: 'standard.json'
            });

            expect(mockClient.getMappedResourceVersions).toHaveBeenCalledWith('finos', 'my-standard', 'standards');
            expect(mockClient.createMappedResourceVersion).toHaveBeenCalledWith(
                expect.objectContaining({
                    namespace: 'finos', mapping: 'my-standard', type: 'standards', version: '1.0.0', name: 'my-standard', description: 'desc'
                }),
                expect.any(String)
            );
            expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(
                expect.objectContaining({ mapping: 'my-standard', namespace: 'finos', version: '1.0.0' })
            );
        });

        it('creates a bumped standard version when versions already exist', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue(pushDoc('my-standard', 'standards') as unknown as Uint8Array);
            vi.mocked(mockClient.getMappedResourceVersions).mockResolvedValue(['1.0.0']);
            vi.mocked(mockClient.createMappedResourceVersion).mockResolvedValue(
                'http://hub/calm/namespaces/finos/standards/my-standard/versions/2.0.0'
            );

            const { runPushStandard } = await import('./hub-commands');
            await runPushStandard({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                namespace: 'finos',
                changeType: 'MAJOR',
                file: 'standard.json'
            });

            expect(mockClient.createMappedResourceVersion).toHaveBeenCalledWith(
                expect.objectContaining({
                    namespace: 'finos', mapping: 'my-standard', type: 'standards', version: '2.0.0', name: 'my-standard', description: ''
                }),
                expect.any(String)
            );
        });

        it('exits when the standard file is not valid JSON', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue('not valid json content' as unknown as Uint8Array);

            const { runPushStandard } = await import('./hub-commands');
            await expect(runPushStandard({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                namespace: 'finos',
                name: 'my-standard',
                description: 'desc',
                file: 'standard.json'
            })).rejects.toThrow('process.exit');

            expect(hubOutput.printError).toHaveBeenCalledWith(
                0, 'File is not valid JSON: standard.json', 'push standards standard.json', 'json'
            );
            expect(mockClient.createMappedResourceVersion).not.toHaveBeenCalled();
        });

        it('exits when file cannot be read', async () => {
            vi.mocked(fs.readFile).mockRejectedValue(new Error('ENOENT'));
            const { runPushStandard } = await import('./hub-commands');
            await expect(runPushStandard({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                namespace: 'finos',
                name: 'my-standard',
                description: 'desc',
                file: 'missing.json'
            })).rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalled();
        });

        it('exits on HubClientError', async () => {
            const { mockClient, shared } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue(pushDoc('my-standard', 'standards') as unknown as Uint8Array);
            vi.mocked(mockClient.createMappedResourceVersion).mockRejectedValue(
                new shared.HubClientError(409, 'Standard already exists', 'POST /calm/namespaces/finos/standards/my-standard/versions/1.0.0')
            );

            const { runPushStandard } = await import('./hub-commands');
            await expect(runPushStandard({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                namespace: 'finos',
                name: 'my-standard',
                description: 'desc',
                file: 'standard.json'
            })).rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(409, 'Standard already exists', expect.any(String), 'json');
        });
    });

    // ── runPullStandard ────────────────────────────────────────────────────

    describe('runPullStandard', () => {
        it('pulls a specific version by mapping and prints JSON to stdout', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceByVersion).mockResolvedValue({ id: 20, standardJson: 'raw' });
            const consoleSpy = vi.spyOn(console, 'log').mockImplementation(function () { return undefined; });

            const { runPullStandard } = await import('./hub-commands');
            await runPullStandard({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', mapping: 'my-standard', version: '1.0.0' });

            expect(mockClient.getMappedResourceByVersion).toHaveBeenCalledWith('finos', 'my-standard', '1.0.0', 'standards');
            expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('"id": 20'));
            consoleSpy.mockRestore();
        });

        it('pulls the latest version when no version is provided', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceLatestVersion).mockResolvedValue({ id: 20 });

            const { runPullStandard } = await import('./hub-commands');
            await runPullStandard({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', mapping: 'my-standard' });

            expect(mockClient.getMappedResourceLatestVersion).toHaveBeenCalledWith('finos', 'my-standard', 'standards');
            expect(mockClient.getMappedResourceByVersion).not.toHaveBeenCalled();
        });

        it('writes to file when --output is provided', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceByVersion).mockResolvedValue({ id: 20 });

            const { runPullStandard } = await import('./hub-commands');
            await runPullStandard({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', mapping: 'my-standard', version: '1.0.0', output: 'out.txt' });

            expect(fs.writeFile).toHaveBeenCalledWith(path.resolve('out.txt'), expect.any(String), 'utf-8');
        });

        it('exits on HubClientError', async () => {
            const { mockClient, shared } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceByVersion).mockRejectedValue(
                new shared.HubClientError(404, 'Standard not found', 'GET /calm/namespaces/finos/mappings/my-standard/versions/1.0.0')
            );

            const { runPullStandard } = await import('./hub-commands');
            await expect(runPullStandard({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', mapping: 'my-standard', version: '1.0.0' }))
                .rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(404, 'Standard not found', expect.any(String), 'json');
        });
    });

    // ── runListStandards ───────────────────────────────────────────────────

    describe('runListStandards', () => {
        it('prints JSON array of standard ids', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getNamespaceMappings).mockResolvedValue(['standard-a', 'standard-b']);

            const { runListStandards } = await import('./hub-commands');
            await runListStandards({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos' });

            expect(mockClient.getNamespaceMappings).toHaveBeenCalledWith('finos', 'standards');
            expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(['standard-a', 'standard-b']);
        });

        it('renders a single ID column when format is pretty', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getNamespaceMappings).mockResolvedValue(['standard-a']);

            const { runListStandards } = await import('./hub-commands');
            await runListStandards({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', format: 'pretty' });

            expect(hubOutput.printTableSuccess).toHaveBeenCalledWith(
                [{ MAPPING: 'standard-a' }],
                [{ key: 'MAPPING', header: 'MAPPING' }]
            );
        });

        it('exits when no hub URL is available', async () => {
            const { runListStandards } = await import('./hub-commands');
            await expect(runListStandards({ calmHubOptions: {}, namespace: 'finos' })).rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalled();
        });
    });

    // ── runPushInterface ───────────────────────────────────────────────────

    describe('runPushInterface', () => {
        it('creates a new mapped interface version when the mapping has no versions yet', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue(pushDoc('my-interface', 'interfaces') as unknown as Uint8Array);
            vi.mocked(mockClient.createMappedResourceVersion).mockResolvedValue(
                'http://hub/calm/namespaces/finos/interfaces/my-interface/versions/1.0.0'
            );

            await runPushInterface({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                name: 'my-interface',
                description: 'desc',
                file: 'interface.json'
            });

            expect(mockClient.getMappedResourceVersions).toHaveBeenCalledWith('finos', 'my-interface', 'interfaces');
            expect(mockClient.createMappedResourceVersion).toHaveBeenCalledWith(
                expect.objectContaining({
                    namespace: 'finos', mapping: 'my-interface', type: 'interfaces', version: '1.0.0', name: 'my-interface', description: 'desc'
                }),
                expect.any(String)
            );
            expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(
                expect.objectContaining({ mapping: 'my-interface', namespace: 'finos', version: '1.0.0' })
            );
        });

        it('creates a bumped interface version when versions already exist', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue(pushDoc('my-interface', 'interfaces') as unknown as Uint8Array);
            vi.mocked(mockClient.getMappedResourceVersions).mockResolvedValue(['1.0.0']);
            vi.mocked(mockClient.createMappedResourceVersion).mockResolvedValue(
                'http://hub/calm/namespaces/finos/interfaces/my-interface/versions/2.0.0'
            );

            await runPushInterface({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                changeType: 'MAJOR',
                file: 'interface.json'
            });

            expect(mockClient.createMappedResourceVersion).toHaveBeenCalledWith(
                expect.objectContaining({
                    namespace: 'finos', mapping: 'my-interface', type: 'interfaces', version: '2.0.0', name: 'my-interface', description: ''
                }),
                expect.any(String)
            );
        });

        it('exits when the interface file is not valid JSON', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue('not valid json content' as unknown as Uint8Array);

            await expect(runPushInterface({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                name: 'my-interface',
                description: 'desc',
                file: 'interface.json'
            })).rejects.toThrow('process.exit');

            expect(hubOutput.printError).toHaveBeenCalledWith(
                0, 'File is not valid JSON: interface.json', 'push interfaces interface.json', 'json'
            );
            expect(mockClient.createMappedResourceVersion).not.toHaveBeenCalled();
        });

        it('exits when file cannot be read', async () => {
            vi.mocked(fs.readFile).mockRejectedValue(new Error('ENOENT'));
            await expect(runPushInterface({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                name: 'my-interface',
                description: 'desc',
                file: 'missing.json'
            })).rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalled();
        });

        it('exits on HubClientError', async () => {
            const { mockClient, shared } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue(pushDoc('my-interface', 'interfaces') as unknown as Uint8Array);
            vi.mocked(mockClient.createMappedResourceVersion).mockRejectedValue(
                new shared.HubClientError(409, 'Interface already exists', 'POST /calm/namespaces/finos/interfaces/my-interface/versions/1.0.0')
            );

            await expect(runPushInterface({
                calmHubOptions: { calmHubUrl: 'http://hub' },
                name: 'my-interface',
                description: 'desc',
                file: 'interface.json'
            })).rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(409, 'Interface already exists', expect.any(String), 'json');
        });
    });

    // ── runPullInterface ───────────────────────────────────────────────────

    describe('runPullInterface', () => {
        it('pulls a specific version by mapping and prints JSON to stdout', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceByVersion).mockResolvedValue({ id: 30, interfaceJson: 'raw' });
            const consoleSpy = vi.spyOn(console, 'log').mockImplementation(function () { return undefined; });

            await runPullInterface({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', mapping: 'my-interface', version: '1.0.0' });

            expect(mockClient.getMappedResourceByVersion).toHaveBeenCalledWith('finos', 'my-interface', '1.0.0', 'interfaces');
            expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('"id": 30'));
            consoleSpy.mockRestore();
        });

        it('pulls the latest version when no version is provided', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceLatestVersion).mockResolvedValue({ id: 30 });

            await runPullInterface({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', mapping: 'my-interface' });

            expect(mockClient.getMappedResourceLatestVersion).toHaveBeenCalledWith('finos', 'my-interface', 'interfaces');
            expect(mockClient.getMappedResourceByVersion).not.toHaveBeenCalled();
        });

        it('writes to file when --output is provided', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceByVersion).mockResolvedValue({ id: 30 });

            await runPullInterface({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', mapping: 'my-interface', version: '1.0.0', output: 'out.txt' });

            expect(fs.writeFile).toHaveBeenCalledWith(path.resolve('out.txt'), expect.any(String), 'utf-8');
        });

        it('exits on HubClientError', async () => {
            const { mockClient, shared } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceByVersion).mockRejectedValue(
                new shared.HubClientError(404, 'Interface not found', 'GET /calm/namespaces/finos/mappings/my-interface/versions/1.0.0')
            );

            await expect(runPullInterface({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', mapping: 'my-interface', version: '1.0.0' }))
                .rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(404, 'Interface not found', expect.any(String), 'json');
        });
    });

    // ── runListInterfaces ──────────────────────────────────────────────────

    describe('runListInterfaces', () => {
        it('prints JSON array of interface ids', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getNamespaceMappings).mockResolvedValue(['interface-a', 'interface-b']);

            await runListInterfaces({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos' });

            expect(mockClient.getNamespaceMappings).toHaveBeenCalledWith('finos', 'interfaces');
            expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(['interface-a', 'interface-b']);
        });

        it('renders a single ID column when format is pretty', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getNamespaceMappings).mockResolvedValue(['interface-a']);

            await runListInterfaces({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', format: 'pretty' });

            expect(hubOutput.printTableSuccess).toHaveBeenCalledWith(
                [{ MAPPING: 'interface-a' }],
                [{ key: 'MAPPING', header: 'MAPPING' }]
            );
        });

        it('exits when no hub URL is available', async () => {
            await expect(runListInterfaces({ calmHubOptions: {}, namespace: 'finos' })).rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalled();
        });
    });

    // ── runPushFlow ────────────────────────────────────────────────────────

    describe('runPushFlow', () => {
        const FLOW_ID = 'http://hub/calm/namespaces/finos/flows/my-flow/versions';

        // A schema-valid CALM flow: `name`, no `title` (the flow schema forbids extra fields).
        function flowDoc(version = '1.0.0', description = 'Payment flow'): string {
            return JSON.stringify({
                $id: `${FLOW_ID}/${version}`,
                'unique-id': 'my-flow',
                name: 'My Flow',
                description,
                transitions: [{ 'relationship-unique-id': 'a-to-b', 'sequence-number': 1, description: 'A calls B' }]
            });
        }

        function pushedDocument(mockClient: { createMappedResourceVersion: unknown }): Record<string, unknown> {
            const [, content] = vi.mocked(mockClient.createMappedResourceVersion as (...args: unknown[]) => unknown).mock.calls[0];
            return JSON.parse(content as string);
        }

        it('creates 1.0.0 for a new flow and keeps it name-only', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue(flowDoc() as unknown as Uint8Array);
            vi.mocked(mockClient.createMappedResourceVersion).mockResolvedValue(`${FLOW_ID}/1.0.0`);

            await runPushFlow({ calmHubOptions: { calmHubUrl: 'http://hub' }, file: 'flow.json' });

            expect(mockClient.getMappedResourceVersions).toHaveBeenCalledWith('finos', 'my-flow', 'flows');
            expect(mockClient.createMappedResourceVersion).toHaveBeenCalledWith(
                expect.objectContaining({
                    namespace: 'finos', mapping: 'my-flow', type: 'flows', version: '1.0.0', name: 'My Flow', description: 'Payment flow'
                }),
                expect.any(String)
            );
            const pushed = pushedDocument(mockClient);
            expect(pushed.name).toBe('My Flow');
            expect(pushed).not.toHaveProperty('title');
            const written = JSON.parse(vi.mocked(fs.writeFile).mock.calls[0][1] as string);
            expect(written.$id).toBe(`${FLOW_ID}/1.0.0`);
            expect(written).not.toHaveProperty('title');
            expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(
                expect.objectContaining({ status: 'created', mapping: 'my-flow', namespace: 'finos', version: '1.0.0' })
            );
        });

        it('writes --name to the flow\'s name field, not to title', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue(flowDoc() as unknown as Uint8Array);

            await runPushFlow({ calmHubOptions: { calmHubUrl: 'http://hub' }, name: 'Renamed Flow', file: 'flow.json' });

            const pushed = pushedDocument(mockClient);
            expect(pushed.name).toBe('Renamed Flow');
            expect(pushed).not.toHaveProperty('title');
        });

        it('creates a bumped flow version when versions already exist', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue(flowDoc() as unknown as Uint8Array);
            vi.mocked(mockClient.getMappedResourceVersions).mockResolvedValue(['1.0.0', '1.1.0']);

            await runPushFlow({ calmHubOptions: { calmHubUrl: 'http://hub' }, changeType: 'MINOR', file: 'flow.json' });

            expect(mockClient.createMappedResourceVersion).toHaveBeenCalledWith(
                expect.objectContaining({ type: 'flows', version: '1.2.0', name: 'My Flow' }),
                expect.any(String)
            );
            expect(pushedDocument(mockClient).$id).toBe(`${FLOW_ID}/1.2.0`);
        });

        it('pushes a flow snapshot at its own version and keeps it name-only', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue(flowDoc('1.1.0-SNAPSHOT') as unknown as Uint8Array);
            vi.mocked(mockClient.getMappedResourceVersions).mockResolvedValue(['1.0.0']);

            await runPushFlow({ calmHubOptions: { calmHubUrl: 'http://hub' }, changeType: 'MINOR', file: 'flow.json' });

            expect(mockClient.createMappedResourceVersion).toHaveBeenCalledWith(
                expect.objectContaining({ type: 'flows', version: '1.1.0-SNAPSHOT', name: 'My Flow' }),
                expect.any(String)
            );
            const pushed = pushedDocument(mockClient);
            expect(pushed.$id).toBe(`${FLOW_ID}/1.1.0-SNAPSHOT`);
            expect(pushed).not.toHaveProperty('title');
        });

        it('exits when the flow has neither a name nor a title', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue(JSON.stringify({
                $id: `${FLOW_ID}/1.0.0`, 'unique-id': 'my-flow', transitions: []
            }) as unknown as Uint8Array);

            await expect(runPushFlow({ calmHubOptions: { calmHubUrl: 'http://hub' }, file: 'flow.json' }))
                .rejects.toThrow('process.exit');

            expect(hubOutput.printError).toHaveBeenCalledWith(
                0, expect.stringContaining('Failed to extract document metadata'), 'push flows flow.json', 'json'
            );
            expect(mockClient.createMappedResourceVersion).not.toHaveBeenCalled();
        });

        it('exits when the flow file is not valid JSON', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue('not valid json content' as unknown as Uint8Array);

            await expect(runPushFlow({ calmHubOptions: { calmHubUrl: 'http://hub' }, file: 'flow.json' }))
                .rejects.toThrow('process.exit');

            expect(hubOutput.printError).toHaveBeenCalledWith(
                0, 'File is not valid JSON: flow.json', 'push flows flow.json', 'json'
            );
            expect(mockClient.createMappedResourceVersion).not.toHaveBeenCalled();
        });

        it('exits when file cannot be read', async () => {
            vi.mocked(fs.readFile).mockRejectedValue(new Error('ENOENT'));
            await expect(runPushFlow({ calmHubOptions: { calmHubUrl: 'http://hub' }, file: 'missing.json' }))
                .rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalled();
        });

        it('exits without calling the Hub when the $id is not a flow id', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue(JSON.stringify({
                $id: 'http://hub/calm/namespaces/finos/architectures/my-arch/versions/1.0.0',
                title: 'My Arch'
            }) as unknown as Uint8Array);

            await expect(runPushFlow({ calmHubOptions: { calmHubUrl: 'http://hub' }, file: 'arch.json' }))
                .rejects.toThrow('process.exit');

            expect(hubOutput.printError).toHaveBeenCalledWith(
                0, 'Document $id is for architectures, but this command pushes flows: arch.json', 'push flows arch.json', 'json'
            );
            expect(mockClient.getMappedResourceVersions).not.toHaveBeenCalled();
            expect(mockClient.createMappedResourceVersion).not.toHaveBeenCalled();
        });

        it('exits on HubClientError', async () => {
            const { mockClient, shared } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue(flowDoc() as unknown as Uint8Array);
            vi.mocked(mockClient.createMappedResourceVersion).mockRejectedValue(
                new shared.HubClientError(400, '\'title\' or \'name\' is required in the document body', `POST ${FLOW_ID}/1.0.0`)
            );

            await expect(runPushFlow({ calmHubOptions: { calmHubUrl: 'http://hub' }, file: 'flow.json' }))
                .rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(
                400, '\'title\' or \'name\' is required in the document body', expect.any(String), 'json'
            );
        });

        describe('--fail-if-modified', () => {
            it('skips an unchanged name-only flow without creating a version', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(fs.readFile).mockResolvedValue(flowDoc() as unknown as Uint8Array);
                vi.mocked(mockClient.getMappedResourceVersions).mockResolvedValue(['1.0.0', '1.1.0']);
                // Hub stores the flow as pushed: still no `title`. Normalising the local file must
                // not add one, or this compare would report a change.
                vi.mocked(mockClient.getMappedResourceByVersion).mockResolvedValue(JSON.parse(flowDoc('1.1.0')));

                await runPushFlow({ calmHubOptions: { calmHubUrl: 'http://hub' }, file: 'flow.json', failIfModified: true });

                expect(mockClient.getMappedResourceByVersion).toHaveBeenCalledWith('finos', 'my-flow', '1.1.0', 'flows');
                expect(mockClient.createMappedResourceVersion).not.toHaveBeenCalled();
                expect(fs.writeFile).not.toHaveBeenCalled();
                expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(
                    expect.objectContaining({ status: 'skipped', version: '1.1.0' })
                );
            });

            it('fails a flow that changed relative to the latest published version', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(fs.readFile).mockResolvedValue(flowDoc('1.0.0', 'Edited locally') as unknown as Uint8Array);
                vi.mocked(mockClient.getMappedResourceVersions).mockResolvedValue(['1.0.0']);
                vi.mocked(mockClient.getMappedResourceByVersion).mockResolvedValue(JSON.parse(flowDoc('1.0.0')));

                await expect(runPushFlow({ calmHubOptions: { calmHubUrl: 'http://hub' }, file: 'flow.json', failIfModified: true }))
                    .rejects.toThrow('process.exit');

                expect(mockClient.createMappedResourceVersion).not.toHaveBeenCalled();
                expect(fs.writeFile).not.toHaveBeenCalled();
                expect(hubOutput.printError).toHaveBeenCalledWith(
                    0, expect.stringContaining('has changed relative to the latest published version'), expect.any(String), 'json'
                );
            });
        });
    });

    // ── runPullFlow ────────────────────────────────────────────────────────

    describe('runPullFlow', () => {
        it('pulls a specific version by mapping and prints JSON to stdout', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceByVersion).mockResolvedValue({ 'unique-id': 'my-flow', name: 'My Flow' });
            const consoleSpy = vi.spyOn(console, 'log').mockImplementation(function () { return undefined; });

            await runPullFlow({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', mapping: 'my-flow', version: '1.0.0' });

            expect(mockClient.getMappedResourceByVersion).toHaveBeenCalledWith('finos', 'my-flow', '1.0.0', 'flows');
            expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('"name": "My Flow"'));
            consoleSpy.mockRestore();
        });

        it('pulls the latest version when no version is provided', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceLatestVersion).mockResolvedValue({ name: 'My Flow' });

            await runPullFlow({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', mapping: 'my-flow' });

            expect(mockClient.getMappedResourceLatestVersion).toHaveBeenCalledWith('finos', 'my-flow', 'flows');
            expect(mockClient.getMappedResourceByVersion).not.toHaveBeenCalled();
        });

        it('writes to file when --output is provided', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceByVersion).mockResolvedValue({ name: 'My Flow' });

            await runPullFlow({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', mapping: 'my-flow', version: '1.0.0', output: 'out.json' });

            expect(fs.writeFile).toHaveBeenCalledWith(path.resolve('out.json'), expect.stringContaining('"name": "My Flow"'), 'utf-8');
        });

        it('exits on HubClientError', async () => {
            const { mockClient, shared } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceByVersion).mockRejectedValue(
                new shared.HubClientError(404, 'Flow not found', 'GET /calm/namespaces/finos/flows/my-flow/versions/1.0.0')
            );

            await expect(runPullFlow({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', mapping: 'my-flow', version: '1.0.0' }))
                .rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(404, 'Flow not found', expect.any(String), 'json');
        });
    });

    // ── runListFlows ───────────────────────────────────────────────────────

    describe('runListFlows', () => {
        it('prints JSON array of flow ids', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getNamespaceMappings).mockResolvedValue(['flow-a', 'flow-b']);

            await runListFlows({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos' });

            expect(mockClient.getNamespaceMappings).toHaveBeenCalledWith('finos', 'flows');
            expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(['flow-a', 'flow-b']);
        });

        it('renders a single ID column when format is pretty', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getNamespaceMappings).mockResolvedValue(['flow-a']);

            await runListFlows({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', format: 'pretty' });

            expect(hubOutput.printTableSuccess).toHaveBeenCalledWith(
                [{ MAPPING: 'flow-a' }],
                [{ key: 'MAPPING', header: 'MAPPING' }]
            );
        });

        it('exits when no hub URL is available', async () => {
            await expect(runListFlows({ calmHubOptions: {}, namespace: 'finos' })).rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalled();
        });
    });

    // ── runPushTimeline ────────────────────────────────────────────────────

    describe('runPushTimeline', () => {
        const TIMELINE_ID = 'http://hub/calm/namespaces/finos/timelines/my-timeline/versions';

        function timelineDoc(version = '1.0.0', description = 'Roadmap timeline'): string {
            return JSON.stringify({
                $id: `${TIMELINE_ID}/${version}`,
                'unique-id': 'my-timeline',
                title: 'My Timeline',
                description,
                moments: []
            });
        }

        it('creates 1.0.0 for a new timeline', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue(timelineDoc() as unknown as Uint8Array);
            vi.mocked(mockClient.createMappedResourceVersion).mockResolvedValue(`${TIMELINE_ID}/1.0.0`);

            await runPushTimeline({ calmHubOptions: { calmHubUrl: 'http://hub' }, file: 'timeline.json' });

            expect(mockClient.getMappedResourceVersions).toHaveBeenCalledWith('finos', 'my-timeline', 'timelines');
            expect(mockClient.createMappedResourceVersion).toHaveBeenCalledWith(
                expect.objectContaining({
                    namespace: 'finos', mapping: 'my-timeline', type: 'timelines', version: '1.0.0', name: 'My Timeline', description: 'Roadmap timeline'
                }),
                expect.any(String)
            );
            const written = JSON.parse(vi.mocked(fs.writeFile).mock.calls[0][1] as string);
            expect(written.$id).toBe(`${TIMELINE_ID}/1.0.0`);
            expect(written.title).toBe('My Timeline');
            expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(
                expect.objectContaining({ status: 'created', mapping: 'my-timeline', namespace: 'finos', version: '1.0.0' })
            );
        });

        it('creates a bumped timeline version when versions already exist', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue(timelineDoc() as unknown as Uint8Array);
            vi.mocked(mockClient.getMappedResourceVersions).mockResolvedValue(['1.0.0', '1.1.0']);

            await runPushTimeline({ calmHubOptions: { calmHubUrl: 'http://hub' }, changeType: 'MINOR', file: 'timeline.json' });

            expect(mockClient.createMappedResourceVersion).toHaveBeenCalledWith(
                expect.objectContaining({ type: 'timelines', version: '1.2.0', name: 'My Timeline' }),
                expect.any(String)
            );
        });

        it('exits without calling the Hub when the $id is not a timeline id', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue(JSON.stringify({
                $id: 'http://hub/calm/namespaces/finos/architectures/my-arch/versions/1.0.0',
                title: 'My Arch'
            }) as unknown as Uint8Array);

            await expect(runPushTimeline({ calmHubOptions: { calmHubUrl: 'http://hub' }, file: 'arch.json' }))
                .rejects.toThrow('process.exit');

            expect(hubOutput.printError).toHaveBeenCalledWith(
                0, 'Document $id is for architectures, but this command pushes timelines: arch.json', 'push timelines arch.json', 'json'
            );
            expect(mockClient.getMappedResourceVersions).not.toHaveBeenCalled();
            expect(mockClient.createMappedResourceVersion).not.toHaveBeenCalled();
        });

        describe('--fail-if-modified', () => {
            it('skips an unchanged timeline without creating a version', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(fs.readFile).mockResolvedValue(timelineDoc() as unknown as Uint8Array);
                vi.mocked(mockClient.getMappedResourceVersions).mockResolvedValue(['1.0.0', '1.1.0']);
                vi.mocked(mockClient.getMappedResourceByVersion).mockResolvedValue(JSON.parse(timelineDoc('1.1.0')));

                await runPushTimeline({ calmHubOptions: { calmHubUrl: 'http://hub' }, file: 'timeline.json', failIfModified: true });

                expect(mockClient.getMappedResourceByVersion).toHaveBeenCalledWith('finos', 'my-timeline', '1.1.0', 'timelines');
                expect(mockClient.createMappedResourceVersion).not.toHaveBeenCalled();
                expect(fs.writeFile).not.toHaveBeenCalled();
                expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(
                    expect.objectContaining({ status: 'skipped', version: '1.1.0' })
                );
            });

            it('fails a timeline that changed relative to the latest published version', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(fs.readFile).mockResolvedValue(timelineDoc('1.0.0', 'Edited locally') as unknown as Uint8Array);
                vi.mocked(mockClient.getMappedResourceVersions).mockResolvedValue(['1.0.0']);
                vi.mocked(mockClient.getMappedResourceByVersion).mockResolvedValue(JSON.parse(timelineDoc('1.0.0')));

                await expect(runPushTimeline({ calmHubOptions: { calmHubUrl: 'http://hub' }, file: 'timeline.json', failIfModified: true }))
                    .rejects.toThrow('process.exit');

                expect(mockClient.createMappedResourceVersion).not.toHaveBeenCalled();
                expect(fs.writeFile).not.toHaveBeenCalled();
                expect(hubOutput.printError).toHaveBeenCalledWith(
                    0, expect.stringContaining('has changed relative to the latest published version'), expect.any(String), 'json'
                );
            });
        });
    });

    // ── runPullTimeline ────────────────────────────────────────────────────

    describe('runPullTimeline', () => {
        it('pulls a specific version by mapping and prints JSON to stdout', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceByVersion).mockResolvedValue({ 'unique-id': 'my-timeline', title: 'My Timeline' });
            const consoleSpy = vi.spyOn(console, 'log').mockImplementation(function () { return undefined; });

            await runPullTimeline({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', mapping: 'my-timeline', version: '1.0.0' });

            expect(mockClient.getMappedResourceByVersion).toHaveBeenCalledWith('finos', 'my-timeline', '1.0.0', 'timelines');
            expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('"title": "My Timeline"'));
            consoleSpy.mockRestore();
        });

        it('pulls the latest version when no version is provided', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceLatestVersion).mockResolvedValue({ title: 'My Timeline' });

            await runPullTimeline({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', mapping: 'my-timeline' });

            expect(mockClient.getMappedResourceLatestVersion).toHaveBeenCalledWith('finos', 'my-timeline', 'timelines');
            expect(mockClient.getMappedResourceByVersion).not.toHaveBeenCalled();
        });

        it('writes to file when --output is provided', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceByVersion).mockResolvedValue({ title: 'My Timeline' });

            await runPullTimeline({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', mapping: 'my-timeline', version: '1.0.0', output: 'out.json' });

            expect(fs.writeFile).toHaveBeenCalledWith(path.resolve('out.json'), expect.stringContaining('"title": "My Timeline"'), 'utf-8');
        });

        it('exits on HubClientError', async () => {
            const { mockClient, shared } = await getSharedMocks();
            vi.mocked(mockClient.getMappedResourceByVersion).mockRejectedValue(
                new shared.HubClientError(404, 'Timeline not found', 'GET /calm/namespaces/finos/timelines/my-timeline/versions/1.0.0')
            );

            await expect(runPullTimeline({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', mapping: 'my-timeline', version: '1.0.0' }))
                .rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(404, 'Timeline not found', expect.any(String), 'json');
        });
    });

    // ── runListTimelines ───────────────────────────────────────────────────

    describe('runListTimelines', () => {
        it('prints JSON array of timeline ids', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getNamespaceMappings).mockResolvedValue(['timeline-a', 'timeline-b']);

            await runListTimelines({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos' });

            expect(mockClient.getNamespaceMappings).toHaveBeenCalledWith('finos', 'timelines');
            expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(['timeline-a', 'timeline-b']);
        });

        it('renders a single ID column when format is pretty', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getNamespaceMappings).mockResolvedValue(['timeline-a']);

            await runListTimelines({ calmHubOptions: { calmHubUrl: 'http://hub' }, namespace: 'finos', format: 'pretty' });

            expect(hubOutput.printTableSuccess).toHaveBeenCalledWith(
                [{ MAPPING: 'timeline-a' }],
                [{ key: 'MAPPING', header: 'MAPPING' }]
            );
        });

        it('exits when no hub URL is available', async () => {
            await expect(runListTimelines({ calmHubOptions: {}, namespace: 'finos' })).rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalled();
        });
    });

    // ── printIdCreateResult ────────────────────────────────────────────────

    describe('printIdCreateResult', () => {
        it('calls printTableSuccess with STATUS/ID/LOCATION when format is pretty', () => {
            printIdCreateResult({ id: '7', location: '/api/calm/domains/7' }, 'pretty');

            expect(hubOutput.printTableSuccess).toHaveBeenCalledWith(
                [{ STATUS: 'Created', ID: '7', LOCATION: '/api/calm/domains/7' }],
                [
                    { key: 'STATUS', header: 'STATUS' },
                    { key: 'ID', header: 'ID' },
                    { key: 'LOCATION', header: 'LOCATION' }
                ]
            );
        });

        it('calls printJsonSuccess with id and location when format is json', () => {
            printIdCreateResult({ id: '7', location: '/api/calm/domains/7' }, 'json');

            expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith({ id: '7', location: '/api/calm/domains/7' });
            expect(hubOutput.printTableSuccess).not.toHaveBeenCalled();
        });
    });

    // ── runCreateDomain ────────────────────────────────────────────────────

    describe('runCreateDomain', () => {
        it('calls createDomain and prints JSON result', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.createDomain).mockResolvedValue({ name: 'risk', location: '/api/calm/domains/risk' });

            await runCreateDomain({ calmHubOptions: { calmHubUrl: 'http://hub' }, name: 'risk' });

            expect(mockClient.createDomain).toHaveBeenCalledWith('risk');
            expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith({ name: 'risk', location: '/api/calm/domains/risk' });
        });

        it('renders table when format is pretty', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.createDomain).mockResolvedValue({ name: 'risk', location: '/api/calm/domains/risk' });

            await runCreateDomain({ calmHubOptions: { calmHubUrl: 'http://hub' }, name: 'risk', format: 'pretty' });

            expect(hubOutput.printTableSuccess).toHaveBeenCalled();
        });

        it('exits on 409 conflict', async () => {
            const { mockClient, shared } = await getSharedMocks();
            vi.mocked(mockClient.createDomain).mockRejectedValue(
                new shared.HubClientError(409, 'Domain already exists', 'POST /api/calm/domains')
            );

            await expect(runCreateDomain({ calmHubOptions: { calmHubUrl: 'http://hub' }, name: 'risk' }))
                .rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(409, 'Domain already exists', expect.any(String), 'json');
        });

        it('exits when no hub URL is available', async () => {
            await expect(runCreateDomain({ calmHubOptions: {}, name: 'risk' })).rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalled();
        });
    });

    // ── runListDomains ─────────────────────────────────────────────────────

    describe('runListDomains', () => {
        it('prints JSON list of domains', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.listDomains).mockResolvedValue([{ name: 'risk' }, { name: 'compliance' }]);

            await runListDomains({ calmHubOptions: { calmHubUrl: 'http://hub' } });

            expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith([{ name: 'risk' }, { name: 'compliance' }]);
        });

        it('renders table when format is pretty', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.listDomains).mockResolvedValue([{ name: 'risk' }]);

            await runListDomains({ calmHubOptions: { calmHubUrl: 'http://hub' }, format: 'pretty' });

            expect(hubOutput.printTableSuccess).toHaveBeenCalledWith(
                [{ NAME: 'risk' }],
                [{ key: 'NAME', header: 'NAME' }]
            );
        });

        it('exits when no hub URL is available', async () => {
            await expect(runListDomains({ calmHubOptions: {} })).rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalled();
        });

        it('exits on HubClientError from listDomains', async () => {
            const { mockClient, shared } = await getSharedMocks();
            vi.mocked(mockClient.listDomains).mockRejectedValue(
                new shared.HubClientError(503, 'Service unavailable', 'GET /calm/domains')
            );

            await expect(runListDomains({ calmHubOptions: { calmHubUrl: 'http://hub' } }))
                .rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(503, 'Service unavailable', expect.any(String), 'json');
        });
    });

    // ── control document fixtures ──────────────────────────────────────────────

    const reqId = (version: string) => `http://hub/calm/domains/security/controls/access-control/requirement/versions/${version}`;
    const cfgId = (version: string) => `http://hub/calm/domains/security/controls/access-control/configurations/prod/versions/${version}`;
    const controlReqDoc = (version = '1.0.0') => JSON.stringify({ $id: reqId(version), nodes: [] });
    const controlConfigDoc = (version = '1.0.0') => JSON.stringify({ $id: cfgId(version), nodes: [] });

    // ── runPushControlRequirement ──────────────────────────────────────────────

    describe('runPushControlRequirement', () => {
        it('creates version 1.0.0 when the requirement has no versions yet', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue(controlReqDoc() as unknown as Uint8Array);
            vi.mocked(mockClient.getControlRequirementVersions).mockResolvedValue([]);
            vi.mocked(mockClient.createControlRequirementVersion).mockResolvedValue(reqId('1.0.0'));

            await runPushControlRequirement({ calmHubOptions: { calmHubUrl: 'http://hub' }, file: 'req.json' });

            expect(mockClient.getControlRequirementVersions).toHaveBeenCalledWith('security', 'access-control');
            expect(mockClient.createControlRequirementVersion).toHaveBeenCalledWith('security', 'access-control', '1.0.0', expect.any(String));
            expect(fs.writeFile).toHaveBeenCalledWith('req.json', expect.stringContaining('/requirement/versions/1.0.0'), 'utf-8');
            expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(
                expect.objectContaining({ domain: 'security', controlName: 'access-control', version: '1.0.0' })
            );
        });

        it('bumps the version when versions already exist', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue(controlReqDoc() as unknown as Uint8Array);
            vi.mocked(mockClient.getControlRequirementVersions).mockResolvedValue(['1.0.0']);
            vi.mocked(mockClient.createControlRequirementVersion).mockResolvedValue(reqId('2.0.0'));

            await runPushControlRequirement({ calmHubOptions: { calmHubUrl: 'http://hub' }, file: 'req.json', changeType: 'MAJOR' });

            expect(mockClient.createControlRequirementVersion).toHaveBeenCalledWith('security', 'access-control', '2.0.0', expect.any(String));
        });

        it('prints table when format is pretty', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue(controlReqDoc() as unknown as Uint8Array);
            vi.mocked(mockClient.getControlRequirementVersions).mockResolvedValue([]);
            vi.mocked(mockClient.createControlRequirementVersion).mockResolvedValue(reqId('1.0.0'));

            await runPushControlRequirement({ calmHubOptions: { calmHubUrl: 'http://hub' }, file: 'req.json', format: 'pretty' });

            expect(hubOutput.printTableSuccess).toHaveBeenCalledWith(
                expect.arrayContaining([expect.objectContaining({ STATUS: 'Created', DOMAIN: 'security', CONTROL: 'access-control', VERSION: '1.0.0' })]),
                expect.arrayContaining([expect.objectContaining({ key: 'DOMAIN' })])
            );
        });

        it('exits when the document $id describes a configuration, not a requirement', async () => {
            vi.mocked(fs.readFile).mockResolvedValue(controlConfigDoc() as unknown as Uint8Array);

            await expect(runPushControlRequirement({ calmHubOptions: { calmHubUrl: 'http://hub' }, file: 'req.json' }))
                .rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(
                0, expect.stringContaining('describes a control configuration, but a control requirement was expected'), expect.any(String), 'json'
            );
        });

        it('exits when the document has no parseable control $id', async () => {
            vi.mocked(fs.readFile).mockResolvedValue(JSON.stringify({ nodes: [] }) as unknown as Uint8Array);

            await expect(runPushControlRequirement({ calmHubOptions: { calmHubUrl: 'http://hub' }, file: 'req.json' }))
                .rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(
                0, expect.stringContaining('Failed to extract control document metadata'), expect.any(String), 'json'
            );
        });

        it('exits on HubClientError', async () => {
            const { mockClient, shared } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue(controlReqDoc() as unknown as Uint8Array);
            vi.mocked(mockClient.getControlRequirementVersions).mockResolvedValue([]);
            vi.mocked(mockClient.createControlRequirementVersion).mockRejectedValue(
                new shared.HubClientError(409, 'Version already exists', 'POST /calm/domains/security/controls/access-control/requirement/versions/1.0.0')
            );

            await expect(runPushControlRequirement({ calmHubOptions: { calmHubUrl: 'http://hub' }, file: 'req.json' }))
                .rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(409, 'Version already exists', expect.any(String), 'json');
        });

        describe('--fail-if-modified', () => {
            it('creates 1.0.0 for a brand-new requirement even with the flag set', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(fs.readFile).mockResolvedValue(controlReqDoc() as unknown as Uint8Array);
                vi.mocked(mockClient.getControlRequirementVersions).mockResolvedValue([]);
                vi.mocked(mockClient.createControlRequirementVersion).mockResolvedValue(reqId('1.0.0'));

                await runPushControlRequirement({ calmHubOptions: { calmHubUrl: 'http://hub' }, file: 'req.json', failIfModified: true });

                expect(mockClient.getControlRequirementVersion).not.toHaveBeenCalled();
                expect(mockClient.createControlRequirementVersion).toHaveBeenCalledWith('security', 'access-control', '1.0.0', expect.any(String));
            });

            it('skips when the requirement is unchanged from the latest published version', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(fs.readFile).mockResolvedValue(controlReqDoc() as unknown as Uint8Array);
                vi.mocked(mockClient.getControlRequirementVersions).mockResolvedValue(['1.0.0']);
                // Stored doc normalised to its latest version (only the $id version differs from disk).
                vi.mocked(mockClient.getControlRequirementVersion).mockResolvedValue({ $id: reqId('1.0.0'), nodes: [] });

                await runPushControlRequirement({ calmHubOptions: { calmHubUrl: 'http://hub' }, file: 'req.json', failIfModified: true });

                expect(mockClient.getControlRequirementVersion).toHaveBeenCalledWith('security', 'access-control', '1.0.0');
                expect(mockClient.createControlRequirementVersion).not.toHaveBeenCalled();
                expect(fs.writeFile).not.toHaveBeenCalled();
                expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(
                    expect.objectContaining({ status: 'skipped', version: '1.0.0' })
                );
            });

            it('fails when the requirement has changed relative to the latest published version', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(fs.readFile).mockResolvedValue(controlReqDoc() as unknown as Uint8Array);
                vi.mocked(mockClient.getControlRequirementVersions).mockResolvedValue(['1.0.0']);
                vi.mocked(mockClient.getControlRequirementVersion).mockResolvedValue({ $id: reqId('1.0.0'), nodes: [{ 'unique-id': 'changed' }] });

                await expect(runPushControlRequirement({ calmHubOptions: { calmHubUrl: 'http://hub' }, file: 'req.json', failIfModified: true }))
                    .rejects.toThrow('process.exit');

                expect(mockClient.createControlRequirementVersion).not.toHaveBeenCalled();
                expect(hubOutput.printError).toHaveBeenCalledWith(
                    0, expect.stringContaining('has changed relative to the latest published version'), expect.any(String), 'json'
                );
            });
        });
    });

    // ── runPushControlConfiguration ────────────────────────────────────────────

    describe('runPushControlConfiguration', () => {
        it('creates version 1.0.0 when the configuration has no versions yet', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue(controlConfigDoc() as unknown as Uint8Array);
            vi.mocked(mockClient.getControlConfigurationVersions).mockResolvedValue([]);
            vi.mocked(mockClient.createControlConfigurationVersion).mockResolvedValue(cfgId('1.0.0'));

            await runPushControlConfiguration({ calmHubOptions: { calmHubUrl: 'http://hub' }, file: 'config.json' });

            expect(mockClient.getControlConfigurationVersions).toHaveBeenCalledWith('security', 'access-control', 'prod');
            expect(mockClient.createControlConfigurationVersion).toHaveBeenCalledWith('security', 'access-control', 'prod', '1.0.0', expect.any(String));
            expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(
                expect.objectContaining({ domain: 'security', controlName: 'access-control', configName: 'prod', version: '1.0.0' })
            );
        });

        it('bumps the version when versions already exist', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue(controlConfigDoc() as unknown as Uint8Array);
            vi.mocked(mockClient.getControlConfigurationVersions).mockResolvedValue(['1.0.0']);
            vi.mocked(mockClient.createControlConfigurationVersion).mockResolvedValue(cfgId('2.0.0'));

            await runPushControlConfiguration({ calmHubOptions: { calmHubUrl: 'http://hub' }, file: 'config.json', changeType: 'MAJOR' });

            expect(mockClient.createControlConfigurationVersion).toHaveBeenCalledWith('security', 'access-control', 'prod', '2.0.0', expect.any(String));
        });

        it('prints table with CONFIG column when format is pretty', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(fs.readFile).mockResolvedValue(controlConfigDoc() as unknown as Uint8Array);
            vi.mocked(mockClient.getControlConfigurationVersions).mockResolvedValue([]);
            vi.mocked(mockClient.createControlConfigurationVersion).mockResolvedValue(cfgId('1.0.0'));

            await runPushControlConfiguration({ calmHubOptions: { calmHubUrl: 'http://hub' }, file: 'config.json', format: 'pretty' });

            expect(hubOutput.printTableSuccess).toHaveBeenCalledWith(
                expect.arrayContaining([expect.objectContaining({ STATUS: 'Created', DOMAIN: 'security', CONTROL: 'access-control', CONFIG: 'prod', VERSION: '1.0.0' })]),
                expect.arrayContaining([expect.objectContaining({ key: 'CONFIG' })])
            );
        });

        it('exits when the document $id describes a requirement, not a configuration', async () => {
            vi.mocked(fs.readFile).mockResolvedValue(controlReqDoc() as unknown as Uint8Array);

            await expect(runPushControlConfiguration({ calmHubOptions: { calmHubUrl: 'http://hub' }, file: 'config.json' }))
                .rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(
                0, expect.stringContaining('describes a control requirement, but a control configuration was expected'), expect.any(String), 'json'
            );
        });

        describe('--fail-if-modified', () => {
            it('skips when the configuration is unchanged from the latest published version', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(fs.readFile).mockResolvedValue(controlConfigDoc() as unknown as Uint8Array);
                vi.mocked(mockClient.getControlConfigurationVersions).mockResolvedValue(['1.0.0']);
                vi.mocked(mockClient.getControlConfigurationVersion).mockResolvedValue({ $id: cfgId('1.0.0'), nodes: [] });

                await runPushControlConfiguration({ calmHubOptions: { calmHubUrl: 'http://hub' }, file: 'config.json', failIfModified: true });

                expect(mockClient.getControlConfigurationVersion).toHaveBeenCalledWith('security', 'access-control', 'prod', '1.0.0');
                expect(mockClient.createControlConfigurationVersion).not.toHaveBeenCalled();
                expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(
                    expect.objectContaining({ status: 'skipped', configName: 'prod', version: '1.0.0' })
                );
            });

            it('fails when the configuration has changed relative to the latest published version', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(fs.readFile).mockResolvedValue(controlConfigDoc() as unknown as Uint8Array);
                vi.mocked(mockClient.getControlConfigurationVersions).mockResolvedValue(['1.0.0']);
                vi.mocked(mockClient.getControlConfigurationVersion).mockResolvedValue({ $id: cfgId('1.0.0'), nodes: [{ 'unique-id': 'changed' }] });

                await expect(runPushControlConfiguration({ calmHubOptions: { calmHubUrl: 'http://hub' }, file: 'config.json', failIfModified: true }))
                    .rejects.toThrow('process.exit');

                expect(mockClient.createControlConfigurationVersion).not.toHaveBeenCalled();
                expect(hubOutput.printError).toHaveBeenCalledWith(
                    0, expect.stringContaining('has changed relative to the latest published version'), expect.any(String), 'json'
                );
            });
        });
    });

    // ── runPullControlRequirement ──────────────────────────────────────────────

    describe('runPullControlRequirement', () => {
        it('pulls the latest version when no version is provided', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getControlRequirementVersions).mockResolvedValue(['1.0.0', '2.0.0']);
            vi.mocked(mockClient.getControlRequirementVersion).mockResolvedValue({ id: 1 });
            const consoleSpy = vi.spyOn(console, 'log').mockImplementation(function () { return undefined; });

            await runPullControlRequirement({ calmHubOptions: { calmHubUrl: 'http://hub' }, domain: 'security', controlName: 'access-control' });

            expect(mockClient.getControlRequirementVersion).toHaveBeenCalledWith('security', 'access-control', '2.0.0');
            expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('"id": 1'));
            consoleSpy.mockRestore();
        });

        it('pulls a specific version when provided', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getControlRequirementVersion).mockResolvedValue({ id: 1 });

            await runPullControlRequirement({ calmHubOptions: { calmHubUrl: 'http://hub' }, domain: 'security', controlName: 'access-control', version: '1.0.0' });

            expect(mockClient.getControlRequirementVersion).toHaveBeenCalledWith('security', 'access-control', '1.0.0');
            expect(mockClient.getControlRequirementVersions).not.toHaveBeenCalled();
        });

        it('writes to file when --output is provided', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getControlRequirementVersion).mockResolvedValue({ id: 1 });

            await runPullControlRequirement({ calmHubOptions: { calmHubUrl: 'http://hub' }, domain: 'security', controlName: 'access-control', version: '1.0.0', output: 'out.json' });

            expect(fs.writeFile).toHaveBeenCalledWith(path.resolve('out.json'), expect.any(String), 'utf-8');
        });

        it('exits when there are no versions to pull', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getControlRequirementVersions).mockResolvedValue([]);

            await expect(runPullControlRequirement({ calmHubOptions: { calmHubUrl: 'http://hub' }, domain: 'security', controlName: 'access-control' }))
                .rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalled();
        });

        it('exits on HubClientError', async () => {
            const { mockClient, shared } = await getSharedMocks();
            vi.mocked(mockClient.getControlRequirementVersion).mockRejectedValue(
                new shared.HubClientError(404, 'Not found', 'GET /calm/domains/security/controls/access-control/requirement/versions/1.0.0')
            );

            await expect(runPullControlRequirement({ calmHubOptions: { calmHubUrl: 'http://hub' }, domain: 'security', controlName: 'access-control', version: '1.0.0' }))
                .rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(404, 'Not found', expect.any(String), 'json');
        });
    });

    // ── runPullControlConfiguration ────────────────────────────────────────────

    describe('runPullControlConfiguration', () => {
        it('pulls the latest version when no version is provided', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getControlConfigurationVersions).mockResolvedValue(['1.0.0', '2.0.0']);
            vi.mocked(mockClient.getControlConfigurationVersion).mockResolvedValue({ id: 5 });

            await runPullControlConfiguration({ calmHubOptions: { calmHubUrl: 'http://hub' }, domain: 'security', controlName: 'access-control', configName: 'prod' });

            expect(mockClient.getControlConfigurationVersion).toHaveBeenCalledWith('security', 'access-control', 'prod', '2.0.0');
        });

        it('pulls a specific version when provided', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.getControlConfigurationVersion).mockResolvedValue({ id: 5 });

            await runPullControlConfiguration({ calmHubOptions: { calmHubUrl: 'http://hub' }, domain: 'security', controlName: 'access-control', configName: 'prod', version: '1.0.0' });

            expect(mockClient.getControlConfigurationVersion).toHaveBeenCalledWith('security', 'access-control', 'prod', '1.0.0');
            expect(mockClient.getControlConfigurationVersions).not.toHaveBeenCalled();
        });

        it('exits on HubClientError', async () => {
            const { mockClient, shared } = await getSharedMocks();
            vi.mocked(mockClient.getControlConfigurationVersion).mockRejectedValue(
                new shared.HubClientError(404, 'Not found', 'GET /calm/domains/security/controls/access-control/configurations/prod/versions/1.0.0')
            );

            await expect(runPullControlConfiguration({ calmHubOptions: { calmHubUrl: 'http://hub' }, domain: 'security', controlName: 'access-control', configName: 'prod', version: '1.0.0' }))
                .rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(404, 'Not found', expect.any(String), 'json');
        });
    });

    // ── runListControls ────────────────────────────────────────────────────────

    describe('runListControls', () => {
        it('prints JSON array of control summaries', async () => {
            const { mockClient } = await getSharedMocks();
            const controls = [{ id: '19', name: 'rate-limit', description: 'rate limit is needed' }];
            vi.mocked(mockClient.listControls).mockResolvedValue(controls);

            await runListControls({ calmHubOptions: { calmHubUrl: 'http://hub' }, domain: 'security' });

            expect(mockClient.listControls).toHaveBeenCalledWith('security');
            expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(controls);
        });

        it('renders a NAME/ID/DESCRIPTION table when format is pretty', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.listControls).mockResolvedValue([{ id: '19', name: 'rate-limit', description: 'rate limit is needed' }]);

            await runListControls({ calmHubOptions: { calmHubUrl: 'http://hub' }, domain: 'security', format: 'pretty' });

            expect(hubOutput.printTableSuccess).toHaveBeenCalledWith(
                [{ NAME: 'rate-limit', ID: '19', DESCRIPTION: 'rate limit is needed' }],
                [
                    { key: 'NAME', header: 'NAME' },
                    { key: 'ID', header: 'ID' },
                    { key: 'DESCRIPTION', header: 'DESCRIPTION' }
                ]
            );
        });

        it('exits when no hub URL is available', async () => {
            await expect(runListControls({ calmHubOptions: {}, domain: 'security' })).rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalled();
        });

        it('exits on HubClientError', async () => {
            const { mockClient, shared } = await getSharedMocks();
            vi.mocked(mockClient.listControls).mockRejectedValue(
                new shared.HubClientError(500, 'Internal server error', 'GET /calm/domains/security/controls')
            );

            await expect(runListControls({ calmHubOptions: { calmHubUrl: 'http://hub' }, domain: 'security' }))
                .rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(500, 'Internal server error', expect.any(String), 'json');
        });
    });

    // ── runListControlConfigurations ───────────────────────────────────────────

    describe('runListControlConfigurations', () => {
        it('prints JSON array of configuration summaries', async () => {
            const { mockClient } = await getSharedMocks();
            const configs = [{ id: '1', name: 'prod' }, { id: '2', name: 'dev' }];
            vi.mocked(mockClient.listControlConfigurations).mockResolvedValue(configs);

            await runListControlConfigurations({ calmHubOptions: { calmHubUrl: 'http://hub' }, domain: 'security', controlName: 'access-control' });

            expect(mockClient.listControlConfigurations).toHaveBeenCalledWith('security', 'access-control');
            expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(configs);
        });

        it('renders a NAME/ID/DESCRIPTION table when format is pretty', async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.listControlConfigurations).mockResolvedValue([{ id: '1', name: 'prod' }]);

            await runListControlConfigurations({ calmHubOptions: { calmHubUrl: 'http://hub' }, domain: 'security', controlName: 'access-control', format: 'pretty' });

            expect(hubOutput.printTableSuccess).toHaveBeenCalledWith(
                [{ NAME: 'prod', ID: '1', DESCRIPTION: '' }],
                [
                    { key: 'NAME', header: 'NAME' },
                    { key: 'ID', header: 'ID' },
                    { key: 'DESCRIPTION', header: 'DESCRIPTION' }
                ]
            );
        });

        it('exits on HubClientError', async () => {
            const { mockClient, shared } = await getSharedMocks();
            vi.mocked(mockClient.listControlConfigurations).mockRejectedValue(
                new shared.HubClientError(500, 'Internal server error', 'GET /calm/domains/security/controls/access-control/configurations')
            );

            await expect(runListControlConfigurations({ calmHubOptions: { calmHubUrl: 'http://hub' }, domain: 'security', controlName: 'access-control' }))
                .rejects.toThrow('process.exit');
            expect(hubOutput.printError).toHaveBeenCalledWith(500, 'Internal server error', expect.any(String), 'json');
        });
    });


    // ── extensions ───────────────────────────────────────────────────────────

    describe('extensions', () => {
        const hub = { calmHubUrl: 'http://hub' };
        const extension = {
            id: 'example',
            version: '0.1.0',
            hubApi: 0,
            name: 'Example services',
            description: 'Lists services',
            routes: [
                { id: 'namespace-services', method: 'GET', path: '/namespaces/{namespace}/services', scope: 'read' },
                { id: 'add-service', method: 'POST', path: '/namespaces/{namespace}/services', scope: 'write' },
            ],
            commands: {
                'add-service': {
                    route: 'add-service',
                    description: 'Record a service',
                    input: {
                        type: 'object',
                        properties: {
                            namespace: { type: 'string' },
                            name: { type: 'string' },
                            replicas: { type: 'integer' },
                            ratio: { type: 'number' },
                            enabled: { type: 'boolean' },
                            tags: { type: 'array' },
                            note: { type: ['string', 'null'] },
                            owner: { type: ['object', 'null'] },
                        },
                    },
                    destructive: false,
                },
                'list-services': { route: 'namespace-services', input: { type: 'object' }, output: { type: 'object' } },
            },
        };
        let stdoutSpy: ReturnType<typeof vi.spyOn>;

        beforeEach(async () => {
            const { mockClient } = await getSharedMocks();
            vi.mocked(mockClient.listExtensions).mockResolvedValue([extension]);
            vi.mocked(mockClient.callExtension).mockResolvedValue({ status: 200, contentType: 'application/json', data: { ok: true } });
            stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
        });

        afterEach(() => {
            stdoutSpy.mockRestore();
        });

        describe('runListExtensions', () => {
            it('prints the extensions as JSON', async () => {
                await runListExtensions({ calmHubOptions: hub });

                expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith([extension]);
            });

            it('renders an ID/VERSION/NAME/COMMANDS table when format is pretty', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(mockClient.listExtensions).mockResolvedValue([extension, { id: 'bare', hubApi: 0 }]);

                await runListExtensions({ calmHubOptions: hub, format: 'pretty' });

                expect(hubOutput.printTableSuccess).toHaveBeenCalledWith(
                    [
                        { ID: 'example', VERSION: '0.1.0', NAME: 'Example services', COMMANDS: 'add-service, list-services' },
                        { ID: 'bare', VERSION: '', NAME: '', COMMANDS: '' },
                    ],
                    [
                        { key: 'ID', header: 'ID' },
                        { key: 'VERSION', header: 'VERSION' },
                        { key: 'NAME', header: 'NAME' },
                        { key: 'COMMANDS', header: 'COMMANDS' }
                    ]
                );
            });

            it('exits when no hub URL is available', async () => {
                await expect(runListExtensions({ calmHubOptions: {} })).rejects.toThrow('process.exit');
                expect(hubOutput.printError).toHaveBeenCalled();
            });

            it('exits on HubClientError', async () => {
                const { mockClient, shared } = await getSharedMocks();
                vi.mocked(mockClient.listExtensions).mockRejectedValue(new shared.HubClientError(401, 'Not signed in', 'GET /api/calm/extensions'));

                await expect(runListExtensions({ calmHubOptions: hub, format: 'pretty' })).rejects.toThrow('process.exit');
                expect(hubOutput.printError).toHaveBeenCalledWith(401, 'Not signed in', 'GET /api/calm/extensions', 'pretty');
            });
        });

        describe('runDescribeExtension', () => {
            it('prints the extension as JSON', async () => {
                await runDescribeExtension({ calmHubOptions: hub, id: 'example' });

                expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(extension);
            });

            it('prints a command with the method, path and scope of its route', async () => {
                await runDescribeExtension({ calmHubOptions: hub, id: 'example', command: 'list-services' });

                expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith({
                    extension: 'example',
                    command: 'list-services',
                    route: 'namespace-services',
                    input: { type: 'object' },
                    output: { type: 'object' },
                    method: 'GET',
                    path: '/namespaces/{namespace}/services',
                    scope: 'read',
                    readOnly: true,
                });
            });

            it('marks a GET route as read-only, as MCP does, and a write route only when it is readOnly', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(mockClient.listExtensions).mockResolvedValue([{
                    ...extension,
                    routes: [{ ...extension.routes[0], method: 'get' }, { ...extension.routes[1], readOnly: true }],
                }]);

                await runDescribeExtension({ calmHubOptions: hub, id: 'example', command: 'list-services' });
                await runDescribeExtension({ calmHubOptions: hub, id: 'example', command: 'add-service' });

                expect(hubOutput.printJsonSuccess).toHaveBeenNthCalledWith(1, expect.objectContaining({ readOnly: true }));
                expect(hubOutput.printJsonSuccess).toHaveBeenNthCalledWith(2, expect.objectContaining({ readOnly: true }));
            });

            it('renders the commands of the extension when format is pretty', async () => {
                const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);

                await runDescribeExtension({ calmHubOptions: hub, id: 'example', format: 'pretty' });

                expect(log).toHaveBeenCalledWith('Example services (example 0.1.0)');
                expect(log).toHaveBeenCalledWith('Lists services');
                expect(hubOutput.printTableSuccess).toHaveBeenCalledWith(
                    [
                        { COMMAND: 'add-service', METHOD: 'POST', PATH: '/namespaces/{namespace}/services', DESCRIPTION: 'Record a service' },
                        { COMMAND: 'list-services', METHOD: 'GET', PATH: '/namespaces/{namespace}/services', DESCRIPTION: '' },
                    ],
                    expect.any(Array)
                );
                log.mockRestore();
            });

            it('renders a command and its schemas when format is pretty', async () => {
                const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);

                await runDescribeExtension({ calmHubOptions: hub, id: 'example', command: 'add-service', format: 'pretty' });

                expect(hubOutput.printTableSuccess).toHaveBeenCalledWith(
                    [
                        { FIELD: 'command', VALUE: 'add-service' },
                        { FIELD: 'description', VALUE: 'Record a service' },
                        { FIELD: 'method', VALUE: 'POST' },
                        { FIELD: 'path', VALUE: '/namespaces/{namespace}/services' },
                        { FIELD: 'scope', VALUE: 'write' },
                        { FIELD: 'readOnly', VALUE: 'false' },
                        { FIELD: 'destructive', VALUE: 'false' },
                    ],
                    [{ key: 'FIELD', header: 'FIELD' }, { key: 'VALUE', header: 'VALUE' }]
                );
                expect(log).toHaveBeenCalledWith('\nInput schema:');
                expect(log).not.toHaveBeenCalledWith('\nOutput schema:');
                log.mockRestore();
            });

            it('exits with 404 when the extension is not enabled', async () => {
                await expect(runDescribeExtension({ calmHubOptions: hub, id: 'missing' })).rejects.toThrow('process.exit');

                expect(hubOutput.printError).toHaveBeenCalledWith(
                    404, 'Extension \'missing\' is not enabled on this CALM Hub', 'GET /api/calm/extensions', 'json');
            });

            it('exits with 404 and lists the commands when the command is unknown', async () => {
                await expect(runDescribeExtension({ calmHubOptions: hub, id: 'example', command: 'nope' })).rejects.toThrow('process.exit');

                expect(hubOutput.printError).toHaveBeenCalledWith(
                    404,
                    'Extension \'example\' has no command \'nope\' that this CALM Hub can run. Commands: add-service, list-services',
                    'GET /api/calm/extensions',
                    'json'
                );
            });

            it('does not treat an Object prototype key as a command', async () => {
                await expect(runDescribeExtension({ calmHubOptions: hub, id: 'example', command: 'toString' })).rejects.toThrow('process.exit');

                expect(hubOutput.printError).toHaveBeenCalledWith(404, expect.stringContaining('no command \'toString\''), expect.any(String), 'json');
            });

            it('says so when the extension has no commands', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(mockClient.listExtensions).mockResolvedValue([{ id: 'bare', hubApi: 0 }]);

                await expect(runDescribeExtension({ calmHubOptions: hub, id: 'bare', command: 'x' })).rejects.toThrow('process.exit');

                expect(hubOutput.printError).toHaveBeenCalledWith(404, expect.stringContaining('It has no commands.'), expect.any(String), 'json');
            });

            it('exits when a command names a route that the extension does not list', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(mockClient.listExtensions).mockResolvedValue([{ id: 'odd', hubApi: 0, commands: { run: { route: 'gone' } } }]);

                await expect(runDescribeExtension({ calmHubOptions: hub, id: 'odd', command: 'run' })).rejects.toThrow('process.exit');

                expect(hubOutput.printError).toHaveBeenCalledWith(
                    0, 'Command \'run\' names route \'gone\', which extension \'odd\' does not list', 'GET /api/calm/extensions', 'json');
            });
        });

        describe('runExtensionCommand', () => {
            const addService = extension.routes[1];

            it('calls the route of the command with the input file and prints a JSON reply', async () => {
                vi.mocked(fs.readFile).mockResolvedValue('{"namespace":"finos","name":"payments"}' as unknown as Uint8Array);
                const { mockClient } = await getSharedMocks();

                await runExtensionCommand({ calmHubOptions: hub, id: 'example', command: 'add-service', input: 'in.json' });

                expect(fs.readFile).toHaveBeenCalledWith('in.json', 'utf-8');
                expect(mockClient.callExtension).toHaveBeenCalledWith(extension, addService, { namespace: 'finos', name: 'payments' }, { timeoutMs: undefined });
                expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith({ ok: true });
            });

            it('reads the input from stdin for -', async () => {
                const stdin = vi.spyOn(process, 'stdin', 'get').mockReturnValue(
                    Readable.from([Buffer.from('{"namespace":'), '"finos"}']) as unknown as typeof process.stdin);
                const { mockClient } = await getSharedMocks();

                await runExtensionCommand({ calmHubOptions: hub, id: 'example', command: 'list-services', input: '-' });

                expect(mockClient.callExtension).toHaveBeenCalledWith(extension, extension.routes[0], { namespace: 'finos' }, { timeoutMs: undefined });
                stdin.mockRestore();
            });

            it('sends an empty input when there is no --input or --arg', async () => {
                const { mockClient } = await getSharedMocks();

                await runExtensionCommand({ calmHubOptions: hub, id: 'example', command: 'list-services' });

                expect(mockClient.callExtension).toHaveBeenCalledWith(extension, extension.routes[0], {}, { timeoutMs: undefined });
            });

            it('sets --arg values over the input, with the types that the input schema declares', async () => {
                vi.mocked(fs.readFile).mockResolvedValue('{"namespace":"other","name":"payments"}' as unknown as Uint8Array);
                const { mockClient } = await getSharedMocks();

                await runExtensionCommand({
                    calmHubOptions: hub, id: 'example', command: 'add-service', input: 'in.json',
                    args: ['namespace=finos', 'replicas=3', 'enabled=true', 'tags=["a"]', 'note=null', 'owner={"team":"x"}', 'extra=1'],
                });

                expect(mockClient.callExtension).toHaveBeenCalledWith(extension, addService, {
                    namespace: 'finos', name: 'payments', replicas: 3, enabled: true, tags: ['a'], note: 'null', owner: { team: 'x' }, extra: '1',
                }, { timeoutMs: undefined });
            });

            it.each([
                ['replicas', '9007199254740993'], ['replicas', '0x10'], ['replicas', '1e3'], ['replicas', '1.0'], ['replicas', '1.5'],
                ['replicas', '-0'], ['replicas', '+5'], ['ratio', '0x10'], ['ratio', '1e3'], ['ratio', '9007199254740993'], ['ratio', '.5'],
                ['ratio', 'NaN'], ['ratio', 'Infinity'], ['ratio', '-Infinity'],
            ])('keeps --arg %s=%s as a string, so that its value does not change', async (key, value) => {
                const { mockClient } = await getSharedMocks();

                await runExtensionCommand({ calmHubOptions: hub, id: 'example', command: 'add-service', args: [`${key}=${value}`] });

                expect(vi.mocked(mockClient.callExtension).mock.calls[0][2]).toEqual({ [key]: value });
            });

            it.each([
                ['replicas', '9007199254740991', 9007199254740991], ['replicas', '-3', -3], ['replicas', ' 7 ', 7],
                ['ratio', '1.5', 1.5], ['ratio', '0.000001', 0.000001], ['ratio', '9007199254740992', 9007199254740992],
            ])('converts --arg %s=%s to a number', async (key, value, number) => {
                const { mockClient } = await getSharedMocks();

                await runExtensionCommand({ calmHubOptions: hub, id: 'example', command: 'add-service', args: [`${key}=${value}`] });

                expect(vi.mocked(mockClient.callExtension).mock.calls[0][2]).toEqual({ [key]: number });
            });

            it('exits without a call when --arg sets __proto__', async () => {
                const { mockClient } = await getSharedMocks();

                await expect(runExtensionCommand({ calmHubOptions: hub, id: 'example', command: 'add-service', args: ['__proto__=x'] }))
                    .rejects.toThrow('process.exit');

                expect(hubOutput.printError).toHaveBeenCalledWith(0, '--arg cannot set __proto__. Use --input to send it', 'ext example add-service', 'json');
                expect(mockClient.listExtensions).not.toHaveBeenCalled();
            });

            it('sends __proto__ from the input file as an input property', async () => {
                vi.mocked(fs.readFile).mockResolvedValue('{"__proto__":"x"}' as unknown as Uint8Array);
                const { mockClient } = await getSharedMocks();

                await runExtensionCommand({ calmHubOptions: hub, id: 'example', command: 'add-service', input: 'in.json', args: ['name=a'] });

                const input = vi.mocked(mockClient.callExtension).mock.calls[0][2];
                expect(Object.prototype.hasOwnProperty.call(input, '__proto__')).toBe(true);
                expect(input.name).toBe('a');
            });

            it.each([['90', 90000], ['0.5', 500], ['1.0001', 1001], [' 2147483 ', 2147483000]])('passes --timeout %s as %d ms', async (timeout, timeoutMs) => {
                const { mockClient } = await getSharedMocks();

                await runExtensionCommand({ calmHubOptions: hub, id: 'example', command: 'list-services', timeout });

                expect(mockClient.callExtension).toHaveBeenCalledWith(extension, extension.routes[0], {}, { timeoutMs });
            });

            it.each(['0', '-1', 'soon', '', 'Infinity', '2147483.001', '2147484', '0x10', '1e3'])('exits without a call when --timeout is %j', async (timeout) => {
                const { mockClient } = await getSharedMocks();

                await expect(runExtensionCommand({ calmHubOptions: hub, id: 'example', command: 'list-services', timeout }))
                    .rejects.toThrow('process.exit');

                expect(hubOutput.printError).toHaveBeenCalledWith(
                    0, `--timeout must be a positive number of seconds: ${timeout}`, 'ext example list-services', 'json');
                expect(mockClient.listExtensions).not.toHaveBeenCalled();
            });

            it('keeps an --arg value as a string when it does not convert, for the extension to reject', async () => {
                const { mockClient } = await getSharedMocks();

                await runExtensionCommand({
                    calmHubOptions: hub, id: 'example', command: 'add-service',
                    args: ['namespace=finos', 'replicas=many', 'enabled=yes', 'tags=[oops', 'name=a=b', 'replicas2= '],
                });

                expect(mockClient.callExtension).toHaveBeenCalledWith(extension, addService, {
                    namespace: 'finos', replicas: 'many', enabled: 'yes', tags: '[oops', name: 'a=b', replicas2: ' ',
                }, { timeoutMs: undefined });
            });

            it('writes a text reply as is, with one final newline', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(mockClient.callExtension).mockResolvedValue({ status: 200, contentType: 'text/plain', data: 'done' });

                await runExtensionCommand({ calmHubOptions: hub, id: 'example', command: 'list-services' });

                expect(stdoutSpy).toHaveBeenCalledWith('done\n');
                expect(hubOutput.printJsonSuccess).not.toHaveBeenCalled();
            });

            it('writes nothing for an empty reply', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(mockClient.callExtension).mockResolvedValue({ status: 204, data: '' });

                await runExtensionCommand({ calmHubOptions: hub, id: 'example', command: 'list-services' });

                expect(stdoutSpy).not.toHaveBeenCalled();
                expect(hubOutput.printJsonSuccess).not.toHaveBeenCalled();
            });

            it('prints the error body as Hub sent it', async () => {
                const { mockClient, shared } = await getSharedMocks();
                const body = { error: 'Input is not valid', details: [{ path: '/name' }] };
                vi.mocked(mockClient.callExtension).mockRejectedValue(new shared.HubClientError(400, 'Input is not valid', 'POST /x', body));

                await expect(runExtensionCommand({ calmHubOptions: hub, id: 'example', command: 'add-service', format: 'pretty' }))
                    .rejects.toThrow('process.exit');

                expect(hubOutput.printError).toHaveBeenCalledWith(400, 'Input is not valid', 'POST /x', 'pretty', body);
            });

            it('exits when the input file cannot be read', async () => {
                vi.mocked(fs.readFile).mockRejectedValue(new Error('ENOENT'));

                await expect(runExtensionCommand({ calmHubOptions: hub, id: 'example', command: 'add-service', input: 'missing.json' }))
                    .rejects.toThrow('process.exit');

                expect(hubOutput.printError).toHaveBeenCalledWith(0, 'Could not read file: missing.json', 'ext example add-service', 'json');
            });

            it('exits when the input is not JSON', async () => {
                vi.mocked(fs.readFile).mockResolvedValue('{' as unknown as Uint8Array);

                await expect(runExtensionCommand({ calmHubOptions: hub, id: 'example', command: 'add-service', input: 'in.json' }))
                    .rejects.toThrow('process.exit');

                expect(hubOutput.printError).toHaveBeenCalledWith(0, 'Input is not valid JSON: in.json', 'ext example add-service', 'json');
            });

            it.each(['[]', '"text"', 'null'])('exits when the input is %s, not an object', async (content) => {
                vi.mocked(fs.readFile).mockResolvedValue(content as unknown as Uint8Array);
                const { mockClient } = await getSharedMocks();

                await expect(runExtensionCommand({ calmHubOptions: hub, id: 'example', command: 'add-service', input: 'in.json' }))
                    .rejects.toThrow('process.exit');

                expect(hubOutput.printError).toHaveBeenCalledWith(0, 'Input must be a JSON object', 'ext example add-service', 'json');
                expect(mockClient.listExtensions).not.toHaveBeenCalled();
            });

            it.each(['novalue', '=value'])('exits when --arg %s has no key=value form', async (arg) => {
                const { mockClient } = await getSharedMocks();

                await expect(runExtensionCommand({ calmHubOptions: hub, id: 'example', command: 'add-service', args: [arg] }))
                    .rejects.toThrow('process.exit');

                expect(hubOutput.printError).toHaveBeenCalledWith(0, `--arg must have the form key=value: ${arg}`, 'ext example add-service', 'json');
                expect(mockClient.listExtensions).not.toHaveBeenCalled();
            });

            it('exits without a call when the command is unknown', async () => {
                const { mockClient } = await getSharedMocks();

                await expect(runExtensionCommand({ calmHubOptions: hub, id: 'example', command: 'nope' })).rejects.toThrow('process.exit');

                expect(mockClient.callExtension).not.toHaveBeenCalled();
                expect(hubOutput.printError).toHaveBeenCalledWith(404, expect.stringContaining('no command \'nope\''), expect.any(String), 'json');
            });
        });
    });
    // ── conventions ────────────────────────────────────────────────────────────────

    describe('conventions', () => {
        const hub = { calmHubUrl: 'http://hub' };
        const base = '/api/calm/namespaces/org.team/conventions/c4-mapping';
        const mapping = { 'unique-id': 'acme', 'node-types': { 'aws:lambda': 'container' }, nesting: 'demote' };
        const pushOptions = { calmHubOptions: hub, conventionType: 'c4-mapping', file: 'acme.json', namespace: 'org.team' };

        beforeEach(() => {
            vi.mocked(fs.readFile).mockResolvedValue(JSON.stringify(mapping, null, 2) as unknown as Uint8Array);
        });

        describe('runPushConvention', () => {
            it('creates a convention named by its unique-id and reads its ID from the Location', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(mockClient.listConventions).mockResolvedValue([{ id: 2, name: 'other', versionCount: 1 }]);
                vi.mocked(mockClient.createConvention).mockResolvedValue(`${base}/17/versions/1.0.0`);

                await runPushConvention({ ...pushOptions, description: 'Acme mapping' });

                expect(mockClient.createConvention).toHaveBeenCalledWith('org.team', 'c4-mapping',
                    { name: 'acme', description: 'Acme mapping', conventionJson: JSON.stringify(mapping) });
                expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith({
                    status: 'created', namespace: 'org.team', conventionType: 'c4-mapping', id: 17, name: 'acme',
                    version: '1.0.0', location: `${base}/17/versions/1.0.0`, default: false
                });
            });

            it('adds the next version after the latest one when the content changed', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(mockClient.listConventions).mockResolvedValue([{ id: 3, name: 'acme', versionCount: 2 }]);
                vi.mocked(mockClient.getConventionVersions).mockResolvedValue(['1.0.0', '1.2.0']);
                vi.mocked(mockClient.getConventionVersion).mockResolvedValue({ ...mapping, nesting: 'strict' });
                vi.mocked(mockClient.createConventionVersion).mockResolvedValue(`${base}/3/versions/1.3.0`);

                await runPushConvention({ ...pushOptions, changeType: 'MINOR' });

                expect(mockClient.getConventionVersion).toHaveBeenCalledWith('org.team', 'c4-mapping', 3, '1.2.0');
                expect(mockClient.createConventionVersion).toHaveBeenCalledWith('org.team', 'c4-mapping', 3, '1.3.0', expect.objectContaining({ name: 'acme' }));
                expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(expect.objectContaining({ status: 'created', id: 3, version: '1.3.0' }));
            });

            it('skips an unchanged convention, whatever its key order, and can still set it as the default', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(mockClient.listConventions).mockResolvedValue([{ id: 3, name: 'acme', versionCount: 1 }]);
                vi.mocked(mockClient.getConventionVersions).mockResolvedValue(['1.0.0']);
                vi.mocked(mockClient.getConventionVersion).mockResolvedValue({ nesting: 'demote', 'node-types': { 'aws:lambda': 'container' }, 'unique-id': 'acme' });

                await runPushConvention({ ...pushOptions, calmHubOptions: { calmHubUrl: 'http://hub/' }, setDefault: true });

                expect(mockClient.createConventionVersion).not.toHaveBeenCalled();
                expect(mockClient.setNamespaceDefaultConvention).toHaveBeenCalledWith('org.team', 'c4-mapping', 3, '1.0.0');
                expect(hubOutput.printJsonSuccess).toHaveBeenCalledWith(expect.objectContaining({
                    status: 'skipped', version: '1.0.0', location: `http://hub${base}/3/versions/1.0.0`, default: true
                }));
            });

            it('adds the next version when only the description changed', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(mockClient.listConventions).mockResolvedValue([{ id: 3, name: 'acme', description: 'Old', versionCount: 1 }]);
                vi.mocked(mockClient.getConventionVersions).mockResolvedValue(['1.0.0']);
                vi.mocked(mockClient.getConventionVersion).mockResolvedValue(mapping);
                vi.mocked(mockClient.createConventionVersion).mockResolvedValue(`${base}/3/versions/1.0.1`);

                await runPushConvention({ ...pushOptions, description: 'New' });

                expect(mockClient.createConventionVersion).toHaveBeenCalledWith('org.team', 'c4-mapping', 3, '1.0.1', expect.objectContaining({ description: 'New' }));
            });

            it('names the created version when only setting the default fails', async () => {
                const { mockClient, shared } = await getSharedMocks();
                vi.mocked(mockClient.listConventions).mockResolvedValue([{ id: 3, name: 'acme', versionCount: 1 }]);
                vi.mocked(mockClient.getConventionVersions).mockResolvedValue(['1.0.2']);
                vi.mocked(mockClient.getConventionVersion).mockResolvedValue({ ...mapping, nesting: 'strict' });
                vi.mocked(mockClient.createConventionVersion).mockResolvedValue(`${base}/3/versions/1.0.3`);
                vi.mocked(mockClient.setNamespaceDefaultConvention).mockRejectedValue(new shared.HubClientError(403, 'Forbidden', `PUT ${base}/default`));

                await expect(runPushConvention({ ...pushOptions, setDefault: true })).rejects.toThrow('process.exit');
                expect(hubOutput.printError).toHaveBeenCalledWith(403,
                    'Created convention 3 version 1.0.3, but could not set it as the default: Forbidden', `PUT ${base}/default`, 'json');
            });

            it('uses --name over the unique-id to find the convention', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(mockClient.listConventions).mockResolvedValue([{ id: 4, name: 'acme', versionCount: 1 }]);
                vi.mocked(mockClient.createConvention).mockResolvedValue(`${base}/5/versions/1.0.0`);

                await runPushConvention({ ...pushOptions, name: 'acme-v2' });

                expect(mockClient.createConvention).toHaveBeenCalledWith('org.team', 'c4-mapping', expect.objectContaining({ name: 'acme-v2' }));
            });

            it('exits when the convention has no unique-id and no --name is given', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(fs.readFile).mockResolvedValue('{"theme":"dark"}' as unknown as Uint8Array);

                await expect(runPushConvention({ ...pushOptions, conventionType: 'theme' })).rejects.toThrow('process.exit');
                expect(hubOutput.printError).toHaveBeenCalledWith(0, expect.stringContaining('--name'), expect.any(String), 'json');
                expect(mockClient.listConventions).not.toHaveBeenCalled();
            });

            it('exits when several conventions in the namespace have the name', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(mockClient.listConventions).mockResolvedValue([{ id: 3, name: 'acme', versionCount: 1 }, { id: 8, name: 'acme', versionCount: 1 }]);

                await expect(runPushConvention(pushOptions)).rejects.toThrow('process.exit');
                expect(mockClient.createConvention).not.toHaveBeenCalled();
                expect(mockClient.createConventionVersion).not.toHaveBeenCalled();
            });

            it('exits with the Hub error when Hub rejects the convention', async () => {
                const { mockClient, shared } = await getSharedMocks();
                vi.mocked(mockClient.listConventions).mockResolvedValue([]);
                vi.mocked(mockClient.createConvention).mockRejectedValue(new shared.HubClientError(400, 'The convention does not match the schema', `POST ${base}`));

                await expect(runPushConvention(pushOptions)).rejects.toThrow('process.exit');
                expect(hubOutput.printError).toHaveBeenCalledWith(400, 'The convention does not match the schema', `POST ${base}`, 'json');
            });
        });

        describe('runPullConvention', () => {
            let log: ReturnType<typeof vi.spyOn>;
            let stderr: ReturnType<typeof vi.spyOn>;

            beforeEach(() => {
                log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
                stderr = vi.spyOn(console, 'error').mockImplementation(() => undefined);
            });

            afterEach(() => {
                log.mockRestore();
                stderr.mockRestore();
            });

            it('prints only the convention JSON of the inherited namespace default on stdout', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(mockClient.getNamespaceDefaultConvention).mockResolvedValue({
                    conventionType: 'c4-mapping', namespace: 'org', conventionId: 1, version: '1.1.0', inherited: true, convention: mapping
                });

                await runPullConvention({ calmHubOptions: hub, conventionType: 'c4-mapping', namespace: 'org.team' });

                expect(log).toHaveBeenCalledWith(JSON.stringify(mapping, null, 2));
                expect(stderr).toHaveBeenCalledWith(expect.stringContaining('namespace org (inherited)'));
            });

            it('exits when no default applies', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(mockClient.getNamespaceDefaultConvention).mockResolvedValue(undefined);

                await expect(runPullConvention({ calmHubOptions: hub, conventionType: 'c4-mapping', namespace: 'org.team' })).rejects.toThrow('process.exit');
                expect(hubOutput.printError).toHaveBeenCalledWith(0, 'No c4-mapping default applies to namespace \'org.team\'', expect.any(String), 'json');
            });

            it('exits with the Hub 404 when the namespace does not exist', async () => {
                const { mockClient, shared } = await getSharedMocks();
                vi.mocked(mockClient.getNamespaceDefaultConvention).mockRejectedValue(
                    new shared.HubClientError(404, 'Invalid namespace provided: org.paymnts', `GET ${base}/default`));

                await expect(runPullConvention({ calmHubOptions: hub, conventionType: 'c4-mapping', namespace: 'org.paymnts' })).rejects.toThrow('process.exit');
                expect(hubOutput.printError).toHaveBeenCalledWith(404, 'Invalid namespace provided: org.paymnts', `GET ${base}/default`, 'json');
            });

            it('pulls the latest version of a convention by ID and writes it to a file', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(mockClient.getConventionVersions).mockResolvedValue(['1.0.0', '1.10.0']);
                vi.mocked(mockClient.getConventionVersion).mockResolvedValue(mapping);

                await runPullConvention({ calmHubOptions: hub, conventionType: 'c4-mapping', namespace: 'org.team', id: '3', output: 'out.json' });

                expect(mockClient.getConventionVersion).toHaveBeenCalledWith('org.team', 'c4-mapping', 3, '1.10.0');
                expect(mockClient.getNamespaceDefaultConvention).not.toHaveBeenCalled();
                expect(fs.writeFile).toHaveBeenCalledWith(path.resolve('out.json'), JSON.stringify(mapping, null, 2), 'utf-8');
            });

            it('pulls a given version without listing the versions', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(mockClient.getConventionVersion).mockResolvedValue(mapping);

                await runPullConvention({ calmHubOptions: hub, conventionType: 'c4-mapping', namespace: 'org.team', id: '3', version: '1.0.0' });

                expect(mockClient.getConventionVersion).toHaveBeenCalledWith('org.team', 'c4-mapping', 3, '1.0.0');
                expect(mockClient.getConventionVersions).not.toHaveBeenCalled();
            });

            it.each([
                [{ version: '1.0.0' }, '--ver needs --id'],
                [{ id: 'abc' }, 'positive integer'],
                [{ id: '0' }, 'positive integer'],
            ])('exits on the options %o', async (extra, message) => {
                const { mockClient } = await getSharedMocks();
                await expect(runPullConvention({ calmHubOptions: hub, conventionType: 'c4-mapping', namespace: 'org.team', ...extra })).rejects.toThrow('process.exit');
                expect(hubOutput.printError).toHaveBeenCalledWith(0, expect.stringContaining(message), expect.any(String), 'json');
                expect(mockClient.getConventionVersion).not.toHaveBeenCalled();
                expect(mockClient.getNamespaceDefaultConvention).not.toHaveBeenCalled();
            });
        });

        describe('runListConventions', () => {
            it('renders an ID/NAME/VERSIONS/DESCRIPTION table when format is pretty', async () => {
                const { mockClient } = await getSharedMocks();
                vi.mocked(mockClient.listConventions).mockResolvedValue([{ id: 3, name: 'acme', versionCount: 2 }]);

                await runListConventions({ calmHubOptions: hub, conventionType: 'c4-mapping', namespace: 'org.team', format: 'pretty' });

                expect(mockClient.listConventions).toHaveBeenCalledWith('org.team', 'c4-mapping');
                expect(hubOutput.printTableSuccess).toHaveBeenCalledWith(
                    [{ ID: 3, NAME: 'acme', VERSIONS: 2, DESCRIPTION: '' }],
                    ['ID', 'NAME', 'VERSIONS', 'DESCRIPTION'].map(key => ({ key, header: key }))
                );
            });

            it('exits on HubClientError', async () => {
                const { mockClient, shared } = await getSharedMocks();
                vi.mocked(mockClient.listConventions).mockRejectedValue(new shared.HubClientError(400, 'Unknown convention type', `GET ${base}`));

                await expect(runListConventions({ calmHubOptions: hub, conventionType: 'nope', namespace: 'org.team' })).rejects.toThrow('process.exit');
                expect(hubOutput.printError).toHaveBeenCalledWith(400, 'Unknown convention type', expect.any(String), 'json');
            });
        });
    });

});
