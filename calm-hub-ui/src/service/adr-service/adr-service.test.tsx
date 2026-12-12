import { describe, expect, it } from 'vitest';
import { AdrService } from './adr-service.js';
import axios from 'axios';
import fs from 'fs';
import { http, HttpResponse } from 'msw';
import { startMswServer } from '../../test-support/msw-server.js';

const ax = axios.create();
const { server } = startMswServer();

const namespace = 'test-namespace';
const adrId = '1';
const revision = '1';
const expectedAdr = JSON.parse(fs.readFileSync('./src/fixtures/adr.json', 'utf8'));

const errorStatusCodes = [400, 401, 403, 404, 500];

describe('Adr Service ', () => {
    const adrService = new AdrService(ax);

    it('should retrieve all the ADR summaries for a given namespace', async () => {
        const expectedAdrSummaries = [{ id: 1, title: 'Use CALM', status: 'accepted' }, { id: 2, title: 'Use React', status: 'proposed' }];
        server.use(http.get(`/api/calm/namespaces/${namespace}/adrs`, () => HttpResponse.json({
            values: expectedAdrSummaries,
        })));
        const actualAdrSummaries = await adrService.fetchAdrSummaries(namespace);
        expect(actualAdrSummaries).toEqual(expectedAdrSummaries);
    });

    it.each(errorStatusCodes)(
        'should throw an error when backend service returns an unsuccessful status code while retrieving all the ADR summaries',
        async (errorStatusCode) => {
            const errorMessage = `
        {
            "message": "An Error Occurred",
        }`;
            server.use(http.get(`/api/calm/namespaces/${namespace}/adrs`, () => new HttpResponse(errorMessage, { status: errorStatusCode })));
            await expect(async () => await adrService.fetchAdrSummaries(namespace)).rejects.toThrowError();
        }
    );

    it('should retrieve all the revisions for an ADR in a given namespace', async () => {
        const expectedRevisions = [1, 2];
        server.use(http.get(`/api/calm/namespaces/${namespace}/adrs/${adrId}/revisions`, () => HttpResponse.json({
            values: expectedRevisions,
        })));
        const actualRevisions = await adrService.fetchAdrRevisions(namespace, adrId);
        expect(actualRevisions).toEqual(expectedRevisions);
    });

    it.each(errorStatusCodes)(
        'should throw an error when backend service returns an unsuccessful status code while retrieving all the revisions for an ADR',
        async (errorStatusCode) => {
            const errorMessage = `
        {
            "message": "An Error Occurred",
        }`;
            server.use(http.get(`/api/calm/namespaces/${namespace}/adrs/${adrId}/revisions`, () => new HttpResponse(errorMessage, { status: errorStatusCode })));
            await expect(
                async () => await adrService.fetchAdrRevisions(namespace, adrId)
            ).rejects.toThrowError();
        }
    );

    it('should retrieve an adr revision', async () => {
        server.use(http.get(`/api/calm/namespaces/${namespace}/adrs/${adrId}/revisions/${revision}`, () => HttpResponse.json(expectedAdr)));
        const actualAdr = await adrService.fetchAdr(namespace, adrId, revision);
        expect(actualAdr).toEqual(expectedAdr);
    });

    it.each(errorStatusCodes)(
        'should throw an error when backend service returns an unsuccessful status code while retrieving a specific revision of an ADR',
        async (errorStatusCode) => {
            const errorMessage = `
        {
            "message": "An Error Occurred",
        }`;
            server.use(http.get(`/api/calm/namespaces/${namespace}/adrs/${adrId}/revisions/${revision}`, () => new HttpResponse(errorMessage, { status: errorStatusCode })));
            await expect(
                async () => await adrService.fetchAdr(namespace, adrId, revision)
            ).rejects.toThrowError();
        }
    );
});
