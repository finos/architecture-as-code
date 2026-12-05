import axios from 'axios';
import AxiosMockAdapter from 'axios-mock-adapter';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdrService } from './adr-service/adr-service.js';
import { CalmService } from './calm-service.js';
import { InterfaceService } from './interface-service.js';
import { SearchService } from './search-service.js';
import { archivedParams } from './utils/archived-params.js';

vi.mock('../authService.js', () => ({ getAuthHeaders: vi.fn().mockResolvedValue({}) }));

const ax = axios.create();
const mock = new AxiosMockAdapter(ax);
const NS = '/api/calm/namespaces/finos';

describe('archivedParams', () => {
    it('adds the request option only when archived items are wanted', () => {
        expect(archivedParams(true)).toEqual({ params: { includeArchived: true } });
        expect(archivedParams(false)).toEqual({});
    });
});

describe('the summary lists with includeArchived', () => {
    afterEach(() => mock.reset());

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

    it.each(cases)('asks for archived %s only when told to', async (_type, url, without, withArchived) => {
        mock.onGet(url).reply(200, { values: [] });

        await without();
        await withArchived();

        expect(mock.history.get[0].params).toBeUndefined();
        expect(mock.history.get[1].params).toEqual({ includeArchived: true });
    });

    it('keeps the page query of a paged list beside includeArchived', async () => {
        mock.onGet(`${NS}/architectures?limit=2&offset=4`).reply(200, { values: [] });

        await calm.fetchArchitectureSummaries('finos', 2, 4, true);

        expect(mock.history.get[0].url).toBe(`${NS}/architectures?limit=2&offset=4`);
        expect(mock.history.get[0].params).toEqual({ includeArchived: true });
    });
});

describe('search with includeArchived', () => {
    afterEach(() => mock.reset());

    it('asks for archived documents only when told to', async () => {
        mock.onGet('/calm/search?q=quokka').reply(200, {});
        const search = new SearchService(ax);

        await search.search('quokka');
        await search.search('quokka', true);

        expect(mock.history.get[0].params).toBeUndefined();
        expect(mock.history.get[1].params).toEqual({ includeArchived: true });
    });
});
