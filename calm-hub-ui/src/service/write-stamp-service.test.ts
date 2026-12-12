import axios from 'axios';
import { describe, expect, it, vi } from 'vitest';
import { WriteStampService } from './write-stamp-service.js';
import { http, HttpResponse } from 'msw';
import { startMswServer } from '../test-support/msw-server.js';

vi.mock('../authService.js', () => ({ getAuthHeaders: vi.fn().mockResolvedValue({}) }));

const ax = axios.create();
const { server, requests } = startMswServer();
const service = new WriteStampService(ax);
const VERSIONS_PATH = '/api/calm/namespaces/finos%20ns/architectures/42/versions';

describe('WriteStampService', () => {

    it('asks for the detailed version list and keys the stamps by version', async () => {
        server.use(http.get(VERSIONS_PATH, () => HttpResponse.json({
            values: [
                { version: '1.0.0', createdBy: 'alice', creationDateTime: '2026-11-30T10:15:30.123Z' },
                { version: 2, updatedBy: 'bob' },
            ],
        })));

        const stamps = await service.fetchVersionStamps('finos ns', 'architectures', '42');

        expect(stamps).toEqual({
            '1.0.0': { createdBy: 'alice', creationDateTime: '2026-11-30T10:15:30.123Z' },
            '2': { updatedBy: 'bob' },
        });
        expect(new URL(requests[0].url).searchParams.get('detail')).toBe('true');
    });

    it('asks the name-based route for a slug id', async () => {
        server.use(http.get('/calm/namespaces/finos%20ns/patterns/my%2Fpattern/versions', () => HttpResponse.json({
            values: [{ version: '1.0.0', createdBy: 'alice' }],
        })));

        expect(await service.fetchVersionStamps('finos ns', 'patterns', 'my/pattern')).toEqual({
            '1.0.0': { createdBy: 'alice' },
        });
        expect(new URL(requests[0].url).searchParams.get('detail')).toBe('true');
    });

    it('leaves out entries with no version or no stamps, and fields that are not text', async () => {
        server.use(http.get(VERSIONS_PATH, () => HttpResponse.json({
            values: [null, 'x', { createdBy: 'no version' }, { version: '1.0.0' }, { version: '2.0.0', createdBy: 7, updatedBy: '' }],
        })));

        expect(await service.fetchVersionStamps('finos ns', 'architectures', '42')).toEqual({});
    });

    it('gives no stamps for a reply with no list', async () => {
        server.use(http.get(VERSIONS_PATH, () => HttpResponse.json({})));

        expect(await service.fetchVersionStamps('finos ns', 'architectures', '42')).toEqual({});
    });

    it('rejects when the request fails', async () => {
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        server.use(http.get(VERSIONS_PATH, () => new HttpResponse(null, { status: 500 })));

        await expect(service.fetchVersionStamps('finos ns', 'architectures', '42')).rejects.toThrow(
            'Error fetching version stamps for architectures 42:'
        );
        consoleError.mockRestore();
    });
});
