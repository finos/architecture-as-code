import { describe, expect, it } from 'vitest';
import { SearchService } from './search-service.js';
import axios from 'axios';
import { http, HttpResponse } from 'msw';
import { startMswServer } from '../test-support/msw-server.js';

const ax = axios.create();
const { server } = startMswServer();

describe('SearchService', () => {
    const searchService = new SearchService(ax);

    describe('search', () => {
        it('should return grouped search results', async () => {
            const expectedResults = {
                architectures: [
                    { namespace: 'finos', id: '1', name: 'Test Arch', description: 'desc' },
                ],
                patterns: [],
                flows: [],
                standards: [],
                interfaces: [],
                controls: [],
                adrs: [],
            };

            server.use(http.get('/calm/search?q=test', () => HttpResponse.json(expectedResults)));
            const actual = await searchService.search('test');
            expect(actual).toEqual(expectedResults);
        });

        it('should encode special characters in query', async () => {
            const expectedResults = {
                architectures: [],
                patterns: [],
                flows: [],
                standards: [],
                interfaces: [],
                controls: [],
                adrs: [],
            };

            server.use(http.get('/calm/search?q=hello%20world', () => HttpResponse.json(expectedResults)));
            const actual = await searchService.search('hello world');
            expect(actual).toEqual(expectedResults);
        });

        it('should throw an error when backend returns error status', async () => {
            server.use(http.get('/calm/search?q=test', () => HttpResponse.json({ message: 'Error' }, { status: 500 })));
            await expect(searchService.search('test')).rejects.toThrowError();
        });

        it('should return results with multiple types populated', async () => {
            const expectedResults = {
                architectures: [
                    { namespace: 'finos', id: '1', name: 'Demo Arch', description: 'demo' },
                ],
                patterns: [
                    { namespace: 'finos', id: '2', name: 'Demo Pattern', description: 'demo' },
                ],
                flows: [],
                standards: [],
                interfaces: [],
                controls: [
                    {
                        namespace: 'api-threats',
                        id: '1',
                        name: 'Demo Control',
                        description: 'demo',
                    },
                ],
                adrs: [],
            };

            server.use(http.get('/calm/search?q=demo', () => HttpResponse.json(expectedResults)));
            const actual = await searchService.search('demo');
            expect(actual).toEqual(expectedResults);
        });
    });
});
