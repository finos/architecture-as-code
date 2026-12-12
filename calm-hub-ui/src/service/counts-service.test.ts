import { describe, it, expect } from 'vitest';
import axios from 'axios';
import { http, HttpResponse } from 'msw';
import { CountsService } from './counts-service.js';
import { startMswServer } from '../test-support/msw-server.js';

describe('CountsService', () => {
    const { server } = startMswServer();
    const service = new CountsService(axios.create());

    describe('fetchNamespaceCounts', () => {
        const expected = [
            {
                namespace: 'finos',
                architectures: 2,
                patterns: 1,
                flows: 3,
                standards: 1,
                adrs: 2,
                interfaces: 1,
                total: 10,
            },
        ];

        it('calls the correct endpoint and returns the counts values', async () => {
            server.use(http.get('/api/calm/namespaces/counts', () => HttpResponse.json({ values: expected })));

            const result = await service.fetchNamespaceCounts();
            expect(result).toEqual(expected);
        });

        it('returns namespace counts sorted alphabetically by namespace regardless of API response order', async () => {
            const zebra = { ...expected[0], namespace: 'zebra' };
            const apple = { ...expected[0], namespace: 'apple' };
            server.use(http.get('/api/calm/namespaces/counts', () => HttpResponse.json({ values: [zebra, apple] })));

            const result = await service.fetchNamespaceCounts();
            expect(result.map((r) => r.namespace)).toEqual(['apple', 'zebra']);
        });

        it('returns an empty array when values is missing', async () => {
            server.use(http.get('/api/calm/namespaces/counts', () => HttpResponse.json({})));

            const result = await service.fetchNamespaceCounts();
            expect(result).toEqual([]);
        });

        it('returns an empty array when values is empty', async () => {
            server.use(http.get('/api/calm/namespaces/counts', () => HttpResponse.json({ values: [] })));

            const result = await service.fetchNamespaceCounts();
            expect(result).toEqual([]);
        });

        it('rejects when the backend returns an error status', async () => {
            server.use(http.get('/api/calm/namespaces/counts', () => HttpResponse.json({ message: 'Error' }, { status: 500 })));

            await expect(service.fetchNamespaceCounts()).rejects.toThrowError();
        });
    });

    describe('fetchDomainCounts', () => {
        const expected = [
            { domain: 'security', controlCount: 5 },
            { domain: 'compliance', controlCount: 0 },
        ];

        it('calls the correct endpoint and returns the counts values', async () => {
            server.use(http.get('/api/calm/domains/counts', () => HttpResponse.json({ values: expected })));

            const result = await service.fetchDomainCounts();
            expect(result).toEqual(expected);
        });

        it('returns an empty array when values is missing', async () => {
            server.use(http.get('/api/calm/domains/counts', () => HttpResponse.json({})));

            const result = await service.fetchDomainCounts();
            expect(result).toEqual([]);
        });

        it('rejects when the backend returns an error status', async () => {
            server.use(http.get('/api/calm/domains/counts', () => HttpResponse.json({ message: 'Error' }, { status: 500 })));

            await expect(service.fetchDomainCounts()).rejects.toThrowError();
        });
    });
});
