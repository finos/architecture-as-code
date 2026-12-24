import { AuthPlugin } from '../auth/auth-plugin';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import axios, { AxiosError, AxiosInstance } from 'axios';
import { delay, http, HttpResponse } from 'msw';
import { CalmHubClient, HubClientError } from './calm-hub-client';
import { DocumentMetadata } from './document-id-utils';
import { useMswServer } from '../test/mocks/msw-server';

const baseUrl = 'http://localhost:8080';
const url = (path: string) => `${baseUrl}${path}`;

describe('CalmHubClient', () => {
    const { server, requests } = useMswServer();
    let ax: AxiosInstance;
    let client: CalmHubClient;

    const requestsWith = (method: string) => requests.filter(r => r.method === method);

    beforeEach(() => {
        ax = axios.create({ baseURL: baseUrl });
        client = new CalmHubClient({ calmHubUrl: baseUrl }, ax);
    });

    describe('narrative documents', () => {
        const request = { name: 'Payments SAD', description: 'Decisions', documentMarkdown: '---\ntitle: Payments SAD\n---\n# Payments' };

        it('does not expose the obsolete document ID lookup', () => {
            expect(client).not.toHaveProperty('getNarrativeDocumentIds');
        });

        describe.each([
            {
                name: 'create document', method: 'post',
                invoke: (client: CalmHubClient) => client.createNarrativeDocument('finos', 'sad', request),
                requestLog: 'Creating narrative document for namespace=finos with type=sad',
                responseLog: 'create narrative document', body: null,
                result: '/created', malformedResult: undefined,
            },
            {
                name: 'create version', method: 'post',
                invoke: (client: CalmHubClient) => client.createNarrativeDocumentVersion('finos', 'sad', 42, '1.0.0', request),
                requestLog: 'Creating narrative document version 1.0.0 for namespace=finos, document type=sad and id=42',
                responseLog: 'create narrative document version', body: null,
                result: '/created', malformedResult: 'error',
            },
            {
                name: 'list versions', method: 'get',
                invoke: (client: CalmHubClient) => client.getNarrativeDocumentVersions('finos', 'sad', 42),
                requestLog: 'Getting narrative document versions for namespace=finos, document type=sad and id=42',
                responseLog: 'narrative document versions', body: { values: ['1.0.0'] },
                result: ['1.0.0'], malformedResult: 'error',
            },
            {
                name: 'read version', method: 'get',
                invoke: (client: CalmHubClient) => client.getNarrativeDocumentVersion('finos', 'sad', 42, '1.0.0'),
                requestLog: 'Getting narrative document version 1.0.0 for namespace=finos, document type=sad and id=42',
                responseLog: 'narrative document version', body: { documentMarkdown: '# Payments' },
                result: { documentMarkdown: '# Payments' }, malformedResult: 'error',
            },
        ])('$name logging', ({ method, invoke, requestLog, responseLog, body, result, malformedResult }) => {
            it('logs the request before transport and the response before returning', async () => {
                const debug = vi.spyOn(client['logger'], 'debug');
                const headers = { location: '/created' };
                server.use(http.all('*', () => {
                    expect(debug.mock.calls).toEqual([[requestLog]]);
                    return body === null ? new HttpResponse(null, { headers }) : HttpResponse.json(body, { headers });
                }));

                await expect(invoke(client)).resolves.toEqual(result);
                expect(debug.mock.calls).toEqual([
                    [requestLog],
                    [`Received ${responseLog} response: ${JSON.stringify(method === 'post' ? headers : body)}`],
                ]);
            });

            it('logs a received response before validating it', async () => {
                const debug = vi.spyOn(client['logger'], 'debug');
                server.use(http.all('*', () => (method === 'post' ? new HttpResponse(null) : HttpResponse.json({}))));

                if (malformedResult === 'error') {
                    await expect(invoke(client)).rejects.toBeInstanceOf(HubClientError);
                } else {
                    await expect(invoke(client)).resolves.toBeUndefined();
                }
                expect(debug.mock.calls).toEqual([
                    [requestLog], [`Received ${responseLog} response: {}`],
                ]);
            });

            it('logs only the request when transport rejects', async () => {
                const debug = vi.spyOn(client['logger'], 'debug');
                server.use(http.all('*', () => HttpResponse.json({ error: 'unavailable' }, { status: 500 })));

                await expect(invoke(client)).rejects.toMatchObject({ status: 500 });
                expect(debug.mock.calls).toEqual([[requestLog]]);
            });
        });

        it('creates a narrative document using the first-class endpoint', async () => {
            server.use(http.post(url('/api/calm/namespaces/finos/documents/sad'), () => new HttpResponse(null, { status: 201, headers: {
                location: '/api/calm/namespaces/finos/documents/sad/42/versions/1.0.0',
            } })));
            await expect(client.createNarrativeDocument('finos', 'sad', request)).resolves.toContain('/42/versions/1.0.0');
            expect(await requestsWith('POST')[0].text()).toBe(JSON.stringify(request));
        });

        it('returns undefined after a confirmed create response without Location', async () => {
            server.use(http.post(url('/api/calm/namespaces/finos/documents/sad'), () => new HttpResponse(null, { status: 201, headers: {} })));
            await expect(client.createNarrativeDocument('finos', 'sad', request)).resolves.toBeUndefined();
        });

        it('still rejects a genuine narrative create failure', async () => {
            const endpoint = '/api/calm/namespaces/finos/documents/sad';
            server.use(http.post(url(endpoint), () => HttpResponse.json({ error: 'unavailable' }, { status: 500 })));

            await expect(client.createNarrativeDocument('finos', 'sad', request)).rejects.toMatchObject({
                status: 500,
                request: `POST ${endpoint}`,
            });
        });

        it('creates a typed later version at the version endpoint', async () => {
            const endpoint = '/api/calm/namespaces/finos/documents/knowledge/42/versions/1.1.0';
            server.use(http.post(url(endpoint), () => new HttpResponse(null, { status: 201, headers: { location: endpoint } })));

            await expect(client.createNarrativeDocumentVersion('finos', 'knowledge', 42, '1.1.0', request)).resolves.toBe(endpoint);
            expect(await requestsWith('POST')[0].text()).toBe(JSON.stringify(request));
        });

        it('reads typed Markdown and rejects malformed success bodies', async () => {
            const endpoint = '/api/calm/namespaces/finos/documents/sad/42/versions/1.0.0';
            server.use(http.get(url(endpoint), () => HttpResponse.json({ documentMarkdown: '# Payments' }), { once: true }));
            await expect(client.getNarrativeDocumentVersion('finos', 'sad', 42, '1.0.0')).resolves.toEqual({ documentMarkdown: '# Payments' });
            server.use(http.get(url(endpoint), () => HttpResponse.json({}), { once: true }));
            await expect(client.getNarrativeDocumentVersion('finos', 'sad', 42, '1.0.0')).rejects.toBeInstanceOf(HubClientError);
        });

        it('requires a string version array', async () => {
            const endpoint = '/api/calm/namespaces/finos/documents/sad/42/versions';
            server.use(http.get(url(endpoint), () => HttpResponse.json({ values: ['1.0.0'] }), { once: true }));
            await expect(client.getNarrativeDocumentVersions('finos', 'sad', 42)).resolves.toEqual(['1.0.0']);
            server.use(http.get(url(endpoint), () => HttpResponse.json({ values: [42] }), { once: true }));
            await expect(client.getNarrativeDocumentVersions('finos', 'sad', 42)).rejects.toBeInstanceOf(HubClientError);
        });

        it.each([404, 500])('wraps a %i response from a narrative endpoint', async (status) => {
            const endpoint = '/api/calm/namespaces/finos/documents/sad/42/versions';
            server.use(http.get(url(endpoint), () => HttpResponse.json({ error: 'unavailable' }, { status }), { once: true }));

            await expect(client.getNarrativeDocumentVersions('finos', 'sad', 42)).rejects.toMatchObject({
                status,
                request: `GET ${endpoint}`,
            });
        });
    });

    describe('conventions', () => {
        const base = '/api/calm/namespaces/org.team/conventions/c4-mapping';
        const request = { name: 'acme', description: 'Acme mapping', conventionJson: '{"unique-id":"acme"}' };

        it('lists the conventions of a type in a namespace', async () => {
            const summary = { id: 3, name: 'acme', description: 'Acme mapping', versionCount: 2 };
            server.use(http.get(url(base), () => HttpResponse.json({ values: [summary] })));
            await expect(client.listConventions('org.team', 'c4-mapping')).resolves.toEqual([summary]);
        });

        it('creates a convention and a later version, and returns each Location', async () => {
            server.use(http.post(url(base), () => new HttpResponse(null, { status: 201, headers: { location: `${base}/3/versions/1.0.0` } })));
            server.use(http.post(url(`${base}/3/versions/1.1.0`), () => new HttpResponse(null, { status: 201, headers: { location: `${base}/3/versions/1.1.0` } })));

            await expect(client.createConvention('org.team', 'c4-mapping', request)).resolves.toBe(`${base}/3/versions/1.0.0`);
            await expect(client.createConventionVersion('org.team', 'c4-mapping', 3, '1.1.0', request)).resolves.toBe(`${base}/3/versions/1.1.0`);
            expect(await Promise.all(requestsWith('POST').map(r => r.json()))).toEqual([request, request]);
        });

        it('rejects a create response without Location', async () => {
            server.use(http.post(url(base), () => new HttpResponse(null, { status: 201, headers: {} })));
            await expect(client.createConvention('org.team', 'c4-mapping', request)).rejects.toBeInstanceOf(HubClientError);
        });

        it('adds the field errors to the message of a rejected convention', async () => {
            server.use(http.post(url(`${base}/3/versions/1.1.0`), () => HttpResponse.json({
                error: 'Convention does not match the schema of its type',
                errors: [{ location: '/nesting', error: 'Instance does not match any of the enum values' }, { location: '', error: 'Property unique-id is required' }],
            }, { status: 400 })));
            await expect(client.createConventionVersion('org.team', 'c4-mapping', 3, '1.1.0', request)).rejects.toMatchObject({
                status: 400,
                error: 'Convention does not match the schema of its type: /nesting: Instance does not match any of the enum values; /: Property unique-id is required',
                request: `POST ${base}/3/versions/1.1.0`,
            });
        });

        it('says how many more field errors Hub left out', async () => {
            server.use(http.post(url(base), () => HttpResponse.json({
                error: 'Convention does not match the schema of its type',
                errors: [{ location: '/nesting', error: 'Instance does not match any of the enum values' }],
                moreErrors: 4,
            }, { status: 400 })));
            await expect(client.createConvention('org.team', 'c4-mapping', request)).rejects.toMatchObject({
                error: 'Convention does not match the schema of its type: /nesting: Instance does not match any of the enum values; and 4 more',
            });
        });

        it('keeps the Hub error of a create that fails for another reason', async () => {
            server.use(http.post(url(base), () => HttpResponse.json({ error: 'Invalid namespace provided: org.team' }, { status: 404 })));
            await expect(client.createConvention('org.team', 'c4-mapping', request)).rejects.toMatchObject({
                status: 404,
                error: 'Invalid namespace provided: org.team',
            });
        });

        it('reads the versions and one version of a convention', async () => {
            server.use(http.get(url(`${base}/3/versions`), () => HttpResponse.json({ values: ['1.0.0', '1.1.0'] })));
            server.use(http.get(url(`${base}/3/versions/1.1.0`), () => HttpResponse.json({ 'unique-id': 'acme' })));

            await expect(client.getConventionVersions('org.team', 'c4-mapping', 3)).resolves.toEqual(['1.0.0', '1.1.0']);
            await expect(client.getConventionVersion('org.team', 'c4-mapping', 3, '1.1.0')).resolves.toEqual({ 'unique-id': 'acme' });
        });

        it('rejects a convention version body that is not an object', async () => {
            server.use(http.get(url(`${base}/3/versions/1.0.0`), () => HttpResponse.text('<html>login</html>')));
            await expect(client.getConventionVersion('org.team', 'c4-mapping', 3, '1.0.0')).rejects.toBeInstanceOf(HubClientError);
        });

        it('returns the inherited namespace default', async () => {
            const resolved = { conventionType: 'c4-mapping', namespace: 'org', conventionId: 1, version: '1.0.0', inherited: true, convention: { 'unique-id': 'org' } };
            server.use(http.get(url(`${base}/default`), () => HttpResponse.json(resolved)));
            await expect(client.getNamespaceDefaultConvention('org.team', 'c4-mapping')).resolves.toEqual(resolved);
        });

        it('returns undefined when no namespace default applies, but throws on other failures', async () => {
            server.use(http.get(url(`${base}/default`), () => new HttpResponse(null, { status: 204 }), { once: true }));
            await expect(client.getNamespaceDefaultConvention('org.team', 'c4-mapping')).resolves.toBeUndefined();

            server.use(http.get(url(`${base}/default`), () => HttpResponse.text('Invalid namespace provided: org.team', { status: 404 }), { once: true }));
            await expect(client.getNamespaceDefaultConvention('org.team', 'c4-mapping')).rejects.toMatchObject({ status: 404 });

            server.use(http.get(url(`${base}/default`), () => HttpResponse.json({ error: 'unavailable' }, { status: 500 }), { once: true }));
            await expect(client.getNamespaceDefaultConvention('org.team', 'c4-mapping')).rejects.toMatchObject({ status: 500 });

        });

        it.each([
            [{ version: '1.0.0', convention: {} }],
            [{ conventionId: 1, convention: {} }],
            [{ conventionId: 1, version: '1.0.0' }],
        ])('throws on a default body without conventionId, version or convention: %o', async (body) => {
            server.use(http.get(url(`${base}/default`), () => HttpResponse.json(body), { once: true }));
            await expect(client.getNamespaceDefaultConvention('org.team', 'c4-mapping')).rejects.toBeInstanceOf(HubClientError);
        });

        it('sets the namespace default with the convention id and version', async () => {
            server.use(http.put(url(`${base}/default`), () => HttpResponse.json({})));
            await client.setNamespaceDefaultConvention('org.team', 'c4-mapping', 3, '1.1.0');
            expect(await requestsWith('PUT')[0].json()).toEqual({ conventionId: 3, version: '1.1.0' });
        });

        it('throws when setting the default is forbidden', async () => {
            server.use(http.put(url(`${base}/default`), () => HttpResponse.json({ error: 'Forbidden' }, { status: 403 })));
            await expect(client.setNamespaceDefaultConvention('org.team', 'c4-mapping', 3, '1.1.0')).rejects.toMatchObject({
                status: 403,
                request: `PUT ${base}/default`,
            });
        });
    });

    // ── personal namespace ───────────────────────────────────────────────────

    describe('getPersonalNamespace', () => {
        it('returns the personal namespace', async () => {
            server.use(http.get(url('/api/calm/me/namespace'), () => HttpResponse.json({ name: 'users.alice', exists: true, owned: false })));

            await expect(client.getPersonalNamespace()).resolves.toEqual({ name: 'users.alice', exists: true, owned: false });
        });

        it('throws HubClientError(404) when the feature is off', async () => {
            server.use(http.get(url('/api/calm/me/namespace'), () => HttpResponse.json({ error: 'Personal namespaces are not enabled' }, { status: 404 })));

            await expect(client.getPersonalNamespace()).rejects.toMatchObject({
                status: 404,
                error: 'Personal namespaces are not enabled',
                request: 'GET /api/calm/me/namespace'
            });
        });
    });

    describe('createPersonalNamespace', () => {
        it('reports a create on 201', async () => {
            server.use(http.put(url('/api/calm/me/namespace'), () => HttpResponse.json({ name: 'users.alice', exists: true, owned: true }, { status: 201, headers: {
                location: 'http://localhost:8080/api/calm/namespaces/users.alice'
            } })));

            await expect(client.createPersonalNamespace()).resolves.toEqual({
                name: 'users.alice',
                created: true,
                location: 'http://localhost:8080/api/calm/namespaces/users.alice'
            });
        });

        it('reports an existing namespace on 200, with a constructed location', async () => {
            server.use(http.put(url('/api/calm/me/namespace'), () => HttpResponse.json({ name: 'users.alice', exists: true, owned: true })));

            await expect(client.createPersonalNamespace()).resolves.toEqual({
                name: 'users.alice',
                created: false,
                location: '/api/calm/namespaces/users.alice'
            });
        });

        it('throws HubClientError(409) when another user holds the name', async () => {
            server.use(http.put(url('/api/calm/me/namespace'), () => HttpResponse.json({ error: 'Your personal namespace is held by another user' }, { status: 409 })));

            await expect(client.createPersonalNamespace()).rejects.toMatchObject({
                status: 409,
                request: 'PUT /api/calm/me/namespace'
            });
        });
    });

    // ── createNamespace ──────────────────────────────────────────────────────

    describe('createNamespace', () => {
        it('returns name and location on 201', async () => {
            server.use(http.post(url('/api/calm/namespaces'), () => new HttpResponse(null, { status: 201, headers: {
                location: '/api/calm/namespaces/my-org'
            } })));

            const result = await client.createNamespace('my-org', 'My organisation');
            expect(result.name).toBe('my-org');
            expect(result.location).toBe('/api/calm/namespaces/my-org');
        });

        it('falls back to constructed location when header is absent', async () => {
            server.use(http.post(url('/api/calm/namespaces'), () => new HttpResponse(null, { status: 201, headers: {} })));

            const result = await client.createNamespace('my-org', 'My organisation');
            expect(result.location).toBe('/api/calm/namespaces/my-org');
        });

        it('throws HubClientError(409) on conflict', async () => {
            server.use(http.post(url('/api/calm/namespaces'), () => HttpResponse.json({ error: 'Namespace already exists' }, { status: 409 })));

            await expect(client.createNamespace('my-org', 'My organisation')).rejects.toMatchObject({
                status: 409,
                error: 'Namespace already exists',
                request: 'POST /api/calm/namespaces'
            });
        });

        it('throws HubClientError on network failure', async () => {
            server.use(http.post(url('/api/calm/namespaces'), () => HttpResponse.error()));

            await expect(client.createNamespace('my-org', 'My organisation')).rejects.toBeInstanceOf(HubClientError);
        });
    });

    // ── listNamespaces ───────────────────────────────────────────────────────

    describe('listNamespaces', () => {
        it('returns array of namespace summaries', async () => {
            server.use(http.get(url('/api/calm/namespaces'), () => HttpResponse.json({
                values: [
                    { name: 'finos', description: 'FINOS' },
                    { name: 'my-org', description: '' }
                ]
            })));

            const result = await client.listNamespaces();
            expect(result).toHaveLength(2);
            expect(result[0].name).toBe('finos');
        });

        it('returns empty array when values is absent', async () => {
            server.use(http.get(url('/api/calm/namespaces'), () => HttpResponse.json({})));
            const result = await client.listNamespaces();
            expect(result).toEqual([]);
        });

        it('throws HubClientError on 500', async () => {
            server.use(http.get(url('/api/calm/namespaces'), () => HttpResponse.text('System Malfunction', { status: 500 })));

            await expect(client.listNamespaces()).rejects.toMatchObject({
                status: 500,
                request: 'GET /api/calm/namespaces'
            });
        });

        it('throws HubClientError instead of returning [] when the 200 body is not an object (e.g. an auth gateway login page)', async () => {
            server.use(http.get(url('/api/calm/namespaces'), () => HttpResponse.text('<html>please log in</html>')));

            await expect(client.listNamespaces()).rejects.toBeInstanceOf(HubClientError);
            await expect(client.listNamespaces()).rejects.toMatchObject({
                request: 'GET /api/calm/namespaces'
            });
        });

        it('throws HubClientError instead of returning [] when the 200 body is a literal null', async () => {
            server.use(http.get(url('/api/calm/namespaces'), () => new HttpResponse(null)));

            await expect(client.listNamespaces()).rejects.toBeInstanceOf(HubClientError);
        });
    });

    // ── extensions ───────────────────────────────────────────────────────────

    describe('listExtensions', () => {
        it('returns the extensions from the values array', async () => {
            server.use(http.get(url('/api/calm/extensions'), () => HttpResponse.json({ values: [{ id: 'example', hubApi: 0 }] })));

            await expect(client.listExtensions()).resolves.toEqual([{ id: 'example', hubApi: 0 }]);
        });

        it('throws HubClientError on 401', async () => {
            server.use(http.get(url('/api/calm/extensions'), () => HttpResponse.json({ error: 'Not signed in' }, { status: 401 })));

            await expect(client.listExtensions()).rejects.toMatchObject({
                status: 401, error: 'Not signed in', request: 'GET /api/calm/extensions'
            });
        });

        it('throws HubClientError when the body is not an object', async () => {
            server.use(http.get(url('/api/calm/extensions'), () => HttpResponse.text('<html>please log in</html>')));

            await expect(client.listExtensions()).rejects.toBeInstanceOf(HubClientError);
        });
    });

    describe('callExtension', () => {
        const getRoute = { id: 'list', method: 'GET', path: '/namespaces/{namespace}/services', scope: 'read' };
        const postRoute = { id: 'add', method: 'POST', path: '/namespaces/{namespace}/services', scope: 'write' };
        const example = { id: 'example', routes: [getRoute, postRoute] };
        const json = { 'content-type': 'application/json' };

        it('sends a GET with the path filled and the rest in the query', async () => {
            server.use(http.get(url('/api/calm/extensions/example/api/namespaces/finos/services'), ({ request }) => {
                expect(new URL(request.url).search).toBe('?limit=5&tag=a&tag=b');
                expect(request.body).toBeNull();
                return HttpResponse.text('{"services":["a"]}', { headers: json });
            }));

            await expect(client.callExtension(example, getRoute, { namespace: 'finos', limit: 5, tag: ['a', 'b'] }))
                .resolves.toEqual({ status: 200, contentType: 'application/json', data: { services: ['a'] } });
        });

        it('sends no query string when only path parameters are given', async () => {
            server.use(http.get(url('/api/calm/extensions/example/api/namespaces/finos/services'), ({ request }) => {
                expect(new URL(request.url).search).toBe('');
                return new HttpResponse(null, { status: 204 });
            }));

            await expect(client.callExtension(example, getRoute, { namespace: 'finos' }))
                .resolves.toEqual({ status: 204, contentType: undefined, data: '' });
        });

        it('sends the rest of the input as the JSON body for POST', async () => {
            server.use(http.post(url('/api/calm/extensions/example/api/namespaces/finos/services'), async ({ request }) => {
                expect(await request.json()).toEqual({ name: 'payments' });
                return HttpResponse.text('{"name":"payments"}', { status: 201, headers: { 'content-type': 'application/problem+json' } });
            }));

            const result = await client.callExtension(example, postRoute, { namespace: 'finos', name: 'payments' });

            expect(result.data).toEqual({ name: 'payments' });
        });

        it('sends a JSON Content-Type for a POST with only path input', async () => {
            server.use(http.post(url('/api/calm/extensions/example/api/namespaces/finos/services'), async ({ request }) => {
                expect(request.headers.get('Content-Type')).toBe('application/json');
                expect(await request.json()).toEqual({});
                return new HttpResponse(null, { status: 204 });
            }));

            await expect(client.callExtension(example, postRoute, { namespace: 'finos' }))
                .resolves.toMatchObject({ status: 204 });
        });

        it('returns a text reply as text, even when it looks like JSON', async () => {
            server.use(http.get('*', () => HttpResponse.text('42', { headers: { 'content-type': 'text/plain' } })));

            const result = await client.callExtension(example, getRoute, { namespace: 'finos' });

            expect(result.data).toBe('42');
        });

        it('returns malformed JSON as text', async () => {
            server.use(http.get('*', () => HttpResponse.text('{oops', { headers: json })));

            const result = await client.callExtension(example, getRoute, { namespace: 'finos' });

            expect(result.data).toBe('{oops');
        });

        it('keeps the JSON error body that Hub sent', async () => {
            const body = { error: 'Input is not valid', details: [{ path: '/name', message: 'required' }] };
            server.use(http.post('*', () => HttpResponse.text(JSON.stringify(body), { status: 400, headers: json })));

            await expect(client.callExtension(example, postRoute, { namespace: 'finos' })).rejects.toMatchObject({
                status: 400,
                error: 'Input is not valid',
                request: 'POST /api/calm/extensions/example/api/namespaces/finos/services',
                body,
            });
        });

        it('uses a text error body as the message', async () => {
            server.use(http.get('*', () => HttpResponse.text('Bad gateway', { status: 502, headers: { 'content-type': 'text/plain' } })));

            await expect(client.callExtension(example, getRoute, { namespace: 'finos' }))
                .rejects.toMatchObject({ status: 502, error: 'Bad gateway', body: 'Bad gateway' });
        });

        it('uses the transport message when the error body has no error field', async () => {
            server.use(http.get('*', () => HttpResponse.text('{"missing":true}', { status: 404, headers: json })));

            await expect(client.callExtension(example, getRoute, { namespace: 'finos' }))
                .rejects.toMatchObject({ status: 404, error: 'Request failed with status code 404', body: { missing: true } });
        });

        it('shows the title and detail of a problem+json error body', async () => {
            const body = { type: 'about:blank', title: 'Conflict', detail: 'The service exists', status: 409 };
            server.use(http.post('*', () => HttpResponse.text(JSON.stringify(body), { status: 409, headers: { 'content-type': 'application/problem+json' } })));

            await expect(client.callExtension(example, postRoute, { namespace: 'finos' }))
                .rejects.toMatchObject({ status: 409, error: 'Conflict: The service exists', body });
        });

        it('shows the title of a problem+json error body that has no detail', async () => {
            server.use(http.post('*', () => HttpResponse.text('{"title":"Bad input"}', { status: 400, headers: { 'content-type': 'application/problem+json' } })));

            await expect(client.callExtension(example, postRoute, { namespace: 'finos' }))
                .rejects.toMatchObject({ status: 400, error: 'Bad input' });
        });

        it.each([
            [401, 'Authentication is required, or the credentials are not valid'],
            [403, 'Access is denied'],
            [414, 'The path and query are too long for CALM Hub'],
            [404, 'Request failed with status code 404'],
        ])('gives an empty %d reply a message and no body', async (status, message) => {
            server.use(http.get('*', () => new HttpResponse('', { status })));

            const error = await client.callExtension(example, getRoute, { namespace: 'finos' }).catch((e) => e);

            expect(error).toBeInstanceOf(HubClientError);
            expect(error).toMatchObject({ status, error: message });
            expect(error.body).toBeUndefined();
        });

        it('sets no client timeout by default, because Hub ends the call at the extension timeout', async () => {
            server.use(http.get('*', () => new HttpResponse(null, { status: 204 })));
            const requestSpy = vi.spyOn(ax, 'request');

            await client.callExtension(example, getRoute, { namespace: 'finos' });

            expect(requestSpy.mock.calls[0][0].timeout).toBe(0);
        });

        it('uses the timeout that the caller gives', async () => {
            server.use(http.get('*', () => new HttpResponse(null, { status: 204 })));
            const requestSpy = vi.spyOn(ax, 'request');

            await client.callExtension(example, getRoute, { namespace: 'finos' }, { timeoutMs: 90000 });

            expect(requestSpy.mock.calls[0][0].timeout).toBe(90000);
        });

        it('says that a write can still complete after a client timeout', async () => {
            server.use(http.post('*', () => delay('infinite')));

            await expect(client.callExtension(example, postRoute, { namespace: 'finos' }, { timeoutMs: 5 }))
                .rejects.toMatchObject({ status: 0, error: expect.stringContaining('check whether the write happened before you send it again') });
        });

        it('says that a write can still complete after the connection drops', async () => {
            vi.spyOn(ax, 'request').mockRejectedValue(new AxiosError('socket hang up', 'ECONNRESET'));

            await expect(client.callExtension(example, postRoute, { namespace: 'finos' }))
                .rejects.toMatchObject({ status: 0, error: 'socket hang up. CALM Hub and the extension can still complete the call, '
                    + 'so check whether the write happened before you send it again' });
        });

        it('gives only the transport message when the connection drops on a read', async () => {
            vi.spyOn(ax, 'request').mockRejectedValue(new AxiosError('socket hang up', 'ECONNRESET'));

            await expect(client.callExtension(example, getRoute, { namespace: 'finos' }))
                .rejects.toMatchObject({ status: 0, error: 'socket hang up' });
        });

        it('gives only the timeout for a read', async () => {
            server.use(http.get('*', () => delay('infinite')));

            await expect(client.callExtension(example, getRoute, { namespace: 'finos' }, { timeoutMs: 5 }))
                .rejects.toMatchObject({ status: 0, error: 'timeout of 5ms exceeded' });
        });

        it('throws HubClientError with status 0 on a network error', async () => {
            server.use(http.get('*', () => HttpResponse.error()));

            await expect(client.callExtension(example, getRoute, { namespace: 'finos' }))
                .rejects.toMatchObject({ status: 0, error: expect.any(String) });
        });

        it('throws before any call when the filled path matches another route of the extension', async () => {
            const getService = { id: 'get-service', method: 'GET', path: '/services/{name}', scope: 'read' };
            const getAdmin = { id: 'get-admin', method: 'GET', path: '/services/admin', scope: 'admin' };

            await expect(client.callExtension({ id: 'example', routes: [getService, getAdmin] }, getService, { name: 'admin' }))
                .rejects.toMatchObject({ status: 0, error: 'The input fills the path /services/{name} so that it matches route '
                    + '\'get-admin\', not route \'get-service\' of this command', request: 'GET /api/calm/extensions/example/api/services/{name}' });
            expect(requests).toHaveLength(0);
        });

        it('throws before any call when a path parameter is missing', async () => {
            await expect(client.callExtension(example, getRoute, {})).rejects.toThrow('Input property \'namespace\' is required');
            expect(requests).toHaveLength(0);
        });

        it('throws before any call when a query value has a control character', async () => {
            await expect(client.callExtension(example, getRoute, { namespace: 'finos', q: 'a\nb' }))
                .rejects.toMatchObject({ status: 0, error: expect.stringContaining('Input property \'q\' must not contain a control character') });
            expect(requests).toHaveLength(0);
        });

        it('throws before any call when a path parameter has a slash', async () => {
            await expect(client.callExtension(example, getRoute, { namespace: 'finos/payments' }))
                .rejects.toMatchObject({ status: 0, error: expect.stringContaining('must not be empty or ., or contain .., /') });
            expect(requests).toHaveLength(0);
        });
    });

    // ── auth plugin ──────────────────────────────────────────────────────────

    describe('auth plugin', () => {
        let authClient: CalmHubClient;
        let getAuthHeaders: ReturnType<typeof vi.fn>;

        beforeEach(() => {
            getAuthHeaders = vi.fn().mockResolvedValue({ Authorization: 'Bearer test-token' });
            const ax = axios.create({ baseURL: 'http://localhost:8080' });
            authClient = new CalmHubClient(
                { calmHubUrl: 'http://localhost:8080', authPlugin: { getAuthHeaders } as unknown as AuthPlugin },
                ax
            );
        });

        it('injects auth headers on createNamespace', async () => {
            server.use(http.post(url('/api/calm/namespaces'), () => new HttpResponse(null, { status: 201, headers: { location: '/api/calm/namespaces/my-org' } })));

            await authClient.createNamespace('my-org', 'My org');

            expect(getAuthHeaders).toHaveBeenCalledOnce();
            const [calledUrl] = getAuthHeaders.mock.calls[0];
            expect(calledUrl).toContain('/api/calm/namespaces');
            expect(requestsWith('POST')[0].headers.get('Authorization')).toBe('Bearer test-token');
        });

        it('injects auth headers on listNamespaces', async () => {
            server.use(http.get(url('/api/calm/namespaces'), () => HttpResponse.json({ values: [] })));

            await authClient.listNamespaces();

            expect(getAuthHeaders).toHaveBeenCalledOnce();
            expect(requestsWith('GET')[0].headers.get('Authorization')).toBe('Bearer test-token');
        });

        it('injects auth headers on narrative document requests', async () => {
            server.use(http.post(url('/api/calm/namespaces/finos/documents/sad'), () => new HttpResponse(null, { status: 201, headers: {
                location: '/api/calm/namespaces/finos/documents/sad/42/versions/1.0.0',
            } })));

            await authClient.createNarrativeDocument('finos', 'sad', {
                name: 'Payments SAD', documentMarkdown: '# Payments',
            });

            expect(getAuthHeaders).toHaveBeenCalledOnce();
            expect(requestsWith('POST')[0].headers.get('Authorization')).toBe('Bearer test-token');
        });

        it('injects auth headers when listing narrative document versions', async () => {
            server.use(http.get(url('/api/calm/namespaces/finos/documents/sad/42/versions'), () => HttpResponse.json({ values: [] })));

            await authClient.getNarrativeDocumentVersions('finos', 'sad', 42);

            expect(getAuthHeaders).toHaveBeenCalledOnce();
            expect(requestsWith('GET')[0].headers.get('Authorization')).toBe('Bearer test-token');
        });

        it('does not call getAuthHeaders when no auth plugin is configured', async () => {
            server.use(http.get(url('/api/calm/namespaces'), () => HttpResponse.json({ values: [] })));

            await client.listNamespaces();

            expect(getAuthHeaders).not.toHaveBeenCalled();
        });

        it('passes the request body to getAuthHeaders', async () => {
            const body = { name: 'my-org', description: 'My org' };
            server.use(http.post(url('/api/calm/namespaces'), () => new HttpResponse(null, { status: 201, headers: { location: '/api/calm/namespaces/my-org' } })));

            await authClient.createNamespace('my-org', 'My org');

            const [, requestBody] = getAuthHeaders.mock.calls[0];
            expect(requestBody).toMatchObject(body);
        });

        it('rejects (rather than resolving with []) when the auth plugin fails to produce credentials', async () => {
            getAuthHeaders.mockRejectedValue(new Error('failed to refresh token'));
            // No handler for the endpoint: a swallowed failure would send the request, which fails
            // the test as an unhandled request.
            await expect(authClient.listNamespaces()).rejects.toThrow('failed to refresh token');
        });

        it('surfaces a real 401 from the Hub as an error, not an empty result', async () => {
            server.use(http.get(url('/api/calm/namespaces'), () => HttpResponse.json({ error: 'Unauthorized' }, { status: 401 })));

            await expect(authClient.listNamespaces()).rejects.toMatchObject({
                status: 401,
                error: 'Unauthorized'
            });
        });
    });

    // ── createDomain ─────────────────────────────────────────────────────────

    describe('createDomain', () => {
        it('returns name and location on 201', async () => {
            server.use(http.post(url('/calm/domains'), () => new HttpResponse(null, { status: 201, headers: {} })));

            const result = await client.createDomain('risk');
            expect(result).toEqual({ name: 'risk', location: '/calm/domains/risk' });
        });

        it('throws HubClientError(409) on conflict', async () => {
            server.use(http.post(url('/calm/domains'), () => HttpResponse.json({ error: 'Domain already exists' }, { status: 409 })));

            await expect(client.createDomain('risk')).rejects.toMatchObject({
                status: 409,
                error: 'Domain already exists',
                request: 'POST /calm/domains'
            });
        });
    });

    // ── listDomains ──────────────────────────────────────────────────────────

    describe('listDomains', () => {
        it('returns array of domain summaries built from the plain-string API response', async () => {
            server.use(http.get(url('/calm/domains'), () => HttpResponse.json({
                values: ['risk', 'compliance']
            })));

            const result = await client.listDomains();
            expect(result).toHaveLength(2);
            expect(result[0].name).toBe('risk');
            expect(result[1].name).toBe('compliance');
        });

        it('returns empty array when values is absent', async () => {
            server.use(http.get(url('/calm/domains'), () => HttpResponse.json({})));
            const result = await client.listDomains();
            expect(result).toEqual([]);
        });

        it('throws HubClientError instead of returning [] when the 200 body is not an object', async () => {
            server.use(http.get(url('/calm/domains'), () => HttpResponse.text('<html>please log in</html>')));
            await expect(client.listDomains()).rejects.toBeInstanceOf(HubClientError);
        });
    });

    // ── listControls ───────────────────────────────────────────────────────────

    describe('listControls', () => {
        it('returns the control summaries for a domain', async () => {
            server.use(http.get(url('/calm/domains/security/controls'), () => HttpResponse.json({
                values: [
                    { id: '19', name: 'rate-limit', description: 'rate limit is needed' },
                    { id: '20', name: 'encryption' }
                ]
            })));

            const result = await client.listControls('security');
            expect(result).toEqual([
                { id: '19', name: 'rate-limit', description: 'rate limit is needed' },
                { id: '20', name: 'encryption' }
            ]);
        });

        it('returns empty array when values is absent', async () => {
            server.use(http.get(url('/calm/domains/security/controls'), () => HttpResponse.json({})));
            const result = await client.listControls('security');
            expect(result).toEqual([]);
        });

        it('throws HubClientError on 500', async () => {
            server.use(http.get(url('/calm/domains/security/controls'), () => HttpResponse.text('System Malfunction', { status: 500 })));
            await expect(client.listControls('security')).rejects.toMatchObject({
                status: 500,
                request: 'GET /calm/domains/security/controls'
            });
        });

        it('throws HubClientError instead of returning [] when the 200 body is not an object', async () => {
            server.use(http.get(url('/calm/domains/security/controls'), () => HttpResponse.text('<html>please log in</html>')));
            await expect(client.listControls('security')).rejects.toBeInstanceOf(HubClientError);
        });
    });

    // ── listControlConfigurations ──────────────────────────────────────────────

    describe('listControlConfigurations', () => {
        it('returns the configuration summaries for a control', async () => {
            server.use(http.get(url('/calm/domains/security/controls/access-control/configurations'), () => HttpResponse.json({
                values: [{ id: '1', name: 'prod' }, { id: '2', name: 'dev' }]
            })));

            const result = await client.listControlConfigurations('security', 'access-control');
            expect(result).toEqual([{ id: '1', name: 'prod' }, { id: '2', name: 'dev' }]);
        });

        it('returns empty array when values is absent', async () => {
            server.use(http.get(url('/calm/domains/security/controls/access-control/configurations'), () => HttpResponse.json({})));
            const result = await client.listControlConfigurations('security', 'access-control');
            expect(result).toEqual([]);
        });

        it('throws HubClientError instead of returning [] when the 200 body is not an object', async () => {
            server.use(http.get(url('/calm/domains/security/controls/access-control/configurations'), () => HttpResponse.text('<html>please log in</html>')));
            await expect(client.listControlConfigurations('security', 'access-control')).rejects.toBeInstanceOf(HubClientError);
        });
    });

    // ── control requirement versions ───────────────────────────────────────────

    describe('getControlRequirementVersions', () => {
        const endpoint = '/calm/domains/security/controls/access-control/requirement/versions';

        it('returns the array of versions', async () => {
            server.use(http.get(url(endpoint), () => HttpResponse.json({ values: ['1.0.0', '2.0.0'] })));
            expect(await client.getControlRequirementVersions('security', 'access-control')).toEqual(['1.0.0', '2.0.0']);
        });

        it('returns empty array when the requirement has no versions yet', async () => {
            server.use(http.get(url(endpoint), () => HttpResponse.json({})));
            expect(await client.getControlRequirementVersions('security', 'access-control')).toEqual([]);
        });

        it('throws HubClientError on 500', async () => {
            server.use(http.get(url(endpoint), () => HttpResponse.text('System Malfunction', { status: 500 })));
            await expect(client.getControlRequirementVersions('security', 'access-control')).rejects.toMatchObject({
                status: 500,
                request: `GET ${endpoint}`
            });
        });

        it('returns [] on a genuine 404 (requirement does not exist)', async () => {
            server.use(http.get(url(endpoint), () => HttpResponse.text('Not found', { status: 404 })));
            expect(await client.getControlRequirementVersions('security', 'access-control')).toEqual([]);
        });

        it('throws HubClientError instead of returning [] when a 200 body is not an object', async () => {
            server.use(http.get(url(endpoint), () => HttpResponse.text('<html>please log in</html>')));
            await expect(client.getControlRequirementVersions('security', 'access-control')).rejects.toBeInstanceOf(HubClientError);
        });
    });

    describe('getControlRequirementVersion', () => {
        const endpoint = '/calm/domains/security/controls/access-control/requirement/versions/1.0.0';

        it('returns the requirement document at the requested version', async () => {
            server.use(http.get(url(endpoint), () => HttpResponse.json({ 'control-id': 'access-control' })));
            expect(await client.getControlRequirementVersion('security', 'access-control', '1.0.0')).toEqual({ 'control-id': 'access-control' });
        });

        it('throws HubClientError(404) when the version does not exist', async () => {
            server.use(http.get(url(endpoint), () => HttpResponse.text('Not found', { status: 404 })));
            await expect(client.getControlRequirementVersion('security', 'access-control', '1.0.0')).rejects.toMatchObject({
                status: 404,
                request: `GET ${endpoint}`
            });
        });
    });

    describe('createControlRequirementVersion', () => {
        const endpoint = '/calm/domains/security/controls/access-control/requirement/versions/1.0.0';
        const json = JSON.stringify({ $id: 'http://localhost:8080' + endpoint, nodes: [] });

        it('posts the raw document and returns the location header', async () => {
            server.use(http.post(url(endpoint), () => new HttpResponse(null, { status: 201, headers: { location: 'http://localhost:8080' + endpoint } })));

            const result = await client.createControlRequirementVersion('security', 'access-control', '1.0.0', json);
            expect(result).toBe('http://localhost:8080' + endpoint);
            expect(await requestsWith('POST')[0].text()).toBe(json);
        });

        it('throws HubClientError(409) when the version already exists', async () => {
            server.use(http.post(url(endpoint), () => HttpResponse.json({ error: 'Version already exists' }, { status: 409 })));
            await expect(client.createControlRequirementVersion('security', 'access-control', '1.0.0', json)).rejects.toMatchObject({
                status: 409,
                error: 'Version already exists',
                request: `POST ${endpoint}`
            });
        });
    });

    // ── control configuration versions ─────────────────────────────────────────

    describe('getControlConfigurationVersions', () => {
        const endpoint = '/calm/domains/security/controls/access-control/configurations/prod/versions';

        it('returns the array of versions', async () => {
            server.use(http.get(url(endpoint), () => HttpResponse.json({ values: ['1.0.0'] })));
            expect(await client.getControlConfigurationVersions('security', 'access-control', 'prod')).toEqual(['1.0.0']);
        });

        it('returns empty array when the configuration has no versions yet', async () => {
            server.use(http.get(url(endpoint), () => HttpResponse.json({})));
            expect(await client.getControlConfigurationVersions('security', 'access-control', 'prod')).toEqual([]);
        });

        it('throws HubClientError on 500', async () => {
            server.use(http.get(url(endpoint), () => HttpResponse.text('System Malfunction', { status: 500 })));
            await expect(client.getControlConfigurationVersions('security', 'access-control', 'prod')).rejects.toMatchObject({
                status: 500,
                request: `GET ${endpoint}`
            });
        });

        it('returns [] on a genuine 404 (configuration does not exist)', async () => {
            server.use(http.get(url(endpoint), () => HttpResponse.text('Not found', { status: 404 })));
            expect(await client.getControlConfigurationVersions('security', 'access-control', 'prod')).toEqual([]);
        });

        it('throws HubClientError instead of returning [] when a 200 body is not an object', async () => {
            server.use(http.get(url(endpoint), () => HttpResponse.text('<html>please log in</html>')));
            await expect(client.getControlConfigurationVersions('security', 'access-control', 'prod')).rejects.toBeInstanceOf(HubClientError);
        });
    });

    describe('getControlConfigurationVersion', () => {
        const endpoint = '/calm/domains/security/controls/access-control/configurations/prod/versions/1.0.0';

        it('returns the configuration document at the requested version', async () => {
            server.use(http.get(url(endpoint), () => HttpResponse.json({ nodes: [] })));
            expect(await client.getControlConfigurationVersion('security', 'access-control', 'prod', '1.0.0')).toEqual({ nodes: [] });
        });

        it('throws HubClientError(404) when the version does not exist', async () => {
            server.use(http.get(url(endpoint), () => HttpResponse.text('Not found', { status: 404 })));
            await expect(client.getControlConfigurationVersion('security', 'access-control', 'prod', '1.0.0')).rejects.toMatchObject({
                status: 404,
                request: `GET ${endpoint}`
            });
        });
    });

    describe('createControlConfigurationVersion', () => {
        const endpoint = '/calm/domains/security/controls/access-control/configurations/prod/versions/1.0.0';
        const json = JSON.stringify({ $id: 'http://localhost:8080' + endpoint, nodes: [] });

        it('posts the raw document and returns the location header', async () => {
            server.use(http.post(url(endpoint), () => new HttpResponse(null, { status: 201, headers: { location: 'http://localhost:8080' + endpoint } })));

            const result = await client.createControlConfigurationVersion('security', 'access-control', 'prod', '1.0.0', json);
            expect(result).toBe('http://localhost:8080' + endpoint);
            expect(await requestsWith('POST')[0].text()).toBe(json);
        });

        it('throws HubClientError(409) when the version already exists', async () => {
            server.use(http.post(url(endpoint), () => HttpResponse.json({ error: 'Version already exists' }, { status: 409 })));
            await expect(client.createControlConfigurationVersion('security', 'access-control', 'prod', '1.0.0', json)).rejects.toMatchObject({
                status: 409,
                error: 'Version already exists',
                request: `POST ${endpoint}`
            });
        });
    });

    // ── getNamespaceMappings ──────────────────────────────────────────────────

    describe('getNamespaceMappings', () => {
        it('returns the customId strings extracted from ResourceMapping objects', async () => {
            server.use(http.get(url('/calm/namespaces/finos/architectures'), () => HttpResponse.json({
                values: [
                    { customId: 'my-arch', namespace: 'finos', numericId: 1, resourceType: 'ARCHITECTURE' },
                    { customId: 'another-arch', namespace: 'finos', numericId: 2, resourceType: 'ARCHITECTURE' },
                ]
            })));

            const result = await client.getNamespaceMappings('finos', 'architectures');
            expect(result).toEqual(['my-arch', 'another-arch']);
        });

        it('returns empty array when values is absent', async () => {
            server.use(http.get(url('/calm/namespaces/finos/patterns'), () => HttpResponse.json({})));
            const result = await client.getNamespaceMappings('finos', 'patterns');
            expect(result).toEqual([]);
        });

        it('targets the type-scoped endpoint with the resource type in the path', async () => {
            server.use(http.get(url('/calm/namespaces/finos/standards'), () => HttpResponse.json({ values: [] })));
            server.use(http.get(url('/calm/namespaces/finos/timelines'), () => HttpResponse.json({
                values: [{ customId: 'api-gateway-timeline', namespace: 'finos', numericId: 3, resourceType: 'TIMELINE' }]
            })));

            await client.getNamespaceMappings('finos', 'standards');
            expect(new URL(requests[0].url).pathname).toBe('/calm/namespaces/finos/standards');

            const timelines = await client.getNamespaceMappings('finos', 'timelines');
            expect(new URL(requests[1].url).pathname).toBe('/calm/namespaces/finos/timelines');
            expect(timelines).toEqual(['api-gateway-timeline']);
        });

        it('throws HubClientError on 500', async () => {
            server.use(http.get(url('/calm/namespaces/finos/architectures'), () => HttpResponse.text('System Malfunction', { status: 500 })));

            await expect(client.getNamespaceMappings('finos', 'architectures')).rejects.toMatchObject({
                status: 500,
                request: 'GET /calm/namespaces/finos/architectures'
            });
        });

        it('throws HubClientError instead of returning [] when the 200 body is not an object', async () => {
            server.use(http.get(url('/calm/namespaces/finos/architectures'), () => HttpResponse.text('<html>please log in</html>')));
            await expect(client.getNamespaceMappings('finos', 'architectures')).rejects.toBeInstanceOf(HubClientError);
        });
    });

    // ── createNewMappedResource ───────────────────────────────────────────────

    describe('createMappedResourceVersion', () => {
        const documentId = 'http://localhost:8080/calm/namespaces/finos/architectures/my-arch/versions/1.0.0';
        const endpoint = '/calm/namespaces/finos/architectures/my-arch/versions/1.0.0';
        const metadata: DocumentMetadata = {
            rawDocumentId: documentId,
            baseUrl: 'http://localhost:8080',
            namespace: 'finos',
            mapping: 'my-arch',
            type: 'architectures',
            version: '1.0.0',
            name: 'My Arch',
            description: 'A desc'
        };
        // A document whose extracted metadata matches `metadata` exactly, so validateDocumentId passes.
        const json = JSON.stringify({ $id: documentId, title: 'My Arch', description: 'A desc', nodes: [] });

        it('posts the document to the versioned endpoint and returns the location header', async () => {
            server.use(http.post(url(endpoint), () => new HttpResponse(null, { status: 201, headers: { location: documentId } })));

            const result = await client.createMappedResourceVersion(metadata, json);
            expect(result).toBe(documentId);
            expect(await requestsWith('POST')[0].text()).toBe(json);
        });

        it('posts a timeline document to the timelines endpoint', async () => {
            const timelineId = 'http://localhost:8080/calm/namespaces/finos/timelines/my-timeline/versions/1.0.0';
            const timelineEndpoint = '/calm/namespaces/finos/timelines/my-timeline/versions/1.0.0';
            const timelineMetadata: DocumentMetadata = {
                rawDocumentId: timelineId,
                baseUrl: 'http://localhost:8080',
                namespace: 'finos',
                mapping: 'my-timeline',
                type: 'timelines',
                version: '1.0.0',
                name: 'My Timeline',
                description: 'Timeline evolution'
            };
            const timelineJson = JSON.stringify({
                $id: timelineId,
                title: 'My Timeline',
                description: 'Timeline evolution',
                moments: []
            });
            server.use(http.post(url(timelineEndpoint), () => new HttpResponse(null, { status: 201, headers: { location: timelineId } })));

            const result = await client.createMappedResourceVersion(timelineMetadata, timelineJson);
            expect(result).toBe(timelineId);
            expect(new URL(requests[0].url).pathname).toBe(timelineEndpoint);
            expect(await requestsWith('POST')[0].text()).toBe(timelineJson);
        });

        it('throws when the document metadata does not match the requested metadata', async () => {
            const mismatched: DocumentMetadata = { ...metadata, version: '2.0.0' };

            await expect(client.createMappedResourceVersion(mismatched, json)).rejects.toBeInstanceOf(HubClientError);
        });

        it('throws HubClientError(409) when the version already exists', async () => {
            server.use(http.post(url(endpoint), () => HttpResponse.json({ error: 'Version already exists' }, { status: 409 })));

            await expect(client.createMappedResourceVersion(metadata, json)).rejects.toMatchObject({
                status: 409,
                error: 'Version already exists',
                request: `POST ${endpoint}`
            });
        });

        it('throws HubClientError on network failure', async () => {
            server.use(http.post(url(endpoint), () => HttpResponse.error()));

            await expect(client.createMappedResourceVersion(metadata, json)).rejects.toBeInstanceOf(HubClientError);
        });
    });

    // ── getMappedResourceVersions ─────────────────────────────────────────────

    describe('getMappedResourceVersions', () => {
        it('returns the array of versions', async () => {
            server.use(http.get(url('/calm/namespaces/finos/architectures/my-arch/versions'), () => HttpResponse.json({
                values: ['1.0.0', '2.0.0']
            })));

            const result = await client.getMappedResourceVersions('finos', 'my-arch', 'architectures');
            expect(result).toEqual(['1.0.0', '2.0.0']);
        });

        it('returns versions for a timeline resource', async () => {
            server.use(http.get(url('/calm/namespaces/finos/timelines/my-timeline/versions'), () => HttpResponse.json({
                values: ['1.0.0', '1.1.0']
            })));

            const result = await client.getMappedResourceVersions('finos', 'my-timeline', 'timelines');
            expect(result).toEqual(['1.0.0', '1.1.0']);
        });

        it('returns empty array when the mapping has no versions yet', async () => {
            server.use(http.get(url('/calm/namespaces/finos/architectures/my-arch/versions'), () => HttpResponse.json({})));
            const result = await client.getMappedResourceVersions('finos', 'my-arch', 'architectures');
            expect(result).toEqual([]);
        });

        it('throws HubClientError on 500', async () => {
            server.use(http.get(url('/calm/namespaces/finos/architectures/my-arch/versions'), () => HttpResponse.text('System Malfunction', { status: 500 })));

            await expect(client.getMappedResourceVersions('finos', 'my-arch', 'architectures')).rejects.toMatchObject({
                status: 500,
                request: 'GET /calm/namespaces/finos/architectures/my-arch/versions'
            });
        });

        it('returns [] on a genuine 404 (mapping does not exist)', async () => {
            server.use(http.get(url('/calm/namespaces/finos/architectures/my-arch/versions'), () => HttpResponse.text('Not found', { status: 404 })));
            expect(await client.getMappedResourceVersions('finos', 'my-arch', 'architectures')).toEqual([]);
        });

        it('throws HubClientError instead of returning [] when a 200 body is not an object', async () => {
            server.use(http.get(url('/calm/namespaces/finos/architectures/my-arch/versions'), () => HttpResponse.text('<html>please log in</html>')));
            await expect(client.getMappedResourceVersions('finos', 'my-arch', 'architectures')).rejects.toBeInstanceOf(HubClientError);
        });
    });

    // ── getMappedResourceLatestVersion ────────────────────────────────────────

    describe('getMappedResourceLatestVersion', () => {
        it('returns the document for the last version that CALM Hub lists', async () => {
            server.use(http.get(url('/calm/namespaces/finos/architectures/my-arch/versions'), () => HttpResponse.json({
                values: ['1.0.0', '1.1.0', '2.0.0']
            })));
            server.use(http.get(url('/calm/namespaces/finos/architectures/my-arch/versions/2.0.0'), () => HttpResponse.json({ nodes: [] })));

            const result = await client.getMappedResourceLatestVersion('finos', 'my-arch', 'architectures');
            expect(result).toEqual({ nodes: [] });
        });

        it('returns the newest commit when CALM Hub lists commit SHAs (GitHub storage mode)', async () => {
            server.use(http.get(url('/calm/namespaces/finos/architectures/my-arch/versions'), () => HttpResponse.json({
                values: ['a1b2c3d', 'e4f5a6b']
            })));
            server.use(http.get(url('/calm/namespaces/finos/architectures/my-arch/versions/e4f5a6b'), () => HttpResponse.json({ nodes: [] })));

            const result = await client.getMappedResourceLatestVersion('finos', 'my-arch', 'architectures');
            expect(result).toEqual({ nodes: [] });
        });

        it('throws HubClientError(404) when the mapping does not exist', async () => {
            server.use(http.get(url('/calm/namespaces/finos/architectures/missing/versions'), () => HttpResponse.text('Not found', { status: 404 })));

            await expect(client.getMappedResourceLatestVersion('finos', 'missing', 'architectures')).rejects.toMatchObject({
                status: 404,
                request: 'GET /calm/namespaces/finos/architectures/missing/versions'
            });
        });
    });

    // ── getMappedResourceByVersion ────────────────────────────────────────────

    describe('getMappedResourceByVersion', () => {
        it('returns the document for the requested version', async () => {
            server.use(http.get(url('/calm/namespaces/finos/architectures/my-arch/versions/1.0.0'), () => HttpResponse.json({ nodes: [] })));

            const result = await client.getMappedResourceByVersion('finos', 'my-arch', '1.0.0', 'architectures');
            expect(result).toEqual({ nodes: [] });
        });

        it('returns a timeline document for the requested version', async () => {
            server.use(http.get(url('/calm/namespaces/finos/timelines/my-timeline/versions/1.0.0'), () => HttpResponse.json({ moments: [] })));

            const result = await client.getMappedResourceByVersion('finos', 'my-timeline', '1.0.0', 'timelines');
            expect(result).toEqual({ moments: [] });
        });

        it('throws HubClientError(404) when the version does not exist', async () => {
            server.use(http.get(url('/calm/namespaces/finos/architectures/my-arch/versions/9.9.9'), () => HttpResponse.text('Not found', { status: 404 })));

            await expect(client.getMappedResourceByVersion('finos', 'my-arch', '9.9.9', 'architectures')).rejects.toMatchObject({
                status: 404,
                request: 'GET /calm/namespaces/finos/architectures/my-arch/versions/9.9.9'
            });
        });
    });

    // ── ADRs ──────────────────────────────────────────────────────────────────

    describe('ADRs', () => {
        const adr = { title: 'Use OAuth2', status: 'draft', 'context-and-problem-statement': 'We need auth' };

        it('lists ADR slugs', async () => {
            server.use(http.get(url('/calm/namespaces/finos/adrs'), () => HttpResponse.json({
                values: [{ customId: 'use-oauth2', numericId: 1 }, { customId: 'adr-2', numericId: 2 }]
            })));
            expect(await client.listAdrs('finos')).toEqual(['use-oauth2', 'adr-2']);
        });

        it('lists ADR revisions, and returns [] for an unknown ADR', async () => {
            server.use(
                http.get(url('/calm/namespaces/finos/adrs/use-oauth2/versions'), () => HttpResponse.json({ values: ['1', '2', '10'] })),
                http.get(url('/calm/namespaces/finos/adrs/missing/versions'), () => HttpResponse.text('Not found', { status: 404 }))
            );
            expect(await client.getAdrRevisions('finos', 'use-oauth2')).toEqual(['1', '2', '10']);
            expect(await client.getAdrRevisions('finos', 'missing')).toEqual([]);
        });

        it('gets the latest revision when no revision is given', async () => {
            server.use(http.get(url('/calm/namespaces/finos/adrs/use-oauth2'), () => HttpResponse.json({ ...adr, slug: 'use-oauth2' })));
            expect(await client.getAdr('finos', 'use-oauth2')).toEqual({ ...adr, slug: 'use-oauth2' });
        });

        it('gets a specific revision', async () => {
            server.use(http.get(url('/calm/namespaces/finos/adrs/use-oauth2/versions/3'), () => HttpResponse.json(adr)));
            expect(await client.getAdr('finos', 'use-oauth2', '3')).toEqual(adr);
        });

        it('rejects a get response that is not an ADR object', async () => {
            server.use(http.get(url('/calm/namespaces/finos/adrs/use-oauth2'), () => HttpResponse.text('<html>please log in</html>')));
            await expect(client.getAdr('finos', 'use-oauth2')).rejects.toMatchObject({
                status: 0,
                request: 'GET /calm/namespaces/finos/adrs/use-oauth2'
            });
        });

        it('throws HubClientError(404) for an unknown ADR', async () => {
            server.use(http.get(url('/calm/namespaces/finos/adrs/missing/versions/1'), () => HttpResponse.text('Resource not found: missing', { status: 404 })));
            await expect(client.getAdr('finos', 'missing', '1')).rejects.toMatchObject({
                status: 404,
                error: 'Resource not found: missing'
            });
        });

        it('creates an ADR and returns the slug and revision that CALM Hub assigned', async () => {
            server.use(http.post(url('/calm/namespaces/finos/adrs'), () => HttpResponse.json(adr, {
                status: 201,
                headers: { location: 'http://localhost:8080/calm/namespaces/finos/adrs/use-oauth2/versions/1' }
            })));
            expect(await client.createAdr('finos', adr)).toEqual({
                slug: 'use-oauth2',
                revision: '1',
                location: 'http://localhost:8080/calm/namespaces/finos/adrs/use-oauth2/versions/1'
            });
        });

        it('updates an ADR and returns the new revision', async () => {
            server.use(http.post(url('/calm/namespaces/finos/adrs/use-oauth2'), () => HttpResponse.json(adr, {
                status: 201,
                headers: { location: '/calm/namespaces/finos/adrs/use-oauth2/versions/4' }
            })));
            expect(await client.updateAdr('finos', 'use-oauth2', adr)).toMatchObject({ slug: 'use-oauth2', revision: '4' });
        });

        it('rejects a write response without an ADR location', async () => {
            server.use(http.post(url('/calm/namespaces/finos/adrs'), () => HttpResponse.json(adr, { status: 201 })));
            await expect(client.createAdr('finos', adr)).rejects.toMatchObject({
                status: 0,
                request: 'POST /calm/namespaces/finos/adrs'
            });
        });

        it('passes on a CALM Hub write error', async () => {
            server.use(http.post(url('/calm/namespaces/finos/adrs/use-oauth2'), () => HttpResponse.text('chosen-option \'Nope\' is not a considered option', { status: 400 })));
            await expect(client.updateAdr('finos', 'use-oauth2', adr)).rejects.toMatchObject({
                status: 400,
                error: 'chosen-option \'Nope\' is not a considered option',
                request: 'POST /calm/namespaces/finos/adrs/use-oauth2'
            });
        });
    });

    // ── auth plugin: domains/controls ─────────────────────────────────────────

    describe('auth plugin: domains/controls', () => {
        let authClient: CalmHubClient;
        let getAuthHeaders: ReturnType<typeof vi.fn>;

        beforeEach(() => {
            getAuthHeaders = vi.fn().mockResolvedValue({ Authorization: 'Bearer test-token' });
            const authPlugin = { getAuthHeaders } as unknown as AuthPlugin;
            const ax = axios.create({ baseURL: 'http://localhost:8080' });
            authClient = new CalmHubClient({ calmHubUrl: 'http://localhost:8080', authPlugin }, ax);
        });

        it('injects auth headers on createDomain', async () => {
            server.use(http.post(url('/calm/domains'), () => new HttpResponse(null, { status: 201, headers: {} })));

            await authClient.createDomain('risk');
            expect(getAuthHeaders).toHaveBeenCalled();
        });

        it('injects auth headers on listDomains', async () => {
            server.use(http.get(url('/calm/domains'), () => HttpResponse.json({ values: [] })));

            await authClient.listDomains();
            expect(getAuthHeaders).toHaveBeenCalled();
        });

        it('injects auth headers on createControlRequirementVersion', async () => {
            server.use(http.post(url('/calm/domains/risk/controls/access-control/requirement/versions/1.0.0'), () => new HttpResponse(null, { status: 201, headers: {
                location: '/calm/domains/risk/controls/access-control/requirement/versions/1.0.0'
            } })));

            await authClient.createControlRequirementVersion('risk', 'access-control', '1.0.0', '{}');
            expect(getAuthHeaders).toHaveBeenCalled();
        });

        it('injects auth headers on getControlConfigurationVersion', async () => {
            server.use(http.get(url('/calm/domains/risk/controls/access-control/configurations/prod/versions/1.0.0'), () => HttpResponse.json({})));

            await authClient.getControlConfigurationVersion('risk', 'access-control', 'prod', '1.0.0');
            expect(getAuthHeaders).toHaveBeenCalled();
        });
    });
});
