import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { pushWorkspaceToHub } from './push';
import { findSnapshotDependencyViolations } from './snapshot';
import { loadManifest, saveManifest } from './bundle';
import * as bundle from './bundle';
import { CalmHubClient, HubClientError } from '@finos/calm-shared';
import { mkdir, writeFile, rm } from 'fs/promises';
import path from 'path';
import { existsSync } from 'fs';

const makeClient = (
    overrides: Partial<Pick<CalmHubClient,
        'getMappedResourceVersions' | 'createMappedResourceVersion' | 'getMappedResourceByVersion' |
        'createNarrativeDocument' | 'createNarrativeDocumentVersion' |
        'getNarrativeDocumentVersions' | 'getNarrativeDocumentVersion'>> = {}
): CalmHubClient => ({
    getMappedResourceVersions: vi.fn(async () => []),
    createMappedResourceVersion: vi.fn(async () => '/calm/namespaces/com.example/architectures/my-arch/versions/1.0.0'),
    getMappedResourceByVersion: vi.fn(async () => ({})),
    createNarrativeDocument: vi.fn(async () => '/api/calm/namespaces/com.example/documents/sad/42/versions/1.0.0'),
    createNarrativeDocumentVersion: vi.fn(async () => '/api/calm/namespaces/com.example/documents/sad/42/versions/1.1.0'),
    getNarrativeDocumentVersions: vi.fn(async () => []),
    getNarrativeDocumentVersion: vi.fn(async () => ({ documentMarkdown: '' })),
    ...overrides,
}) as unknown as CalmHubClient;

vi.mock('@finos/calm-shared', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@finos/calm-shared')>()),
    initLogger: () => ({
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        debug: vi.fn(),
    }),
}));

vi.mock('./snapshot', async (importOriginal) => {
    const actual = await importOriginal<typeof import('./snapshot')>();
    return { ...actual, findSnapshotDependencyViolations: vi.fn(actual.findSnapshotDependencyViolations) };
});

const BASE = 'https://hub.example.com';
const mappingId = (resource: string, version = '1.0.0', type = 'architectures', ns = 'com.example') =>
    `${BASE}/calm/namespaces/${ns}/${type}/${resource}/versions/${version}`;

