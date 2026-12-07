import axios from 'axios';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { startMswServer } from '../test-support/msw-server.js';
import { AdrService } from './adr-service/adr-service.js';
import { CalmService } from './calm-service.js';
import { InterfaceService } from './interface-service.js';
import { SearchService } from './search-service.js';
import { archivedParams } from './utils/archived-params.js';

vi.mock('../authService.js', () => ({ getAuthHeaders: vi.fn().mockResolvedValue({}) }));

const ax = axios.create();
const { server, requests } = startMswServer();
const NS = '/api/calm/namespaces/finos';
const includeArchived = (index: number) => new URL(requests[index].url).searchParams.get('includeArchived');

describe('archivedParams', () => {
    it('adds the request option only when archived items are wanted', () => {
        expect(archivedParams(true)).toEqual({ params: { includeArchived: true } });
        expect(archivedParams(false)).toEqual({});
    });
});

describe('the summary lists with includeArchived', () => {
    const calm = new CalmService(ax);
    const cases: [string, string, () => Promise<unknown>, () => Promise<unknown>][] = [
        ['architectures', `${NS}/architectures`, () => calm.fetchArchitectureSummaries('finos'),
            () => calm.fetchArchitectureSummaries('finos', undefined, undefined, true)],
        ['patterns', `${NS}/patterns`, () => calm.fetchPatternSummaries('finos'),
            () => calm.fetchPatternSummaries('finos', undefined, undefined, true)],
        ['flows', `${NS}/flows`, () => calm.fetchFlowSummaries('finos'), () => calm.fetchFlowSummaries('finos', true)],
        ['standards', `${NS}/standards`, () => calm.fetchStandardSummaries('finos'),
            () => calm.fetchStandardSummaries('finos', true)],
        ['adrs', `${NS}/adrs`, () => new AdrService(ax).fetchAdrSummaries('finos'),
            () => new AdrService(ax).fetchAdrSummaries('finos', true)],
        ['interfaces', `${NS}/interfaces`, () => new InterfaceService(ax).fetchInterfacesForNamespace('finos'),
            () => new InterfaceService(ax).fetchInterfacesForNamespace('finos', true)],
    ];

    it.each(cases)('asks for archived %s only when told to', async (_type, path, without, withArchived) => {
        server.use(http.get(path, () => HttpResponse.json({ values: [] })));

        await without();
        await withArchived();

        expect(includeArchived(0)).toBeNull();
        expect(includeArchived(1)).toBe('true');
    });

    it('keeps the page query of a paged list beside includeArchived', async () => {
        server.use(http.get(`${NS}/architectures`, () => HttpResponse.json({ values: [] })));

        await calm.fetchArchitectureSummaries('finos', 2, 4, true);

        const query = new URL(requests[0].url).searchParams;
        expect([query.get('limit'), query.get('offset'), query.get('includeArchived')]).toEqual(['2', '4', 'true']);
    });
});

describe('search with includeArchived', () => {
    it('asks for archived documents only when told to', async () => {
        server.use(http.get('/calm/search', () => HttpResponse.json({})));
        const search = new SearchService(ax);

        await search.search('quokka');
        await search.search('quokka', true);

        expect(new URL(requests[0].url).searchParams.get('q')).toBe('quokka');
        expect(includeArchived(0)).toBeNull();
        expect(includeArchived(1)).toBe('true');
    });
});
