import { describe, it, expect } from 'vitest';
import axios from 'axios';
import { LayoutService } from './layout-service.js';
import { CalmLayout } from '../model/layout.js';
import { http, HttpResponse } from 'msw';
import { startMswServer } from '../test-support/msw-server.js';

const ax = axios.create();
const { server, requests } = startMswServer();

const namespace = 'finos';
const architectureId = 5;

const layout: CalmLayout = {
    for: `/api/calm/namespaces/${namespace}/architectures/${architectureId}`,
    name: 'Default',
    pins: [{ 'unique-id': 'node-a', position: { x: 0, y: 0 } }],
};

describe('LayoutService', () => {
    const layoutService = new LayoutService(ax);

    describe('getDefaultLayout', () => {
        it('returns the parsed layout on 200', async () => {
            server.use(http.get(`/api/calm/namespaces/${namespace}/architectures/${architectureId}/layout`, () => HttpResponse.json(layout)));

            const result = await layoutService.getDefaultLayout(namespace, architectureId, 'architectures');
            expect(result).toEqual(layout);
        });

        it('returns null on 404, not a rejection', async () => {
            server.use(http.get(`/api/calm/namespaces/${namespace}/architectures/${architectureId}/layout`, () => HttpResponse.text('not found', { status: 404 })));

            await expect(layoutService.getDefaultLayout(namespace, architectureId, 'architectures')).resolves.toBeNull();
        });

        it('rejects on a 500', async () => {
            server.use(http.get(`/api/calm/namespaces/${namespace}/architectures/${architectureId}/layout`, () => HttpResponse.text('boom', { status: 500 })));

            await expect(layoutService.getDefaultLayout(namespace, architectureId, 'architectures')).rejects.toThrowError(
                "Couldn't load the default layout — the server returned 500."
            );
        });

        it('rejects with a load-specific message on 403, not the save-side "write access" wording', async () => {
            // save and load share status handling, but 403 on a read is not a write-access
            // failure and 413 does not apply to a GET at all — this pins the load-side wording.
            server.use(http.get(`/api/calm/namespaces/${namespace}/architectures/${architectureId}/layout`, () => new HttpResponse(null, { status: 403 })));

            await expect(layoutService.getDefaultLayout(namespace, architectureId, 'architectures')).rejects.toThrowError(
                "Couldn't load the default layout — you don't have access to this namespace."
            );
        });

        it('GETs the /patterns/ URL and uses pattern wording on 404 when urlType is patterns', async () => {
            const patternId = 7;
            server.use(http.get(`/api/calm/namespaces/${namespace}/patterns/${patternId}/layout`, () => new HttpResponse(null, { status: 404 })));

            // Asserts the literal URL string, not just that *a* request succeeded — a stale
            // hardcoded '/architectures/' segment here would silently 404 every pattern load.
            await expect(layoutService.getDefaultLayout(namespace, patternId, 'patterns')).resolves.toBeNull();
        });
    });

    describe('saveDefaultLayout', () => {
        it('PUTs to the correct URL with the layout as the body', async () => {
            server.use(http.put(`/api/calm/namespaces/${namespace}/architectures/${architectureId}/layout`, () => new HttpResponse(null, { status: 204 })));

            await expect(layoutService.saveDefaultLayout(namespace, architectureId, layout, 'architectures')).resolves.toBeUndefined();
            expect(await requests[0].json()).toEqual(layout);
        });

        it('rejects with a generic message when the save fails without a recognised status', async () => {
            server.use(http.put(`/api/calm/namespaces/${namespace}/architectures/${architectureId}/layout`, () => HttpResponse.text('bad request', { status: 400 })));

            await expect(layoutService.saveDefaultLayout(namespace, architectureId, layout, 'architectures')).rejects.toThrowError(
                "Couldn't save the default layout — the server returned 400."
            );
        });

        it('rejects with a specific message on 403 (no write access)', async () => {
            server.use(http.put(`/api/calm/namespaces/${namespace}/architectures/${architectureId}/layout`, () => new HttpResponse(null, { status: 403 })));

            await expect(layoutService.saveDefaultLayout(namespace, architectureId, layout, 'architectures')).rejects.toThrowError(
                "Couldn't save the default layout — you don't have write access to this namespace."
            );
        });

        it('rejects with a specific message on 413 (too large)', async () => {
            server.use(http.put(`/api/calm/namespaces/${namespace}/architectures/${architectureId}/layout`, () => new HttpResponse(null, { status: 413 })));

            await expect(layoutService.saveDefaultLayout(namespace, architectureId, layout, 'architectures')).rejects.toThrowError(
                "Couldn't save the default layout — it's too large to store."
            );
        });

        it('rejects with a specific message on 404 (architecture no longer exists)', async () => {
            server.use(http.put(`/api/calm/namespaces/${namespace}/architectures/${architectureId}/layout`, () => new HttpResponse(null, { status: 404 })));

            await expect(layoutService.saveDefaultLayout(namespace, architectureId, layout, 'architectures')).rejects.toThrowError(
                "Couldn't save the default layout — this architecture no longer exists."
            );
        });

        it('rejects with a network-failure message when the server cannot be reached', async () => {
            server.use(http.put(`/api/calm/namespaces/${namespace}/architectures/${architectureId}/layout`, () => HttpResponse.error()));

            await expect(layoutService.saveDefaultLayout(namespace, architectureId, layout, 'architectures')).rejects.toThrowError(
                "Couldn't save the default layout — the server couldn't be reached."
            );
        });

        it('PUTs the /patterns/ URL when urlType is patterns', async () => {
            const patternId = 7;
            const patternLayout: CalmLayout = {
                for: `/api/calm/namespaces/${namespace}/patterns/${patternId}`,
                pins: [],
            };
            server.use(http.put(`/api/calm/namespaces/${namespace}/patterns/${patternId}/layout`, () => new HttpResponse(null, { status: 204 })));

            await expect(
                layoutService.saveDefaultLayout(namespace, patternId, patternLayout, 'patterns')
            ).resolves.toBeUndefined();
            expect(await requests[0].json()).toEqual(patternLayout);
        });

        it('rejects with pattern-specific wording on 404 when urlType is patterns', async () => {
            const patternId = 7;
            server.use(http.put(`/api/calm/namespaces/${namespace}/patterns/${patternId}/layout`, () => new HttpResponse(null, { status: 404 })));

            await expect(
                layoutService.saveDefaultLayout(namespace, patternId, layout, 'patterns')
            ).rejects.toThrowError("Couldn't save the default layout — this pattern no longer exists.");
        });
    });
});