describe('pushWorkspaceToHub', () => {
    const testDir = path.resolve(__dirname, '../../../../sandbox/test-push');
    const bundlePath = path.join(testDir, 'bundle');
    const filesPath = path.join(bundlePath, 'files');

    // Well-formed mapping documents: $id encodes namespace/type/mappingId/version.
    const docA = { $id: mappingId('doc-a'), title: 'Doc A' };
    const docB = { $id: mappingId('doc-b'), title: 'Doc B' };

    beforeAll(async () => {
        await mkdir(testDir, { recursive: true });
    });

    afterAll(async () => {
        await rm(testDir, { recursive: true, force: true });
    });

    beforeEach(async () => {
        if (existsSync(bundlePath)) {
            await rm(bundlePath, { recursive: true, force: true });
        }
        await mkdir(filesPath, { recursive: true });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    async function writeFreshNarrative(markdown: string): Promise<void> {
        await writeFile(path.join(filesPath, 'payments.md'), markdown);
        await saveManifest(bundlePath, {
            payments: { path: 'files/payments.md', type: 'sad', namespace: 'com.example', version: '1.0.0' },
        });
    }

    it('resolves file path when entry.path is absolute', async () => {
        const absoluteFilePath = path.join(filesPath, 'doc-a.json');
        await writeFile(absoluteFilePath, JSON.stringify(docA));
        await saveManifest(bundlePath, {
            'doc-a': { path: absoluteFilePath, type: 'architecture', namespace: 'com.example' }
        });
        const client = makeClient();

        await pushWorkspaceToHub(bundlePath, client);

        expect(client.getMappedResourceVersions).toHaveBeenCalledWith('com.example', 'doc-a', 'architectures');
    });

    it('does not push a document whose $id base URL differs from expectedBaseUrl, and fails the push', async () => {
        await writeFile(path.join(filesPath, 'doc-a.json'), JSON.stringify(docA));
        await writeFile(path.join(filesPath, 'doc-b.json'), JSON.stringify({ $id: mappingId('doc-b').replace(BASE, 'https://other.example.com'), title: 'Doc B' }));
        await saveManifest(bundlePath, {
            'doc-a': { path: 'files/doc-a.json', type: 'architecture', namespace: 'com.example' },
            'doc-b': { path: 'files/doc-b.json', type: 'architecture', namespace: 'com.example' },
        });
        const client = makeClient();

        await expect(pushWorkspaceToHub(bundlePath, client, { expectedBaseUrl: `${BASE}/` }))
            .rejects.toThrow('doc-b: $id base URL does not match CalmHub');

        expect(client.createMappedResourceVersion).toHaveBeenCalledTimes(1);
        expect(client.getMappedResourceVersions).not.toHaveBeenCalledWith('com.example', 'doc-b', 'architectures');
    });

    it('warns and returns early when manifest is empty', async () => {
        await saveManifest(bundlePath, {});
        const client = makeClient();
        await pushWorkspaceToHub(bundlePath, client);
        expect(client.getMappedResourceVersions).not.toHaveBeenCalled();
        expect(client.createMappedResourceVersion).not.toHaveBeenCalled();
    });

    it('skips entries whose file does not exist', async () => {
        await saveManifest(bundlePath, {
            'missing': { path: 'files/missing.json', type: 'architecture', namespace: 'com.example' }
        });
        const client = makeClient();
        await pushWorkspaceToHub(bundlePath, client);
        expect(client.getMappedResourceVersions).not.toHaveBeenCalled();
    });

    it.each(['timeline', 'adr', 'control'] as const)('skips %s entries even when the file has an architectures $id', async (type) => {
        await writeFile(path.join(filesPath, 'doc.json'), JSON.stringify(docA));
        await saveManifest(bundlePath, {
            'my-doc': { path: 'files/doc.json', type, namespace: 'com.example' }
        });
        const client = makeClient();

        await pushWorkspaceToHub(bundlePath, client);

        expect(client.getMappedResourceVersions).not.toHaveBeenCalled();
        expect(client.createMappedResourceVersion).not.toHaveBeenCalled();
    });

    it.each(['pattern', 'flow', 'schema', 'interface', 'timeline'] as const)(
        'skips a %s entry when its $id has a different resource type',
        async (type) => {
            await writeFile(path.join(filesPath, 'doc.json'), JSON.stringify(docA));
            await saveManifest(bundlePath, {
                'my-doc': { path: 'files/doc.json', type, namespace: 'com.example' }
            });
            const client = makeClient();

            await pushWorkspaceToHub(bundlePath, client);

            expect(client.getMappedResourceVersions).not.toHaveBeenCalled();
            expect(client.createMappedResourceVersion).not.toHaveBeenCalled();
        }
    );

    it('pushes a timeline to its CalmHub timelines mapping', async () => {
        const timeline = {
            $id: mappingId('my-timeline', '1.0.0', 'timelines'),
            title: 'My Timeline',
            description: 'A timeline',
            moments: [],
        };
        await writeFile(path.join(filesPath, 'timeline.json'), JSON.stringify(timeline));
        await saveManifest(bundlePath, {
            'timeline': { path: 'files/timeline.json', type: 'timeline', namespace: 'com.example' }
        });
        const locationUrl = mappingId('my-timeline', '1.0.0', 'timelines');
        const client = makeClient({
            createMappedResourceVersion: vi.fn().mockResolvedValue(locationUrl),
        });

        await pushWorkspaceToHub(bundlePath, client);

        expect(client.getMappedResourceVersions).toHaveBeenCalledWith('com.example', 'my-timeline', 'timelines');
        expect(client.createMappedResourceVersion).toHaveBeenCalledWith(
            expect.objectContaining({ namespace: 'com.example', mapping: 'my-timeline', type: 'timelines', version: '1.0.0', name: 'My Timeline' }),
            JSON.stringify(timeline)
        );
        expect((await loadManifest(bundlePath))['timeline'].calmHubId).toBe(locationUrl);
    });

    it('creates a narrative document and stores its server identity', async () => {
        const markdown = '---\ntitle: Payments SAD\ndescription: Decisions\n---\n# Payments\n';
        await writeFile(path.join(filesPath, 'payments.md'), markdown);
        await saveManifest(bundlePath, {
            'payments-sad': { path: 'files/payments.md', type: 'sad', namespace: 'com.example', version: '1.0.0' },
        });
        const client = makeClient();

        await pushWorkspaceToHub(bundlePath, client);

        expect(client.createNarrativeDocument).toHaveBeenCalledWith('com.example', 'sad', {
            name: 'Payments SAD', description: 'Decisions', documentMarkdown: markdown,
        });
        expect(await loadManifest(bundlePath)).toMatchObject({
            'payments-sad': { calmHubDocumentId: 42, calmHubId: '/api/calm/namespaces/com.example/documents/sad/42/versions/1.0.0' },
        });
        expect((await loadManifest(bundlePath))['payments-sad']).not.toHaveProperty('createRecovery');
        expect(client.getNarrativeDocumentVersion).not.toHaveBeenCalled();
        expect(client.createNarrativeDocument).toHaveBeenCalledOnce();
    });

    it('saves recovery state before invoking narrative create', async () => {
        const markdown = '---\ntitle: Payments SAD\n---\n# Payments';
        await writeFreshNarrative(markdown);
        const persistManifest = saveManifest;
        let notifySaveStarted!: () => void;
        const saveStarted = new Promise<void>((resolve) => { notifySaveStarted = resolve; });
        let allowSave!: () => void;
        const saveAllowed = new Promise<void>((resolve) => { allowSave = resolve; });
        vi.spyOn(bundle, 'saveManifest').mockImplementationOnce(async (bundlePath, manifest) => {
            notifySaveStarted();
            await saveAllowed;
            await persistManifest(bundlePath, manifest);
        });
        const location = '/api/calm/namespaces/com.example/documents/sad/42/versions/1.0.0';
        const client = makeClient({
            createNarrativeDocument: vi.fn(async () => {
                expect((await loadManifest(bundlePath)).payments).toEqual({
                    path: 'files/payments.md', type: 'sad', namespace: 'com.example', version: '1.0.0',
                    createRecovery: { pending: true },
                });
                return location;
            }),
        });

        const push = pushWorkspaceToHub(bundlePath, client);
        await saveStarted;
        try {
            expect(client.createNarrativeDocument).not.toHaveBeenCalled();
        } finally {
            allowSave();
        }
        await push;

        expect(client.createNarrativeDocument).toHaveBeenCalledOnce();
        expect((await loadManifest(bundlePath)).payments).toMatchObject({ calmHubDocumentId: 42, calmHubId: location });
        expect((await loadManifest(bundlePath)).payments).not.toHaveProperty('createRecovery');
    });

    it('does not POST when saving pre-create recovery state fails', async () => {
        const markdown = '---\ntitle: Payments SAD\n---\n# Payments';
        await writeFreshNarrative(markdown);
        const originalManifest = await loadManifest(bundlePath);
        const save = vi.spyOn(bundle, 'saveManifest').mockRejectedValueOnce(new Error('manifest write failed'));
        const client = makeClient();

        await expect(pushWorkspaceToHub(bundlePath, client)).rejects.toThrow(/manifest write failed/);

        expect(save).toHaveBeenCalledOnce();
        expect(save).toHaveBeenCalledWith(bundlePath, {
            payments: {
                ...originalManifest.payments,
                createRecovery: { pending: true },
            },
        });
        expect(client.createNarrativeDocument).not.toHaveBeenCalled();
        expect(await loadManifest(bundlePath)).toEqual(originalManifest);
    });

    it('keeps a status 0 create pending and never adopts another matching document on retry', async () => {
        const markdown = '---\ntitle: Payments SAD\n---\n# Payments';
        await writeFreshNarrative(markdown);
        const firstClient = makeClient({
            createNarrativeDocument: vi.fn().mockRejectedValue(
                new HubClientError(0, 'connection reset', 'POST /api/calm/namespaces/com.example/documents/sad')
            ),
        });

        await expect(pushWorkspaceToHub(bundlePath, firstClient)).rejects.toThrow(/Hub error 0/);

        const pending = {
            path: 'files/payments.md', type: 'sad' as const, namespace: 'com.example', version: '1.0.0',
            createRecovery: { pending: true as const },
        };
        expect((await loadManifest(bundlePath)).payments).toEqual(pending);
        expect(firstClient.createNarrativeDocument).toHaveBeenCalledOnce();

        const retryClient = makeClient({
            getNarrativeDocumentVersion: vi.fn().mockResolvedValue({ documentMarkdown: markdown }),
        });
        const retry = pushWorkspaceToHub(bundlePath, retryClient);
        await expect(retry).rejects.toThrow('Explicit reconciliation is required.');
        await expect(retry).rejects.toThrow('If the document exists in CalmHub, confirm its document ID');
        await expect(retry).rejects.toThrow(
            'calm workspace add <file> --id payments --type sad --namespace com.example --calm-hub-document-id <id> --ver 1.0.0'
        );
        await expect(retry).rejects.toThrow('(add `--calm-hub-url <url>` if it is not configured).');
        await expect(retry).rejects.toThrow(
            'If you confirm that no document was created, run `calm workspace rm payments` and add the file again.'
        );

        expect(retryClient.createNarrativeDocument).not.toHaveBeenCalled();
        expect(retryClient.getNarrativeDocumentVersion).not.toHaveBeenCalled();
        expect((await loadManifest(bundlePath)).payments).toEqual(pending);
    });

    it.each([400, 401, 403, 404])('restores unpublished state after definite create rejection %i and permits retry', async (status) => {
        const markdown = '---\ntitle: Payments SAD\n---\n# Payments';
        await writeFreshNarrative(markdown);
        const unpublished = (await loadManifest(bundlePath)).payments;
        const rejectedClient = makeClient({
            createNarrativeDocument: vi.fn().mockRejectedValue(
                new HubClientError(status, 'rejected', 'POST /api/calm/namespaces/com.example/documents/sad')
            ),
        });

        await expect(pushWorkspaceToHub(bundlePath, rejectedClient)).rejects.toThrow(`Hub error ${status}`);

        expect((await loadManifest(bundlePath)).payments).toEqual(unpublished);
        expect(rejectedClient.createNarrativeDocument).toHaveBeenCalledOnce();

        const retryClient = makeClient();
        await pushWorkspaceToHub(bundlePath, retryClient);

        expect(retryClient.createNarrativeDocument).toHaveBeenCalledOnce();
        expect((await loadManifest(bundlePath)).payments).toMatchObject({
            calmHubDocumentId: 42,
            calmHubId: '/api/calm/namespaces/com.example/documents/sad/42/versions/1.0.0',
        });
    });

    it('preserves an absolute valid Location without recovery', async () => {
        const markdown = '---\ntitle: Payments SAD\n---\n# Payments';
        await writeFreshNarrative(markdown);
        const location = 'https://hub.example.com/api/calm/namespaces/com.example/documents/sad/42/versions/1.0.0';
        const client = makeClient({ createNarrativeDocument: vi.fn().mockResolvedValue(location) });

        await pushWorkspaceToHub(bundlePath, client);

        expect((await loadManifest(bundlePath)).payments).toMatchObject({ calmHubDocumentId: 42, calmHubId: location });
        expect((await loadManifest(bundlePath)).payments).not.toHaveProperty('createRecovery');
        expect(client.getNarrativeDocumentVersion).not.toHaveBeenCalled();
    });

    it('preserves independent identities for multiple narratives', async () => {
        const payments = '---\ntitle: Payments SAD\n---\n# Payments';
        const orders = '---\ntitle: Orders Knowledge\n---\n# Orders';
        await writeFile(path.join(filesPath, 'payments.md'), payments);
        await writeFile(path.join(filesPath, 'orders.md'), orders);
        await saveManifest(bundlePath, {
            payments: { path: 'files/payments.md', type: 'sad', namespace: 'com.example', version: '1.0.0' },
            orders: { path: 'files/orders.md', type: 'knowledge', namespace: 'com.example', version: '1.0.0' },
        });
        const createNarrativeDocument = vi.fn().mockImplementation(async (_namespace, type) =>
            `/api/calm/namespaces/com.example/documents/${type}/${type === 'sad' ? 3 : 4}/versions/1.0.0`
        );
        const client = makeClient({ createNarrativeDocument });

        await pushWorkspaceToHub(bundlePath, client);

        expect(await loadManifest(bundlePath)).toMatchObject({
            payments: { calmHubDocumentId: 3 },
            orders: { calmHubDocumentId: 4 },
        });
        expect(createNarrativeDocument).toHaveBeenCalledTimes(2);
        expect(client.getNarrativeDocumentVersion).not.toHaveBeenCalled();
    });

    it.each(['/unexpected', undefined])('retains pending state for unusable Location %s without automatic recovery', async (location) => {
        const markdown = '---\ntitle: Payments SAD\n---\n# Payments';
        await writeFreshNarrative(markdown);
        const client = makeClient({
            createNarrativeDocument: vi.fn().mockResolvedValue(location),
            getNarrativeDocumentVersion: vi.fn().mockResolvedValue({ documentMarkdown: markdown }),
        });

        await expect(pushWorkspaceToHub(bundlePath, client)).rejects.toThrow(/Explicit reconciliation is required/);

        const pending = {
            path: 'files/payments.md', type: 'sad', namespace: 'com.example', version: '1.0.0',
            createRecovery: { pending: true },
        };
        expect((await loadManifest(bundlePath)).payments).toEqual(pending);
        expect(client.createNarrativeDocument).toHaveBeenCalledOnce();
        expect(client.getNarrativeDocumentVersion).not.toHaveBeenCalled();

        await expect(pushWorkspaceToHub(bundlePath, client)).rejects.toThrow(/--calm-hub-document-id <id>/);

        expect(client.createNarrativeDocument).toHaveBeenCalledOnce();
        expect(client.getNarrativeDocumentVersion).not.toHaveBeenCalled();
        expect((await loadManifest(bundlePath)).payments).toEqual(pending);
    });

    it.each([
        null,
        {},
        { pending: false },
        { pending: true, extra: true },
    ])('rejects malformed persisted create recovery before parsing or posting: %j', async (createRecovery) => {
        const markdown = '# no frontmatter';
        await writeFreshNarrative(markdown);
        await saveManifest(bundlePath, {
            payments: {
                path: 'files/payments.md', type: 'sad', namespace: 'com.example', version: '1.0.0', createRecovery,
            } as never,
        });
        const client = makeClient();

        await expect(pushWorkspaceToHub(bundlePath, client)).rejects.toThrow(/createRecovery/);

        expect(client.createNarrativeDocument).not.toHaveBeenCalled();
    });

    it.each([500, 413])('retains pending state after ambiguous Hub status %i and does not POST on retry', async (status) => {
        const markdown = '---\ntitle: Payments SAD\n---\n# Payments';
        await writeFreshNarrative(markdown);
        const client = makeClient({
            createNarrativeDocument: vi.fn().mockRejectedValue(
                new HubClientError(status, 'unavailable', 'POST /api/calm/namespaces/com.example/documents/sad')
            ),
        });

        await expect(pushWorkspaceToHub(bundlePath, client)).rejects.toThrow(`Hub error ${status}`);

        expect(client.getNarrativeDocumentVersion).not.toHaveBeenCalled();
        expect(client.createNarrativeDocument).toHaveBeenCalledOnce();
        expect((await loadManifest(bundlePath)).payments).not.toHaveProperty('calmHubDocumentId');
        expect((await loadManifest(bundlePath)).payments).toHaveProperty('createRecovery', { pending: true });

        const retryClient = makeClient();
        await expect(pushWorkspaceToHub(bundlePath, retryClient)).rejects.toThrow(/Explicit reconciliation is required/);

        expect(retryClient.createNarrativeDocument).not.toHaveBeenCalled();
        expect(retryClient.getNarrativeDocumentVersion).not.toHaveBeenCalled();
    });

    it('fails the completed push when a narrative document is invalid', async () => {
        await writeFile(path.join(filesPath, 'bad.md'), '# no frontmatter');
        await saveManifest(bundlePath, {
            bad: { path: 'files/bad.md', type: 'sad', namespace: 'com.example', version: '1.0.0' },
        });
        await expect(pushWorkspaceToHub(bundlePath, makeClient())).rejects.toThrow(/narrative document/);
        expect((await loadManifest(bundlePath)).bad.calmHubDocumentId).toBeUndefined();
    });

    it('creates a later narrative version and updates its location', async () => {
        const markdown = '---\ntitle: Payments SAD\n---\n# Payments\n';
        await writeFile(path.join(filesPath, 'payments.md'), markdown);
        await saveManifest(bundlePath, {
            payments: {
                path: 'files/payments.md', type: 'sad', namespace: 'com.example', version: '1.1.0',
                calmHubDocumentId: 42, calmHubId: '/api/calm/namespaces/com.example/documents/sad/42/versions/1.0.0',
            },
        });
        const client = makeClient({ getNarrativeDocumentVersions: vi.fn().mockResolvedValue(['1.0.0']) });

        await pushWorkspaceToHub(bundlePath, client);

        expect(client.createNarrativeDocumentVersion).toHaveBeenCalledWith('com.example', 'sad', 42, '1.1.0', expect.objectContaining({ documentMarkdown: markdown }));
        expect((await loadManifest(bundlePath)).payments.calmHubId).toContain('/1.1.0');
    });

    it('strictly detects changed Markdown at an existing narrative version', async () => {
        const markdown = '---\ntitle: Payments SAD\n---\n# Changed\n';
        await writeFile(path.join(filesPath, 'payments.md'), markdown);
        await saveManifest(bundlePath, {
            payments: {
                path: 'files/payments.md', type: 'sad', namespace: 'com.example', version: '1.0.0',
                calmHubDocumentId: 42, calmHubId: '/api/calm/namespaces/com.example/documents/sad/42/versions/1.0.0',
            },
        });
        const client = makeClient({
            getNarrativeDocumentVersions: vi.fn().mockResolvedValue(['1.0.0']),
            getNarrativeDocumentVersion: vi.fn().mockResolvedValue({ documentMarkdown: markdown.replace('Changed', 'Published') }),
        });

        await expect(pushWorkspaceToHub(bundlePath, client, { failIfModified: true })).rejects.toThrow(/payments@1.0.0/);
    });

    it.each(['local LF', 'local CRLF'])('strictly accepts equivalent narrative line endings (%s)', async (direction) => {
        const lf = '---\ntitle: Payments SAD\n---\n# Payments\n';
        const crlf = lf.replace(/\n/g, '\r\n');
        await writeFile(path.join(filesPath, 'payments.md'), direction === 'local LF' ? lf : crlf);
        await saveManifest(bundlePath, {
            payments: {
                path: 'files/payments.md', type: 'sad', namespace: 'com.example', version: '1.0.0',
                calmHubDocumentId: 42, calmHubId: '/api/calm/namespaces/com.example/documents/sad/42/versions/1.0.0',
            },
        });
        const client = makeClient({
            getNarrativeDocumentVersions: vi.fn().mockResolvedValue(['1.0.0']),
            getNarrativeDocumentVersion: vi.fn().mockResolvedValue({ documentMarkdown: direction === 'local LF' ? crlf : lf }),
        });

        await expect(pushWorkspaceToHub(bundlePath, client, { failIfModified: true })).resolves.toBeUndefined();
        expect(client.createNarrativeDocumentVersion).not.toHaveBeenCalled();
    });

    it('idempotently skips an existing narrative version and accepts an exact strict comparison', async () => {
        const markdown = '---\ntitle: Payments SAD\n---\n# Payments\n';
        await writeFile(path.join(filesPath, 'payments.md'), markdown);
        await saveManifest(bundlePath, {
            payments: {
                path: 'files/payments.md', type: 'sad', namespace: 'com.example', version: '1.0.0',
                calmHubDocumentId: 42, calmHubId: '/api/calm/namespaces/com.example/documents/sad/42/versions/1.0.0',
            },
        });
        const client = makeClient({
            getNarrativeDocumentVersions: vi.fn().mockResolvedValue(['1.0.0']),
            getNarrativeDocumentVersion: vi.fn().mockResolvedValue({ documentMarkdown: markdown }),
        });

        await pushWorkspaceToHub(bundlePath, client);
        await pushWorkspaceToHub(bundlePath, client, { failIfModified: true });

        expect(client.createNarrativeDocumentVersion).not.toHaveBeenCalled();
    });

    it('fails narrative publish for missing source files and incomplete Hub identity', async () => {
        await saveManifest(bundlePath, {
            missing: { path: 'files/missing.md', type: 'sad', namespace: 'com.example', version: '1.0.0' },
            partial: { path: 'files/partial.md', type: 'sad', namespace: 'com.example', version: '1.0.0', calmHubId: '/partial' },
        });
        await writeFile(path.join(filesPath, 'partial.md'), '---\ntitle: Partial\n---\n# Partial');
        await expect(pushWorkspaceToHub(bundlePath, makeClient())).rejects.toThrow(/incomplete Hub identity/);
    });

    it('rejects malformed persisted narrative identity before calling Hub', async () => {
        await writeFile(path.join(filesPath, 'payments.md'), '---\ntitle: Payments SAD\n---\n# Payments');
        await saveManifest(bundlePath, {
            payments: {
                path: 'files/payments.md', type: 'sad', namespace: 42 as unknown as string, version: '1.1.0', calmHubDocumentId: 42,
                calmHubId: '/api/calm/namespaces/com.example/documents/sad/42/versions/1.0.0',
            },
        });
        const client = makeClient();

        await expect(pushWorkspaceToHub(bundlePath, client)).rejects.toThrow(/valid namespace/);
        expect(client.getNarrativeDocumentVersions).not.toHaveBeenCalled();
    });

    it('rejects a missing narrative namespace without Hub calls or manifest mutation', async () => {
        await writeFile(path.join(filesPath, 'payments.md'), '---\ntitle: Payments SAD\n---\n# Payments');
        const entry = { path: 'files/payments.md', type: 'sad' as const, version: '1.0.0' };
        await saveManifest(bundlePath, { payments: entry });
        const client = makeClient();

        await expect(pushWorkspaceToHub(bundlePath, client)).rejects.toThrow(/valid namespace/);
        expect(client.createNarrativeDocument).not.toHaveBeenCalled();
        expect(await loadManifest(bundlePath)).toEqual({ payments: entry });
    });

    it('rejects narrative manifests with no version or a non-initial unassigned version', async () => {
        await writeFile(path.join(filesPath, 'missing.md'), '---\ntitle: Missing\n---\n# Missing');
        await writeFile(path.join(filesPath, 'ahead.md'), '---\ntitle: Ahead\n---\n# Ahead');
        await saveManifest(bundlePath, {
            missing: { path: 'files/missing.md', type: 'sad', namespace: 'com.example' },
            ahead: { path: 'files/ahead.md', type: 'sad', namespace: 'com.example', version: '1.1.0' },
        });

        await expect(pushWorkspaceToHub(bundlePath, makeClient())).rejects.toThrow(/narrative document/);
    });

    it('fails narrative publish when a tracked path cannot be read', async () => {
        await saveManifest(bundlePath, {
            unreadable: { path: 'files', type: 'sad', namespace: 'com.example', version: '1.0.0' },
        });
        await expect(pushWorkspaceToHub(bundlePath, makeClient())).rejects.toThrow(/file could not be read/);
    });

    it('skips entries whose file is invalid JSON', async () => {
        await writeFile(path.join(filesPath, 'bad.json'), 'not json {{{');
        await saveManifest(bundlePath, {
            'bad': { path: 'files/bad.json', type: 'architecture', namespace: 'com.example' }
        });
        const client = makeClient();
        await pushWorkspaceToHub(bundlePath, client);
        expect(client.getMappedResourceVersions).not.toHaveBeenCalled();
    });

    it('skips documents without a well-formed mapping $id', async () => {
        await writeFile(path.join(filesPath, 'doc-a.json'), JSON.stringify({ $id: 'doc-a', title: 'Doc A' }));
        await saveManifest(bundlePath, {
            'doc-a': { path: 'files/doc-a.json', type: 'architecture', namespace: 'com.example' }
        });
        const client = makeClient();
        await pushWorkspaceToHub(bundlePath, client);
        expect(client.getMappedResourceVersions).not.toHaveBeenCalled();
        expect(client.createMappedResourceVersion).not.toHaveBeenCalled();
    });

    it('skips documents whose $id type has no ResourceType (e.g. adrs)', async () => {
        await writeFile(
            path.join(filesPath, 'adr.json'),
            JSON.stringify({ $id: mappingId('my-adr', '1.0.0', 'adrs'), title: 'My ADR' })
        );
        await saveManifest(bundlePath, {
            'adr': { path: 'files/adr.json', type: 'adr', namespace: 'com.example' }
        });
        const client = makeClient();
        await pushWorkspaceToHub(bundlePath, client);
        expect(client.getMappedResourceVersions).not.toHaveBeenCalled();
        expect(client.createMappedResourceVersion).not.toHaveBeenCalled();
    });

    it('pushes a flow to its CalmHub flows mapping', async () => {
        const flow = {
            $id: mappingId('my-flow', '1.0.0', 'flows'),
            'unique-id': 'my-flow',
            name: 'My Flow',
            description: 'A flow',
            transitions: [{ 'relationship-unique-id': 'a-to-b', 'sequence-number': 1, description: 'A calls B' }]
        };
        await writeFile(path.join(filesPath, 'flow.json'), JSON.stringify(flow));
        await saveManifest(bundlePath, {
            'flow': { path: 'files/flow.json', type: 'flow', namespace: 'com.example' }
        });
        const locationUrl = mappingId('my-flow', '1.0.0', 'flows');
        const client = makeClient({
            createMappedResourceVersion: vi.fn().mockResolvedValue(locationUrl),
        });

        await pushWorkspaceToHub(bundlePath, client);

        expect(client.getMappedResourceVersions).toHaveBeenCalledWith('com.example', 'my-flow', 'flows');
        expect(client.createMappedResourceVersion).toHaveBeenCalledWith(
            expect.objectContaining({ namespace: 'com.example', mapping: 'my-flow', type: 'flows', version: '1.0.0', name: 'My Flow' }),
            JSON.stringify(flow)
        );
        expect((await loadManifest(bundlePath))['flow'].calmHubId).toBe(locationUrl);
    });

    it('creates a new version when the resource does not exist yet and saves the Location to the manifest', async () => {
        await writeFile(path.join(filesPath, 'doc-a.json'), JSON.stringify(docA));
        await saveManifest(bundlePath, {
            'doc-a': { path: 'files/doc-a.json', type: 'architecture', namespace: 'com.example' }
        });
        const locationUrl = mappingId('doc-a');
        const client = makeClient({
            getMappedResourceVersions: vi.fn().mockResolvedValue([]),
            createMappedResourceVersion: vi.fn().mockResolvedValue(locationUrl),
        });

        await pushWorkspaceToHub(bundlePath, client);

        expect(client.createMappedResourceVersion).toHaveBeenCalledWith(
            expect.objectContaining({ namespace: 'com.example', mapping: 'doc-a', type: 'architectures', version: '1.0.0' }),
            JSON.stringify(docA)
        );

        const manifest = await loadManifest(bundlePath);
        expect(manifest['doc-a'].calmHubId).toBe(locationUrl);
    });

    it('skips creating a version that already exists', async () => {
        await writeFile(path.join(filesPath, 'doc-a.json'), JSON.stringify(docA));
        await saveManifest(bundlePath, {
            'doc-a': { path: 'files/doc-a.json', type: 'architecture', namespace: 'com.example' }
        });
        const client = makeClient({
            getMappedResourceVersions: vi.fn().mockResolvedValue(['1.0.0']),
        });

        await pushWorkspaceToHub(bundlePath, client);

        expect(client.createMappedResourceVersion).not.toHaveBeenCalled();
    });

    it('creates the version when other versions exist but not this one', async () => {
        const localDoc = { $id: mappingId('doc-a', '2.0.0'), title: 'Doc A' };
        await writeFile(path.join(filesPath, 'doc-a.json'), JSON.stringify(localDoc));
        await saveManifest(bundlePath, {
            'doc-a': { path: 'files/doc-a.json', type: 'architecture', namespace: 'com.example' }
        });
        const locationUrl = mappingId('doc-a', '2.0.0');
        const client = makeClient({
            getMappedResourceVersions: vi.fn().mockResolvedValue(['1.0.0', '1.1.0']),
            createMappedResourceVersion: vi.fn().mockResolvedValue(locationUrl),
        });

        await pushWorkspaceToHub(bundlePath, client);

        expect(client.createMappedResourceVersion).toHaveBeenCalledWith(
            expect.objectContaining({ version: '2.0.0' }),
            JSON.stringify(localDoc)
        );
        const manifest = await loadManifest(bundlePath);
        expect(manifest['doc-a'].calmHubId).toBe(locationUrl);
    });

    it('continues processing remaining entries after a create error', async () => {
        await writeFile(path.join(filesPath, 'doc-a.json'), JSON.stringify(docA));
        await writeFile(path.join(filesPath, 'doc-b.json'), JSON.stringify(docB));
        await saveManifest(bundlePath, {
            'doc-a': { path: 'files/doc-a.json', type: 'architecture', namespace: 'com.example' },
            'doc-b': { path: 'files/doc-b.json', type: 'architecture', namespace: 'com.example' },
        });
        const client = makeClient({
            getMappedResourceVersions: vi.fn().mockResolvedValue([]),
            createMappedResourceVersion: vi.fn()
                .mockRejectedValueOnce(new Error('create failed'))
                .mockResolvedValueOnce(mappingId('doc-b')),
        });

        await expect(pushWorkspaceToHub(bundlePath, client)).rejects.toThrow(
            /mapping document\(s\) failed \(doc-a: create failed\)/
        );
        expect(client.createMappedResourceVersion).toHaveBeenCalledTimes(2);
        expect((await loadManifest(bundlePath))['doc-b'].calmHubId).toBe(mappingId('doc-b'));
    });

    it('refuses an entry on a network path before it pushes another entry', async () => {
        await writeFile(path.join(filesPath, 'payments.md'), '---\ntitle: Payments SAD\ndescription: Decisions\n---\n# Payments\n');
        await saveManifest(bundlePath, {
            payments: { path: 'files/payments.md', type: 'sad', namespace: 'com.example', version: '1.0.0' },
            'doc-a': { path: '//host/share/doc-a.json', type: 'architecture' },
        });
        const client = makeClient();

        await expect(pushWorkspaceToHub(bundlePath, client)).rejects.toThrow('network path');

        expect(client.createNarrativeDocument).not.toHaveBeenCalled();
    });

    it.each([undefined, 'future-document-kind'])('reports unsupported type %s and pushes later mapping and narrative entries', async (type) => {
        const markdown = '---\ntitle: Payments SAD\n---\n# Payments';
        await writeFile(path.join(filesPath, 'doc-a.json'), JSON.stringify(docA));
        await writeFile(path.join(filesPath, 'payments.md'), markdown);
        await writeFile(path.join(bundlePath, 'workspace-manifest.json'), JSON.stringify({
            invalid: { path: 'files/invalid.json', ...(type === undefined ? {} : { type }) },
            'doc-a': { path: 'files/doc-a.json', type: 'architecture' },
            payments: { path: 'files/payments.md', type: 'sad', namespace: 'com.example', version: '1.0.0' },
        }));
        const client = makeClient();

        await expect(pushWorkspaceToHub(bundlePath, client)).rejects.toThrow(
            `invalid: Unsupported workspace document type '${String(type)}'`
        );
        expect(client.createMappedResourceVersion).toHaveBeenCalledOnce();
        expect(client.createNarrativeDocument).toHaveBeenCalledOnce();
        expect((await loadManifest(bundlePath))['doc-a'].calmHubId).toBeDefined();
        expect((await loadManifest(bundlePath)).payments).toMatchObject({ calmHubDocumentId: 42 });
    });

    it('fails after processing later entries when fetching existing versions fails', async () => {
        await writeFile(path.join(filesPath, 'doc-a.json'), JSON.stringify(docA));
        await writeFile(path.join(filesPath, 'doc-b.json'), JSON.stringify(docB));
        await saveManifest(bundlePath, {
            'doc-a': { path: 'files/doc-a.json', type: 'architecture', namespace: 'com.example' },
            'doc-b': { path: 'files/doc-b.json', type: 'architecture', namespace: 'com.example' },
        });
        const client = makeClient({
            getMappedResourceVersions: vi.fn()
                .mockRejectedValueOnce(new HubClientError(500, 'Internal Server Error', 'GET ...'))
                .mockResolvedValueOnce([]),
            createMappedResourceVersion: vi.fn().mockResolvedValue(mappingId('doc-b')),
        });

        await expect(pushWorkspaceToHub(bundlePath, client)).rejects.toThrow(/doc-a: .*Internal Server Error/);
        expect(client.createMappedResourceVersion).toHaveBeenCalledTimes(1);
        expect(client.createMappedResourceVersion).toHaveBeenCalledWith(
            expect.objectContaining({ mapping: 'doc-b' }),
            JSON.stringify(docB)
        );
        expect((await loadManifest(bundlePath))['doc-b'].calmHubId).toBe(mappingId('doc-b'));
    });

    it('reports multiple mapping failures without losing document details', async () => {
        await writeFile(path.join(filesPath, 'doc-a.json'), JSON.stringify(docA));
        await writeFile(path.join(filesPath, 'doc-b.json'), JSON.stringify(docB));
        await saveManifest(bundlePath, {
            'doc-a': { path: 'files/doc-a.json', type: 'architecture', namespace: 'com.example' },
            'doc-b': { path: 'files/doc-b.json', type: 'architecture', namespace: 'com.example' },
        });
        const client = makeClient({
            createMappedResourceVersion: vi.fn()
                .mockRejectedValueOnce(new Error('first create failed'))
                .mockRejectedValueOnce(new Error('second create failed')),
        });

        const push = pushWorkspaceToHub(bundlePath, client);
        await expect(push).rejects.toThrow(/doc-a: first create failed/);
        await expect(push).rejects.toThrow(/doc-b: second create failed/);
        expect(client.createMappedResourceVersion).toHaveBeenCalledTimes(2);
    });

    it('reports mapping and narrative failures together', async () => {
        await writeFile(path.join(filesPath, 'doc-a.json'), JSON.stringify(docA));
        await writeFile(path.join(filesPath, 'bad.md'), '# no frontmatter');
        await saveManifest(bundlePath, {
            'doc-a': { path: 'files/doc-a.json', type: 'architecture', namespace: 'com.example' },
            bad: { path: 'files/bad.md', type: 'sad', namespace: 'com.example', version: '1.0.0' },
        });
        const client = makeClient({
            createMappedResourceVersion: vi.fn().mockRejectedValue(new Error('mapping unavailable')),
        });

        const push = pushWorkspaceToHub(bundlePath, client);
        await expect(push).rejects.toThrow(/mapping document\(s\) failed \(doc-a: mapping unavailable\)/);
        await expect(push).rejects.toThrow(/narrative document\(s\) failed \(bad:/);
    });

    it('reports mapping failures and modified-version conflicts together', async () => {
        const changedDocB = { ...docB, extra: 'edited' };
        await writeFile(path.join(filesPath, 'doc-a.json'), JSON.stringify(docA));
        await writeFile(path.join(filesPath, 'doc-b.json'), JSON.stringify(changedDocB));
        await saveManifest(bundlePath, {
            'doc-a': { path: 'files/doc-a.json', type: 'architecture', namespace: 'com.example' },
            'doc-b': { path: 'files/doc-b.json', type: 'architecture', namespace: 'com.example' },
        });
        const client = makeClient({
            getMappedResourceVersions: vi.fn(async (_namespace: string, resource: string) =>
                resource === 'doc-b' ? ['1.0.0'] : []),
            getMappedResourceByVersion: vi.fn().mockResolvedValue(docB),
            createMappedResourceVersion: vi.fn().mockRejectedValue(new Error('create unavailable')),
        });

        const push = pushWorkspaceToHub(bundlePath, client, { failIfModified: true });
        await expect(push).rejects.toThrow(/doc-b@1\.0\.0/);
        await expect(push).rejects.toThrow(/mapping document\(s\) failed \(doc-a: create unavailable\)/);
    });

    describe('failIfModified (strict merge-time push)', () => {
        it('throws when an existing version has changed on disk', async () => {
            // disk content differs from what CalmHub has published at 1.0.0
            await writeFile(path.join(filesPath, 'doc-a.json'), JSON.stringify({ ...docA, extra: 'edited' }));
            await saveManifest(bundlePath, {
                'doc-a': { path: 'files/doc-a.json', type: 'architecture', namespace: 'com.example' }
            });
            const client = makeClient({
                getMappedResourceVersions: vi.fn().mockResolvedValue(['1.0.0']),
                getMappedResourceByVersion: vi.fn().mockResolvedValue(docA),
            });

            await expect(pushWorkspaceToHub(bundlePath, client, { failIfModified: true })).rejects.toThrow(/doc-a@1\.0\.0/);
            expect(client.createMappedResourceVersion).not.toHaveBeenCalled();
        });

        it('skips an existing version whose content is unchanged (no throw)', async () => {
            await writeFile(path.join(filesPath, 'doc-a.json'), JSON.stringify(docA));
            await saveManifest(bundlePath, {
                'doc-a': { path: 'files/doc-a.json', type: 'architecture', namespace: 'com.example' }
            });
            const client = makeClient({
                getMappedResourceVersions: vi.fn().mockResolvedValue(['1.0.0']),
                // CalmHub may return keys in a different order; content is still equal
                getMappedResourceByVersion: vi.fn().mockResolvedValue({ title: 'Doc A', $id: mappingId('doc-a') }),
            });

            await expect(pushWorkspaceToHub(bundlePath, client, { failIfModified: true })).resolves.not.toThrow();
            expect(client.createMappedResourceVersion).not.toHaveBeenCalled();
        });

        it('fails after processing later entries when fetching the published version to compare fails', async () => {
            await writeFile(path.join(filesPath, 'doc-a.json'), JSON.stringify({ ...docA, extra: 'edited' }));
            await writeFile(path.join(filesPath, 'doc-b.json'), JSON.stringify(docB));
            await saveManifest(bundlePath, {
                'doc-a': { path: 'files/doc-a.json', type: 'architecture', namespace: 'com.example' },
                'doc-b': { path: 'files/doc-b.json', type: 'architecture', namespace: 'com.example' },
            });
            const client = makeClient({
                getMappedResourceVersions: vi.fn(async (_namespace: string, resource: string) =>
                    resource === 'doc-a' ? ['1.0.0'] : []),
                getMappedResourceByVersion: vi.fn().mockRejectedValue(new Error('boom')),
                createMappedResourceVersion: vi.fn().mockResolvedValue(mappingId('doc-b')),
            });

            await expect(pushWorkspaceToHub(bundlePath, client, { failIfModified: true })).rejects.toThrow(/doc-a: boom/);
            expect(client.createMappedResourceVersion).toHaveBeenCalledOnce();
            expect((await loadManifest(bundlePath))['doc-b'].calmHubId).toBe(mappingId('doc-b'));
        });

        it('reports a non-Error comparison failure', async () => {
            await writeFile(path.join(filesPath, 'doc-a.json'), JSON.stringify({ ...docA, extra: 'edited' }));
            await saveManifest(bundlePath, {
                'doc-a': { path: 'files/doc-a.json', type: 'architecture', namespace: 'com.example' }
            });
            const client = makeClient({
                getMappedResourceVersions: vi.fn().mockResolvedValue(['1.0.0']),
                getMappedResourceByVersion: vi.fn().mockRejectedValue('boom-string'),
            });

            await expect(pushWorkspaceToHub(bundlePath, client, { failIfModified: true })).rejects.toThrow(/doc-a: boom-string/);
            expect(client.createMappedResourceVersion).not.toHaveBeenCalled();
        });

        it('still creates new versions and reports all conflicts before failing', async () => {
            // doc-a exists and changed (conflict); doc-b is new
            await writeFile(path.join(filesPath, 'doc-a.json'), JSON.stringify({ ...docA, extra: 'edited' }));
            await writeFile(path.join(filesPath, 'doc-b.json'), JSON.stringify(docB));
            await saveManifest(bundlePath, {
                'doc-a': { path: 'files/doc-a.json', type: 'architecture', namespace: 'com.example' },
                'doc-b': { path: 'files/doc-b.json', type: 'architecture', namespace: 'com.example' },
            });
            const client = makeClient({
                getMappedResourceVersions: vi.fn(async (_ns: string, mappingId: string) =>
                    mappingId === 'doc-a' ? ['1.0.0'] : []),
                getMappedResourceByVersion: vi.fn().mockResolvedValue(docA),
                createMappedResourceVersion: vi.fn().mockResolvedValue(mappingId('doc-b')),
            });

            await expect(pushWorkspaceToHub(bundlePath, client, { failIfModified: true })).rejects.toThrow(/doc-a@1\.0\.0/);
            expect(client.createMappedResourceVersion).toHaveBeenCalledTimes(1);
            expect(client.createMappedResourceVersion).toHaveBeenCalledWith(
                expect.objectContaining({ mapping: 'doc-b' }),
                JSON.stringify(docB)
            );
        });

        it('succeeds when all versions are new', async () => {
            await writeFile(path.join(filesPath, 'doc-a.json'), JSON.stringify(docA));
            await saveManifest(bundlePath, {
                'doc-a': { path: 'files/doc-a.json', type: 'architecture', namespace: 'com.example' }
            });
            const client = makeClient({
                getMappedResourceVersions: vi.fn().mockResolvedValue([]),
                createMappedResourceVersion: vi.fn().mockResolvedValue(mappingId('doc-a')),
            });

            await expect(pushWorkspaceToHub(bundlePath, client, { failIfModified: true })).resolves.not.toThrow();
            expect(client.createMappedResourceVersion).toHaveBeenCalledTimes(1);
        });
    });

    describe('snapshot versions', () => {
        it('always pushes (overwrites) a snapshot version that already exists, even without --fail-if-modified', async () => {
            const snapshotDoc = { $id: mappingId('doc-a', '1.1.0-SNAPSHOT'), title: 'Doc A', extra: 'edited again' };
            await writeFile(path.join(filesPath, 'doc-a.json'), JSON.stringify(snapshotDoc));
            await saveManifest(bundlePath, {
                'doc-a': { path: 'files/doc-a.json', type: 'architecture', namespace: 'com.example' }
            });
            const client = makeClient({
                getMappedResourceVersions: vi.fn().mockResolvedValue(['1.0.0', '1.1.0-SNAPSHOT']),
                createMappedResourceVersion: vi.fn().mockResolvedValue(mappingId('doc-a', '1.1.0-SNAPSHOT')),
            });

            await pushWorkspaceToHub(bundlePath, client);

            expect(client.createMappedResourceVersion).toHaveBeenCalledWith(
                expect.objectContaining({ version: '1.1.0-SNAPSHOT' }),
                JSON.stringify(snapshotDoc)
            );
        });

        it('overwrites a changed flow snapshot', async () => {
            const flowSnapshot = {
                $id: mappingId('my-flow', '1.1.0-SNAPSHOT', 'flows'),
                'unique-id': 'my-flow',
                name: 'My Flow',
                description: 'edited',
                transitions: [{ 'relationship-unique-id': 'a-to-b', 'sequence-number': 1, description: 'A calls B' }]
            };
            await writeFile(path.join(filesPath, 'flow.json'), JSON.stringify(flowSnapshot));
            await saveManifest(bundlePath, {
                'flow': { path: 'files/flow.json', type: 'flow', namespace: 'com.example' }
            });
            const client = makeClient({
                getMappedResourceVersions: vi.fn().mockResolvedValue(['1.0.0', '1.1.0-SNAPSHOT']),
                getMappedResourceByVersion: vi.fn().mockResolvedValue({ ...flowSnapshot, description: 'A flow' }),
                createMappedResourceVersion: vi.fn().mockResolvedValue(mappingId('my-flow', '1.1.0-SNAPSHOT', 'flows')),
            });

            await pushWorkspaceToHub(bundlePath, client);

            expect(client.createMappedResourceVersion).toHaveBeenCalledWith(
                expect.objectContaining({ type: 'flows', version: '1.1.0-SNAPSHOT' }),
                JSON.stringify(flowSnapshot)
            );
        });

        it('skips a snapshot version whose content is unchanged on CalmHub, without saving the manifest', async () => {
            const snapshotDoc = { $id: mappingId('doc-a', '1.1.0-SNAPSHOT'), title: 'Doc A' };
            await writeFile(path.join(filesPath, 'doc-a.json'), JSON.stringify(snapshotDoc));
            await saveManifest(bundlePath, {
                'doc-a': { path: 'files/doc-a.json', type: 'architecture', namespace: 'com.example' }
            });
            const client = makeClient({
                getMappedResourceVersions: vi.fn().mockResolvedValue(['1.0.0', '1.1.0-SNAPSHOT']),
                getMappedResourceByVersion: vi.fn().mockResolvedValue({ ...snapshotDoc }),
            });
            const saveSpy = vi.spyOn(bundle, 'saveManifest');

            await pushWorkspaceToHub(bundlePath, client);

            expect(client.getMappedResourceByVersion).toHaveBeenCalledWith(
                'com.example', 'doc-a', '1.1.0-SNAPSHOT', 'architectures'
            );
            expect(client.createMappedResourceVersion).not.toHaveBeenCalled();
            expect(saveSpy).not.toHaveBeenCalled();
        });

        it('reports a failure when the existing snapshot cannot be fetched to compare', async () => {
            const snapshotDoc = { $id: mappingId('doc-a', '1.1.0-SNAPSHOT'), title: 'Doc A' };
            await writeFile(path.join(filesPath, 'doc-a.json'), JSON.stringify(snapshotDoc));
            await saveManifest(bundlePath, {
                'doc-a': { path: 'files/doc-a.json', type: 'architecture', namespace: 'com.example' }
            });
            const client = makeClient({
                getMappedResourceVersions: vi.fn().mockResolvedValue(['1.1.0-SNAPSHOT']),
                getMappedResourceByVersion: vi.fn().mockRejectedValue(new Error('boom')),
            });

            await expect(pushWorkspaceToHub(bundlePath, client)).rejects.toThrow(/doc-a: boom/);
            expect(client.createMappedResourceVersion).not.toHaveBeenCalled();
        });

        it('--fail-if-modified has no effect on a snapshot version — it still overwrites instead of conflicting', async () => {
            const snapshotDoc = { $id: mappingId('doc-a', '1.1.0-SNAPSHOT'), title: 'Doc A', extra: 'edited again' };
            await writeFile(path.join(filesPath, 'doc-a.json'), JSON.stringify(snapshotDoc));
            await saveManifest(bundlePath, {
                'doc-a': { path: 'files/doc-a.json', type: 'architecture', namespace: 'com.example' }
            });
            const client = makeClient({
                getMappedResourceVersions: vi.fn().mockResolvedValue(['1.1.0-SNAPSHOT']),
                createMappedResourceVersion: vi.fn().mockResolvedValue(mappingId('doc-a', '1.1.0-SNAPSHOT')),
            });

            await expect(pushWorkspaceToHub(bundlePath, client, { failIfModified: true })).resolves.not.toThrow();

            expect(client.createMappedResourceVersion).toHaveBeenCalledTimes(1);
        });
    });

    describe('snapshot dependency guard', () => {
        beforeEach(() => {
            vi.mocked(findSnapshotDependencyViolations).mockClear();
        });

        it('scans the workspace for snapshot dependencies once per push', async () => {
            for (const id of ['doc-a', 'doc-b', 'doc-c']) {
                await writeFile(path.join(filesPath, `${id}.json`), JSON.stringify({ $id: mappingId(id), title: id }));
            }
            await saveManifest(bundlePath, {
                'doc-a': { path: 'files/doc-a.json', type: 'architecture', namespace: 'com.example' },
                'doc-b': { path: 'files/doc-b.json', type: 'architecture', namespace: 'com.example' },
                'doc-c': { path: 'files/doc-c.json', type: 'architecture', namespace: 'com.example' },
            });
            const client = makeClient();

            await pushWorkspaceToHub(bundlePath, client);

            expect(client.createMappedResourceVersion).toHaveBeenCalledTimes(3);
            expect(findSnapshotDependencyViolations).toHaveBeenCalledTimes(1);
        });

        it('does not scan when no release is published', async () => {
            await writeFile(path.join(filesPath, 'doc-a.json'), JSON.stringify({ $id: mappingId('doc-a', '1.0.0-SNAPSHOT'), title: 'Doc A' }));
            await saveManifest(bundlePath, {
                'doc-a': { path: 'files/doc-a.json', type: 'architecture', namespace: 'com.example' },
            });

            await pushWorkspaceToHub(bundlePath, makeClient());

            expect(findSnapshotDependencyViolations).not.toHaveBeenCalled();
        });

        it('refuses to push a non-snapshot document that depends on a tracked snapshot, but still pushes the snapshot itself', async () => {
            const docASnapshot = { $id: mappingId('doc-a', '1.0.0-SNAPSHOT'), title: 'Doc A' };
            const docBWithDep = {
                $id: mappingId('doc-b', '1.0.0'),
                title: 'Doc B',
                interfaces: [{ $ref: mappingId('doc-a', '1.0.0-SNAPSHOT') }],
            };
            await writeFile(path.join(filesPath, 'doc-a.json'), JSON.stringify(docASnapshot));
            await writeFile(path.join(filesPath, 'doc-b.json'), JSON.stringify(docBWithDep));
            await saveManifest(bundlePath, {
                'doc-a': { path: 'files/doc-a.json', type: 'architecture', namespace: 'com.example' },
                'doc-b': { path: 'files/doc-b.json', type: 'architecture', namespace: 'com.example' },
            });
            const client = makeClient({
                getMappedResourceVersions: vi.fn().mockResolvedValue([]),
                createMappedResourceVersion: vi.fn().mockResolvedValue(mappingId('doc-a')),
            });

            const result = pushWorkspaceToHub(bundlePath, client);
            await expect(result).rejects.toThrow(/doc-b depends on snapshot/);
            await expect(result).rejects.toThrow(/calm workspace release/);
            await expect(result).rejects.not.toThrow(/calm workspace bump/);

            expect(client.createMappedResourceVersion).toHaveBeenCalledWith(
                expect.objectContaining({ mapping: 'doc-a' }),
                JSON.stringify(docASnapshot)
            );
            expect(client.createMappedResourceVersion).not.toHaveBeenCalledWith(
                expect.objectContaining({ mapping: 'doc-b' }),
                expect.anything()
            );
        });

        it('does not block an already-published release that depends on a snapshot, since nothing is sent for it', async () => {
            const docASnapshot = { $id: mappingId('doc-a', '1.1.0-SNAPSHOT'), title: 'Doc A' };
            const docBWithDep = { $id: mappingId('doc-b', '1.0.0'), title: 'Doc B', interfaces: [{ $ref: 'doc-a' }] };
            await writeFile(path.join(filesPath, 'doc-a.json'), JSON.stringify(docASnapshot));
            await writeFile(path.join(filesPath, 'doc-b.json'), JSON.stringify(docBWithDep));
            await saveManifest(bundlePath, {
                'doc-a': { path: 'files/doc-a.json', type: 'architecture', namespace: 'com.example' },
                'doc-b': { path: 'files/doc-b.json', type: 'architecture', namespace: 'com.example' },
            });
            const client = makeClient({
                getMappedResourceVersions: vi.fn().mockResolvedValue(['1.0.0']),
                createMappedResourceVersion: vi.fn().mockResolvedValue(mappingId('doc-a')),
            });

            await expect(pushWorkspaceToHub(bundlePath, client)).resolves.not.toThrow();

            expect(client.createMappedResourceVersion).toHaveBeenCalledTimes(1);
            expect(client.createMappedResourceVersion).toHaveBeenCalledWith(
                expect.objectContaining({ mapping: 'doc-a' }),
                JSON.stringify(docASnapshot)
            );
        });

        it('does not guard a snapshot document pushing itself even if it depends on another snapshot', async () => {
            const docASnapshot = { $id: mappingId('doc-a', '1.0.0-SNAPSHOT'), title: 'Doc A' };
            const docBSnapshot = {
                $id: mappingId('doc-b', '1.0.0-SNAPSHOT'),
                title: 'Doc B',
                interfaces: [{ $ref: mappingId('doc-a', '1.0.0-SNAPSHOT') }],
            };
            await writeFile(path.join(filesPath, 'doc-a.json'), JSON.stringify(docASnapshot));
            await writeFile(path.join(filesPath, 'doc-b.json'), JSON.stringify(docBSnapshot));
            await saveManifest(bundlePath, {
                'doc-a': { path: 'files/doc-a.json', type: 'architecture', namespace: 'com.example' },
                'doc-b': { path: 'files/doc-b.json', type: 'architecture', namespace: 'com.example' },
            });
            const client = makeClient({
                getMappedResourceVersions: vi.fn().mockResolvedValue([]),
                createMappedResourceVersion: vi.fn().mockResolvedValue(mappingId('doc-a')),
            });

            await expect(pushWorkspaceToHub(bundlePath, client)).resolves.not.toThrow();

            expect(client.createMappedResourceVersion).toHaveBeenCalledTimes(2);
        });
    });
});
