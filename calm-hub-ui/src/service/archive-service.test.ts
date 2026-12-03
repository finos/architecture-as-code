import axios from 'axios';
import AxiosMockAdapter from 'axios-mock-adapter';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ArchiveService } from './archive-service.js';

vi.mock('../authService.js', () => ({ getAuthHeaders: vi.fn().mockResolvedValue({}) }));

const ax = axios.create();
const mock = new AxiosMockAdapter(ax);
const service = new ArchiveService(ax);
const DOCUMENT = '/api/calm/namespaces/finos%20ns/architectures/42/metadata';
const VERSION = '/api/calm/namespaces/finos%20ns/architectures/42/versions/1.0.0/metadata';

describe('ArchiveService', () => {
    beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => undefined));
    afterEach(() => {
        mock.reset();
        vi.restoreAllMocks();
    });

    it('reads the archive state of a document', async () => {
        mock.onGet(DOCUMENT).reply(200, {
            status: 'ARCHIVED',
            user: { team: 'payments' },
            calm: { archivedDateTime: '2026-12-02T10:00:00.000Z', archivedBy: 'alice' },
        });

        expect(await service.fetchMetadata({ namespace: 'finos ns', typeSegment: 'architectures', id: '42' })).toEqual({
            status: 'ARCHIVED',
            user: { team: 'payments' },
            calm: { archivedDateTime: '2026-12-02T10:00:00.000Z', archivedBy: 'alice', archivedVia: undefined },
        });
    });

    it('reads a version that is archived through its document', async () => {
        mock.onGet(VERSION).reply(200, {
            user: {},
            calm: { archivedDateTime: '2026-12-02T10:00:00.000Z', archivedBy: 'alice', archivedVia: 'document' },
        });

        const metadata = await service.fetchMetadata({
            namespace: 'finos ns', typeSegment: 'architectures', id: '42', version: '1.0.0',
        });

        expect(metadata.status).toBe('ACTIVE');
        expect(metadata.calm.archivedVia).toBe('document');
    });

    it('treats a missing or odd body as an active item with no data', async () => {
        mock.onGet(DOCUMENT).reply(200, 'nonsense');

        expect(await service.fetchMetadata({ namespace: 'finos ns', typeSegment: 'architectures', id: '42' })).toEqual({
            status: 'ACTIVE',
            user: {},
            calm: { archivedDateTime: undefined, archivedBy: undefined, archivedVia: undefined },
        });
    });

    it('archives with a merge patch that sets the status', async () => {
        mock.onPatch(DOCUMENT).reply((config) => {
            expect(config.headers?.['Content-Type']).toBe('application/merge-patch+json');
            expect(JSON.parse(config.data)).toEqual({ status: 'ARCHIVED' });
            return [200, { status: 'ARCHIVED', user: {}, calm: { archivedBy: 'alice' } }];
        });

        const metadata = await service.archive({ namespace: 'finos ns', typeSegment: 'architectures', id: '42' });

        expect(metadata.status).toBe('ARCHIVED');
    });

    it('unarchives with a null status, which removes the key', async () => {
        mock.onPatch(VERSION).reply((config) => {
            expect(JSON.parse(config.data)).toEqual({ status: null });
            return [200, { user: {}, calm: {} }];
        });

        const metadata = await service.unarchive({
            namespace: 'finos ns', typeSegment: 'architectures', id: '42', version: '1.0.0',
        });

        expect(metadata.status).toBe('ACTIVE');
    });

    it('sends a slug id to the name-based route', async () => {
        mock.onPatch('/calm/namespaces/finos%20ns/patterns/my-pattern/metadata').reply(200, { user: {}, calm: {} });

        await service.archive({ namespace: 'finos ns', typeSegment: 'patterns', id: 'my-pattern' });

        expect(mock.history.patch).toHaveLength(1);
    });

    it('rejects with a message that names the item when the request fails', async () => {
        mock.onPatch(DOCUMENT).reply(403);

        await expect(service.archive({ namespace: 'finos ns', typeSegment: 'architectures', id: '42' }))
            .rejects.toThrow('Error archiving architectures 42:');
        mock.onGet(VERSION).reply(500);
        await expect(service.fetchMetadata({
            namespace: 'finos ns', typeSegment: 'architectures', id: '42', version: '1.0.0',
        })).rejects.toThrow('Error fetching metadata of architectures 42 version 1.0.0:');
    });

    it('uses the revision route for an ADR, which has revisions and not versions', async () => {
        mock.onGet('/api/calm/namespaces/finos/adrs/3/revisions/2/metadata').reply(200, { user: {}, calm: {} });

        await service.fetchMetadata({ namespace: 'finos', typeSegment: 'adrs', id: '3', version: '2' });

        expect(mock.history.get).toHaveLength(1);
    });

    it('lists all the versions of a document, archived ones included', async () => {
        mock.onGet('/api/calm/namespaces/finos/architectures/42/versions', { params: { includeArchived: true } })
            .reply(200, { values: ['1.0.0'] });
        mock.onGet('/api/calm/namespaces/finos/adrs/3/revisions', { params: { includeArchived: true } })
            .reply(200, { values: [1, 2] });

        expect(await service.fetchAllVersions('finos', 'architectures', '42')).toEqual(['1.0.0']);
        expect(await service.fetchAllVersions('finos', 'adrs', '3')).toEqual(['1', '2']);
    });

    it('rejects when all the versions cannot be read', async () => {
        mock.onGet('/api/calm/namespaces/finos/flows/1/versions').reply(500);

        await expect(service.fetchAllVersions('finos', 'flows', '1')).rejects.toThrow('Error fetching all versions of flows 1:');
    });
});

