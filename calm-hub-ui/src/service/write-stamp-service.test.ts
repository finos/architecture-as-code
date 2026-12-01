import axios from 'axios';
import AxiosMockAdapter from 'axios-mock-adapter';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WriteStampService } from './write-stamp-service.js';

vi.mock('../authService.js', () => ({ getAuthHeaders: vi.fn().mockResolvedValue({}) }));

const ax = axios.create();
const mock = new AxiosMockAdapter(ax);
const service = new WriteStampService(ax);
const URL = '/api/calm/namespaces/finos%20ns/architectures/42/versions';

describe('WriteStampService', () => {
    afterEach(() => mock.reset());

    it('asks for the detailed version list and keys the stamps by version', async () => {
        mock.onGet(URL, { params: { detail: true } }).reply(200, {
            values: [
                { version: '1.0.0', createdBy: 'alice', creationDateTime: '2026-11-30T10:15:30.123Z' },
                { version: 2, updatedBy: 'bob' },
            ],
        });

        const stamps = await service.fetchVersionStamps('finos ns', 'architectures', '42');

        expect(stamps).toEqual({
            '1.0.0': { createdBy: 'alice', creationDateTime: '2026-11-30T10:15:30.123Z' },
            '2': { updatedBy: 'bob' },
        });
    });

    it('asks the name-based route for a slug id', async () => {
        mock.onGet('/calm/namespaces/finos%20ns/patterns/my%2Fpattern/versions', { params: { detail: true } }).reply(200, {
            values: [{ version: '1.0.0', createdBy: 'alice' }],
        });

        expect(await service.fetchVersionStamps('finos ns', 'patterns', 'my/pattern')).toEqual({
            '1.0.0': { createdBy: 'alice' },
        });
    });

    it('leaves out entries with no version or no stamps, and fields that are not text', async () => {
        mock.onGet(URL).reply(200, {
            values: [null, 'x', { createdBy: 'no version' }, { version: '1.0.0' }, { version: '2.0.0', createdBy: 7, updatedBy: '' }],
        });

        expect(await service.fetchVersionStamps('finos ns', 'architectures', '42')).toEqual({});
    });

    it('gives no stamps for a reply with no list', async () => {
        mock.onGet(URL).reply(200, {});

        expect(await service.fetchVersionStamps('finos ns', 'architectures', '42')).toEqual({});
    });

    it('rejects when the request fails', async () => {
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        mock.onGet(URL).reply(500);

        await expect(service.fetchVersionStamps('finos ns', 'architectures', '42')).rejects.toThrow(
            'Error fetching version stamps for architectures 42:'
        );
        consoleError.mockRestore();
    });
});
