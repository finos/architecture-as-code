import { describe, expect, it } from 'vitest';
import axios from 'axios';
import { ConventionService } from './convention-service.js';
import { http, HttpResponse } from 'msw';
import { startMswServer } from '../test-support/msw-server.js';

const ax = axios.create();
const { server } = startMswServer();
const service = new ConventionService(ax);
const base = '/api/calm/namespaces/org.team/conventions/c4-mapping';

describe('ConventionService', () => {

    it('fetches the convention types', async () => {
        const types = [{ type: 'c4-mapping', schema: 'https://calm.finos.org/standards/c4/1.0/c4-mapping.json' }];
        server.use(http.get('/api/calm/convention-types', () => HttpResponse.json({ values: types })));
        await expect(service.fetchConventionTypes()).resolves.toEqual(types);
    });

    it('rejects when the convention types request fails', async () => {
        server.use(http.get('/api/calm/convention-types', () => new HttpResponse(null, { status: 500 })));
        await expect(service.fetchConventionTypes()).rejects.toThrow('Error fetching convention types');
    });

    it('fetches the conventions of a type in a namespace', async () => {
        const conventions = [{ id: 3, name: 'acme', versionCount: 2 }];
        server.use(http.get(base, () => HttpResponse.json({ values: conventions })));
        await expect(service.fetchConventions('org.team', 'c4-mapping')).resolves.toEqual(conventions);
    });

    it('rejects when the conventions request fails', async () => {
        server.use(http.get(base, () => new HttpResponse(null, { status: 500 })));
        await expect(service.fetchConventions('org.team', 'c4-mapping')).rejects.toThrow('Error fetching c4-mapping conventions');
    });

    it('returns the namespace default, or undefined on 204, and rejects on other failures', async () => {
        const resolved = { conventionType: 'c4-mapping', namespace: 'org', conventionId: 1, version: '1.0.0', inherited: true, convention: {} };
        server.use(http.get(`${base}/default`, () => HttpResponse.json(resolved), { once: true }));
        await expect(service.fetchNamespaceDefault('org.team', 'c4-mapping')).resolves.toEqual(resolved);

        server.use(http.get(`${base}/default`, () => new HttpResponse(null, { status: 204 }), { once: true }));
        await expect(service.fetchNamespaceDefault('org.team', 'c4-mapping')).resolves.toBeUndefined();

        server.use(http.get(`${base}/default`, () => new HttpResponse(null, { status: 404 }), { once: true }));
        await expect(service.fetchNamespaceDefault('org.team', 'c4-mapping')).rejects.toThrow('Error fetching the c4-mapping default');

        server.use(http.get(`${base}/default`, () => new HttpResponse(null, { status: 500 }), { once: true }));
        await expect(service.fetchNamespaceDefault('org.team', 'c4-mapping')).rejects.toThrow('Error fetching the c4-mapping default');
    });
});
