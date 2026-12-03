import axios, { Axios } from 'axios';
import { http, HttpResponse } from 'msw';
import { useMswServer } from '../test/mocks/msw-server';
import { CalmHubDocumentLoader } from './calmhub-document-loader';
import { DirectUrlDocumentLoader } from './direct-url-document-loader';
import { MultiStrategyDocumentLoader } from './multi-strategy-document-loader';

// Regression test for a bug where CalmHubDocumentLoader claimed ownership of *any* http(s)
// reference (not just ones actually hosted on CalmHub), tried to load it from CalmHub, failed
// fatally, and short-circuited MultiStrategyDocumentLoader before DirectUrlDocumentLoader ever got
// a turn — even when the URL's host was allowlisted for direct loading.
describe('CalmHubDocumentLoader + DirectUrlDocumentLoader fall-through', () => {
    const calmHubBaseUrl = 'http://local-calmhub';
    const allowedHost = 'schemas.example.com';

    let hubAx: Axios;
    let directAx: Axios;
    let multi: MultiStrategyDocumentLoader;

    const { server } = useMswServer();

    beforeEach(() => {
        hubAx = axios.create({ baseURL: calmHubBaseUrl });
        directAx = axios.create({});

        const calmHubLoader = new CalmHubDocumentLoader(calmHubBaseUrl, false, undefined, hubAx);
        const directLoader = new DirectUrlDocumentLoader(false, directAx, [allowedHost]);
        multi = new MultiStrategyDocumentLoader([calmHubLoader, directLoader]);
    });

    it('falls through to DirectUrlDocumentLoader for an allowlisted host not hosted on CalmHub', async () => {
        const externalUrl = `https://${allowedHost}/core.json`;
        server.use(http.get(externalUrl, () => HttpResponse.json({ '$id': externalUrl, 'title': 'schema' })));

        const document = await multi.loadMissingDocument(externalUrl, 'schema');

        expect(document).toEqual({ '$id': externalUrl, 'title': 'schema' });
    });

    it('still surfaces a fatal error when the URL host is not allowlisted anywhere', async () => {
        await expect(multi.loadMissingDocument('https://not-allowed.example.com/core.json', 'schema'))
            .rejects.toThrow('is not allowlisted');
    });
});
