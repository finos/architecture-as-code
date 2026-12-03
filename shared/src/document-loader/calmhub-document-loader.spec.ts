import axios, { Axios } from 'axios';
import { http, HttpResponse } from 'msw';
import { CalmHubDocumentLoader } from './calmhub-document-loader';
import { DocumentLoadError } from './document-loader';
import { SchemaDirectory } from '../schema-directory';
import { AuthPlugin } from '..';
import { useMswServer } from '../test/mocks/msw-server';

const calmHubBaseUrl = 'http://local-calmhub';

const ax = axios.create({ baseURL: calmHubBaseUrl });
const { server } = useMswServer();

beforeEach(() => {
    server.use(http.get(`${calmHubBaseUrl}/schemas/2025-03/meta/core.json`, () => HttpResponse.json({
        '$id': 'https://calm.finos.org/calm/schemas/2025-03/meta/core.json',
        'value': 'test'
    })));
});

describe('calmhub-document-loader', () => {
    let calmHubDocumentLoader: CalmHubDocumentLoader;
    const schemaDirectory: SchemaDirectory = {} as unknown as SchemaDirectory;
    beforeEach(() => {
        calmHubDocumentLoader = new CalmHubDocumentLoader(calmHubBaseUrl, false, undefined, ax);
        calmHubDocumentLoader.initialise(schemaDirectory);
    });

    it('loads a document from CalmHub', async () => {
        const calmHubUrl = 'calm:/schemas/2025-03/meta/core.json';
        const document = await calmHubDocumentLoader.loadMissingDocument(calmHubUrl, 'schema');
        expect(document).toEqual({
            '$id': 'https://calm.finos.org/calm/schemas/2025-03/meta/core.json',
            'value': 'test'
        });
    });
    
    it('fails to load a document with invalid url scheme', async () => {
        const calmHubUrl = 'ftp://schemas/2025-03/meta/core.json';
        await expect(async () => await calmHubDocumentLoader.loadMissingDocument(calmHubUrl, 'schema')).rejects.toThrow();
    });
    
    it('calls configured auth plugin if provided', async () => {
        const authPlugin: AuthPlugin = {
            getAuthHeaders: vi.fn().mockResolvedValue({ 'Authorization': 'Bearer test-token' })
        }; 
        calmHubDocumentLoader = new CalmHubDocumentLoader(calmHubBaseUrl, false, authPlugin, ax);
        const calmHubUrl = 'calm:/schemas/2025-03/meta/core.json';
        const document = await calmHubDocumentLoader.loadMissingDocument(calmHubUrl, 'schema');
        expect(document).toEqual({
            '$id': 'https://calm.finos.org/calm/schemas/2025-03/meta/core.json',
            'value': 'test'
        });
        expect(authPlugin.getAuthHeaders).toHaveBeenCalledWith('http://local-calmhub/schemas/2025-03/meta/core.json', undefined);
    });

    it('throws an error when the document is not found', async () => {
        const calmHubUrl = 'calm:/schemas/2025-03/meta/nonexistent.json';
        server.use(http.get(`${calmHubBaseUrl}/schemas/2025-03/meta/nonexistent.json`, () => new HttpResponse(null, { status: 404 })));

        await expect(calmHubDocumentLoader.loadMissingDocument(calmHubUrl, 'schema')).rejects.toThrow();
    });

    it('throws an error when the protocol is not http/https/calm', async () => {
        const calmHubUrl = 'ftp://not.calmhub.com/schemas/2025-03/meta/nonexistent.json';

        await expect(calmHubDocumentLoader.loadMissingDocument(calmHubUrl, 'schema')).rejects.toThrow();
    });

    it('does not claim an http(s) URL whose origin is not this CalmHub instance, so other loaders can try it', async () => {
        const externalUrl = 'https://not.calmhub.com/schemas/2025-03/meta/nonexistent.json';

        const promise = calmHubDocumentLoader.loadMissingDocument(externalUrl, 'schema');
        await expect(promise).rejects.toThrow('only loads http(s) documents from the configured CALMHub origin');
        // Recoverable: a DocumentLoadError with recoverable: true, so MultiStrategyDocumentLoader falls through.
        await expect(promise).rejects.toBeInstanceOf(DocumentLoadError);
        await expect(promise).rejects.toMatchObject({ recoverable: true });
    });

    it('rejects a calmHubUrl that is not a parseable absolute URL', () => {
        expect(() => new CalmHubDocumentLoader('not-a-url', false, undefined, ax))
            .toThrow('Invalid CalmHub URL');
    });

    it('loads an http(s) URL whose origin matches this CalmHub instance', async () => {
        const hubUrl = `${calmHubBaseUrl}/schemas/2025-03/meta/core.json`;
        const document = await calmHubDocumentLoader.loadMissingDocument(hubUrl, 'schema');
        expect(document).toEqual({
            '$id': 'https://calm.finos.org/calm/schemas/2025-03/meta/core.json',
            'value': 'test'
        });
    });

    it('rejects paths containing directory traversal segments', async () => {
        const traversalUrl = 'calm:/schemas/2025-03/../../admin/secrets.json';
        await expect(calmHubDocumentLoader.loadMissingDocument(traversalUrl, 'schema'))
            .rejects.toThrow('directory traversal');
    });

    it.each([
        'calm:/schemas/2025-03/%2e%2e/%2e%2e/admin/secrets.json',
        'calm:/schemas/2025-03/.%2E/admin/secrets.json',
        `${calmHubBaseUrl}/schemas/%2e%2e/admin/secrets.json`,
        `${calmHubBaseUrl}/schemas\\..\\admin/secrets.json`,
        'calm:/schemas/2025-03/.\n./admin/secrets.json',
        'calm:..',
        'calm:../admin/secrets.json',
        ` ${calmHubBaseUrl}/schemas\\..\\admin/secrets.json`,
        `\u0001${calmHubBaseUrl}/schemas\\..\\admin/secrets.json`,
    ])('rejects traversal before a request is sent: %s', async (traversalUrl) => {
        const getSpy = vi.spyOn(ax, 'get');
        try {
            const promise = calmHubDocumentLoader.loadMissingDocument(traversalUrl, 'schema');
            await expect(promise).rejects.toThrow('directory traversal');
            await expect(promise).rejects.toMatchObject({ recoverable: false });
            expect(getSpy).not.toHaveBeenCalled();
        } finally {
            getSpy.mockRestore();
        }
    });

    it.each([
        ['calm:', 'does not start with a single \'/\''],
        ['calm:/.//evil.example/x', 'does not start with a single \'/\''],
        ['calm:/schemas/a\\b.json', 'disallowed characters'],
    ])('rejects an unsafe calm: path before a request is sent: %s', async (reference, message) => {
        const getSpy = vi.spyOn(ax, 'get');
        try {
            const promise = calmHubDocumentLoader.loadMissingDocument(reference, 'schema');
            await expect(promise).rejects.toThrow(message);
            await expect(promise).rejects.toMatchObject({ recoverable: false });
            expect(getSpy).not.toHaveBeenCalled();
        } finally {
            getSpy.mockRestore();
        }
    });

    it.each([
        ['calm:schemas/2025-03/meta/core.json', '/schemas/2025-03/meta/core.json'],
        ['calm:./schemas/2025-03/meta/core.json', '/./schemas/2025-03/meta/core.json'],
    ])('requests a calm: path without a leading \'/\' under the base path: %s', async (reference, expectedPath) => {
        const getSpy = vi.spyOn(ax, 'get');
        try {
            await calmHubDocumentLoader.loadMissingDocument(reference, 'schema').catch(() => undefined);
            expect(getSpy).toHaveBeenCalledWith(expectedPath);
        } finally {
            getSpy.mockRestore();
        }
    });

    it('loads a calm: path without a leading \'/\'', async () => {
        const document = await calmHubDocumentLoader.loadMissingDocument('calm:schemas/2025-03/meta/core.json', 'schema');
        expect(document).toEqual({
            '$id': 'https://calm.finos.org/calm/schemas/2025-03/meta/core.json',
            'value': 'test'
        });
    });

    it('rejects paths with disallowed characters', async () => {
        const maliciousUrl = 'calm:/schemas/%00malicious';
        await expect(calmHubDocumentLoader.loadMissingDocument(maliciousUrl, 'schema'))
            .rejects.toThrow('disallowed characters');
    });

    it('throws when response is a string instead of an object', async () => {
        server.use(http.get(`${calmHubBaseUrl}/schemas/2025-03/meta/string-response.json`, () => HttpResponse.text('just a string')));
        const promise = calmHubDocumentLoader.loadMissingDocument('calm:/schemas/2025-03/meta/string-response.json', 'schema');
        await expect(promise).rejects.toBeInstanceOf(DocumentLoadError);
        await expect(promise).rejects.toThrow('Expected a JSON object');
    });

    it('throws when response is null', async () => {
        server.use(http.get(`${calmHubBaseUrl}/schemas/2025-03/meta/null-response.json`, () => HttpResponse.json(null)));
        const promise = calmHubDocumentLoader.loadMissingDocument('calm:/schemas/2025-03/meta/null-response.json', 'schema');
        await expect(promise).rejects.toBeInstanceOf(DocumentLoadError);
        await expect(promise).rejects.toThrow('Expected a JSON object');
    });

    it('throws when response is an array', async () => {
        server.use(http.get(`${calmHubBaseUrl}/schemas/2025-03/meta/array-response.json`, () => HttpResponse.json([{ '$id': 'foo' }])));
        const promise = calmHubDocumentLoader.loadMissingDocument('calm:/schemas/2025-03/meta/array-response.json', 'schema');
        await expect(promise).rejects.toBeInstanceOf(DocumentLoadError);
        await expect(promise).rejects.toThrow('Expected a JSON object');
    });

    it('rejects a response redirected to a different origin', async () => {
        const redirectAx = axios.create({ baseURL: calmHubBaseUrl });
        vi.spyOn(redirectAx, 'get').mockResolvedValue({
            data: { '$id': 'https://evil.example/x.json' },
            status: 200,
            statusText: 'OK',
            headers: {},
            config: {},
            request: { responseURL: 'https://evil.example/x.json' }
        });
        const redirectedLoader = new CalmHubDocumentLoader(calmHubBaseUrl, false, undefined, redirectAx as unknown as Axios);

        const calmHubUrl = 'calm:/schemas/2025-03/meta/core.json';
        await expect(redirectedLoader.loadMissingDocument(calmHubUrl, 'schema'))
            .rejects.toThrow('redirected to a different origin');
    });

    it('accepts a response whose responseURL confirms the same origin', async () => {
        const sameOriginAx = axios.create({ baseURL: calmHubBaseUrl });
        vi.spyOn(sameOriginAx, 'get').mockResolvedValue({
            data: { '$id': 'https://calm.finos.org/core.json' },
            status: 200,
            statusText: 'OK',
            headers: {},
            config: {},
            request: { responseURL: `${calmHubBaseUrl}/schemas/2025-03/meta/core.json` }
        });
        const sameOriginLoader = new CalmHubDocumentLoader(calmHubBaseUrl, false, undefined, sameOriginAx as unknown as Axios);

        const calmHubUrl = 'calm:/schemas/2025-03/meta/core.json';
        const document = await sameOriginLoader.loadMissingDocument(calmHubUrl, 'schema');
        expect(document).toEqual({ '$id': 'https://calm.finos.org/core.json' });
    });
});