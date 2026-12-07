import axios from 'axios';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { startMswServer } from '../test-support/msw-server.js';
import { ArchiveService } from './archive-service.js';

vi.mock('../authService.js', () => ({ getAuthHeaders: vi.fn().mockResolvedValue({}) }));

const { server, requests } = startMswServer();
const service = new ArchiveService(axios.create());
const DOCUMENT = '/api/calm/namespaces/finos%20ns/architectures/42/metadata';
const VERSION = '/api/calm/namespaces/finos%20ns/architectures/42/versions/1.0.0/metadata';

describe('ArchiveService', () => {
    beforeEach(() => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        return () => vi.restoreAllMocks();
    });

    it('reads the archive state of a document', async () => {
        server.use(http.get(DOCUMENT, () => HttpResponse.json({
            status: 'ARCHIVED',
            user: { team: 'payments' },
            calm: { archivedDateTime: '2026-12-02T10:00:00.000Z', archivedBy: 'alice' },
        })));

        expect(await service.fetchMetadata({ namespace: 'finos ns', typeSegment: 'architectures', id: '42' })).toEqual({
            status: 'ARCHIVED',
            user: { team: 'payments' },
            calm: { archivedDateTime: '2026-12-02T10:00:00.000Z', archivedBy: 'alice', archivedVia: undefined },
        });
    });

    it('reads a version that is archived through its document', async () => {
        server.use(http.get(VERSION, () => HttpResponse.json({
            user: {},
            calm: { archivedDateTime: '2026-12-02T10:00:00.000Z', archivedBy: 'alice', archivedVia: 'document' },
        })));

        const metadata = await service.fetchMetadata({
            namespace: 'finos ns', typeSegment: 'architectures', id: '42', version: '1.0.0',
        });

        expect(metadata.status).toBe('ACTIVE');
        expect(metadata.calm.archivedVia).toBe('document');
    });

    it('treats a missing or odd body as an active item with no data', async () => {
        server.use(http.get(DOCUMENT, () => HttpResponse.text('nonsense')));

        expect(await service.fetchMetadata({ namespace: 'finos ns', typeSegment: 'architectures', id: '42' })).toEqual({
            status: 'ACTIVE',
            user: {},
            calm: { archivedDateTime: undefined, archivedBy: undefined, archivedVia: undefined },
        });
    });

    it('archives with a merge patch that sets the status', async () => {
        server.use(http.patch(DOCUMENT, () => HttpResponse.json({ status: 'ARCHIVED', user: {}, calm: { archivedBy: 'alice' } })));

        const metadata = await service.archive({ namespace: 'finos ns', typeSegment: 'architectures', id: '42' });

        expect(metadata.status).toBe('ARCHIVED');
        expect(requests[0].headers.get('Content-Type')).toBe('application/merge-patch+json');
        expect(await requests[0].json()).toEqual({ status: 'ARCHIVED' });
    });

    it('unarchives with a null status, which removes the key', async () => {
        server.use(http.patch(VERSION, () => HttpResponse.json({ user: {}, calm: {} })));

        const metadata = await service.unarchive({
            namespace: 'finos ns', typeSegment: 'architectures', id: '42', version: '1.0.0',
        });

        expect(metadata.status).toBe('ACTIVE');
        expect(await requests[0].json()).toEqual({ status: null });
    });

    it('sends a slug id to the name-based route', async () => {
        server.use(http.patch('/calm/namespaces/finos%20ns/patterns/my-pattern/metadata', () => HttpResponse.json({ user: {}, calm: {} })));

        await service.archive({ namespace: 'finos ns', typeSegment: 'patterns', id: 'my-pattern' });

        expect(requests).toHaveLength(1);
    });

    it('rejects with a message that names the item when the request fails', async () => {
        server.use(
            http.patch(DOCUMENT, () => new HttpResponse(null, { status: 403 })),
            http.get(VERSION, () => new HttpResponse(null, { status: 500 })),
        );

        await expect(service.archive({ namespace: 'finos ns', typeSegment: 'architectures', id: '42' }))
            .rejects.toThrow('Error archiving architectures 42:');
        await expect(service.fetchMetadata({
            namespace: 'finos ns', typeSegment: 'architectures', id: '42', version: '1.0.0',
        })).rejects.toThrow('Error fetching metadata of architectures 42 version 1.0.0:');
    });

    it('uses the revision route for an ADR, which has revisions and not versions', async () => {
        server.use(http.get('/api/calm/namespaces/finos/adrs/3/revisions/2/metadata', () => HttpResponse.json({ user: {}, calm: {} })));

        await service.fetchMetadata({ namespace: 'finos', typeSegment: 'adrs', id: '3', version: '2' });

        expect(requests).toHaveLength(1);
    });

    it('lists all the versions of a document, archived ones included', async () => {
        server.use(
            http.get('/api/calm/namespaces/finos/architectures/42/versions', () => HttpResponse.json({ values: ['1.0.0'] })),
            http.get('/api/calm/namespaces/finos/adrs/3/revisions', () => HttpResponse.json({ values: [1, 2] })),
        );

        expect(await service.fetchAllVersions('finos', 'architectures', '42')).toEqual(['1.0.0']);
        expect(await service.fetchAllVersions('finos', 'adrs', '3')).toEqual(['1', '2']);
        expect(requests.map((request) => new URL(request.url).searchParams.get('includeArchived'))).toEqual(['true', 'true']);
    });

    it('rejects when all the versions cannot be read', async () => {
        server.use(http.get('/api/calm/namespaces/finos/flows/1/versions', () => new HttpResponse(null, { status: 500 })));

        await expect(service.fetchAllVersions('finos', 'flows', '1')).rejects.toThrow('Error fetching all versions of flows 1:');
    });
});
