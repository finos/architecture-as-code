import axios, { Axios } from 'axios';
import { http, HttpResponse } from 'msw';
import { DirectUrlDocumentLoader } from './direct-url-document-loader';
import { DocumentLoadError } from './document-loader';
import type { Logger } from '../logger';
import { useMswServer } from '../test/mocks/msw-server';

const ax = axios.create({});
const { server, requests } = useMswServer();

const coreUrl = 'https://calm.finos.org/calm/schemas/2025-03/meta/core.json';

describe('direct-url-document-loader', () => {
    let directUrlDocumentLoader: DirectUrlDocumentLoader;
    beforeEach(() => {
        server.use(http.get(coreUrl, () => HttpResponse.json({ '$id': coreUrl, 'value': 'test' })));
        directUrlDocumentLoader = new DirectUrlDocumentLoader(false, ax);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('loads a document directly from a URL', async () => {
        const url = 'https://calm.finos.org/calm/schemas/2025-03/meta/core.json';
        const document = await directUrlDocumentLoader.loadMissingDocument(url, 'pattern');
        expect(document).toEqual({
            '$id': 'https://calm.finos.org/calm/schemas/2025-03/meta/core.json',
            'value': 'test'
        });
        expect(requests.map(r => r.url)).toEqual([url]);
    });

    it('throws an error when the document is not found', async () => {
        const url = 'https://calm.finos.org/calm/schemas/2025-03/meta/nonexistent.json';
        server.use(http.get(url, () => new HttpResponse(null, { status: 404 })));

        await expect(directUrlDocumentLoader.loadMissingDocument(url, 'schema')).rejects.toThrow();
    });

    it('rejects URLs with non-http/https protocols', async () => {
        const fileUrl = 'file:///etc/passwd';
        await expect(directUrlDocumentLoader.loadMissingDocument(fileUrl, 'schema'))
            .rejects.toThrow('Only HTTP and HTTPS are allowed');
    });

    it('rejects URLs with ftp protocol', async () => {
        const ftpUrl = 'ftp://example.com/document.json';
        await expect(directUrlDocumentLoader.loadMissingDocument(ftpUrl, 'schema'))
            .rejects.toThrow('Only HTTP and HTTPS are allowed');
    });

    it('rejects URLs targeting localhost', async () => {
        const url = 'http://localhost/admin';
        await expect(directUrlDocumentLoader.loadMissingDocument(url, 'schema'))
            .rejects.toThrow('private or internal network addresses are not allowed');
    });

    it('rejects URLs targeting 127.x.x.x', async () => {
        const url = 'http://127.0.0.1/secret';
        await expect(directUrlDocumentLoader.loadMissingDocument(url, 'schema'))
            .rejects.toThrow('private or internal network addresses are not allowed');
    });

    it('rejects URLs targeting 10.x private range', async () => {
        const url = 'https://10.0.0.1/internal';
        await expect(directUrlDocumentLoader.loadMissingDocument(url, 'schema'))
            .rejects.toThrow('private or internal network addresses are not allowed');
    });

    it('rejects URLs targeting 192.168.x private range', async () => {
        const url = 'https://192.168.1.1/admin';
        await expect(directUrlDocumentLoader.loadMissingDocument(url, 'schema'))
            .rejects.toThrow('private or internal network addresses are not allowed');
    });

    it('rejects URLs targeting 172.16-31.x private range', async () => {
        const url = 'https://172.16.0.1/internal';
        await expect(directUrlDocumentLoader.loadMissingDocument(url, 'schema'))
            .rejects.toThrow('private or internal network addresses are not allowed');
    });

    it('rejects URLs targeting link-local addresses', async () => {
        const url = 'http://169.254.169.254/latest/meta-data';
        await expect(directUrlDocumentLoader.loadMissingDocument(url, 'schema'))
            .rejects.toThrow('private or internal network addresses are not allowed');
    });

    it('rejects URLs targeting IPv6 loopback', async () => {
        const url = 'http://[::1]/admin';
        await expect(directUrlDocumentLoader.loadMissingDocument(url, 'schema'))
            .rejects.toThrow('private or internal network addresses are not allowed');
    });

    it('rejects URLs targeting IPv6 private (fc00::)', async () => {
        const url = 'http://[fc00::1]/internal';
        await expect(directUrlDocumentLoader.loadMissingDocument(url, 'schema'))
            .rejects.toThrow('private or internal network addresses are not allowed');
    });

    it('rejects URLs targeting IPv6 link-local (fe80::)', async () => {
        const url = 'http://[fe80::1]/internal';
        await expect(directUrlDocumentLoader.loadMissingDocument(url, 'schema'))
            .rejects.toThrow('private or internal network addresses are not allowed');
    });

    it.each([
        'http://x.localhost/admin',
        'http://SMOKE.Controls.LocalHost./admin',
        'http://[::ffff:127.0.0.1]/admin',
        'http://[::ffff:7f00:1]/admin',
        'http://[::ffff:10.0.0.1]/admin',
        'http://[::ffff:169.254.169.254]/latest/meta-data',
        'http://[::]/admin',
    ])('rejects a loopback or private host even when it is allowlisted: %s', async (url) => {
        const loader = new DirectUrlDocumentLoader(false, ax, [new URL(url).hostname]);
        await expect(loader.loadMissingDocument(url, 'schema'))
            .rejects.toThrow('private or internal network addresses are not allowed');
    });

    it.each([
        'https://localhost.example.com/document.json',
        'https://notlocalhost/document.json',
        'https://[::ffff:8.8.8.8]/document.json',
        'https://[2001:db8::1]/document.json',
    ])('does not treat a public host as private: %s', async (url) => {
        await expect(directUrlDocumentLoader.loadMissingDocument(url, 'schema'))
            .rejects.toThrow('is not allowlisted');
    });

    it('does not block legitimate hostnames starting with IP-like prefixes', async () => {
        const url = 'https://10.example.com/document.json';
        // Should NOT throw "private or internal" - it's a DNS name, not an IP
        await expect(directUrlDocumentLoader.loadMissingDocument(url, 'schema'))
            .rejects.not.toThrow('private or internal network addresses are not allowed');
    });

    it('rejects non-allowlisted public hosts with helpful guidance', async () => {
        const url = 'https://example.com/public-schema.json';
        await expect(directUrlDocumentLoader.loadMissingDocument(url, 'schema'))
            .rejects.toThrow('is not allowlisted');
        await expect(directUrlDocumentLoader.loadMissingDocument(url, 'schema'))
            .rejects.toThrow('calm init-config --allowed-remote-hosts example.com');
    });

    it('allows loading from configured allowlisted host', async () => {
        const allowlistedHost = 'schemas.example.com';
        const url = `https://${allowlistedHost}/core.json`;
        server.use(http.get(url, () => HttpResponse.json({ '$id': url, 'title': 'schema' })));
        const allowlistedLoader = new DirectUrlDocumentLoader(false, ax, [allowlistedHost]);

        const document = await allowlistedLoader.loadMissingDocument(url, 'schema');

        expect(document).toEqual({ '$id': url, 'title': 'schema' });
    });

    it('normalizes hostnames in allowlist checks', async () => {
        const url = 'https://SCHEMAS.EXAMPLE.COM/upper.json';
        server.use(http.get('https://schemas.example.com/upper.json', () => HttpResponse.json({ '$id': url })));
        const allowlistedLoader = new DirectUrlDocumentLoader(false, ax, ['schemas.example.com']);

        const document = await allowlistedLoader.loadMissingDocument(url, 'schema');

        expect(document).toEqual({ '$id': url });
    });

    it('adds auth headers from the direct URL auth plugin for supported repositories', async () => {
        const allowlistedHost = 'schemas.example.com';
        const url = `https://${allowlistedHost}/protected.json`;
        const directUrlAuthPlugin = {
            getAuthHeaders: vi.fn().mockResolvedValue({
                'Authorization': 'Bearer test-token',
                'X-Trace-Id': 'trace-123'
            })
        };
        server.use(http.get(url, () => HttpResponse.json({ '$id': url, 'title': 'schema' })));
        const allowlistedLoader = new DirectUrlDocumentLoader(false, ax, [allowlistedHost], directUrlAuthPlugin, [allowlistedHost]);

        const document = await allowlistedLoader.loadMissingDocument(url, 'schema');

        expect(document).toEqual({ '$id': url, 'title': 'schema' });
        expect(directUrlAuthPlugin.getAuthHeaders).toHaveBeenCalledWith(url, undefined);
        const lastRequest = requests[requests.length - 1];
        expect(lastRequest.headers.get('Authorization')).toBe('Bearer test-token');
        expect(lastRequest.headers.get('X-Trace-Id')).toBe('trace-123');
    });

    it('does not call the auth plugin for an allowlisted but unsupported repository', async () => {
        const supportedRepo = 'schemas.example.com';
        const unauthenticatedRepo = 'public.example.com';
        const url = `https://${unauthenticatedRepo}/public.json`;
        const directUrlAuthPlugin = {
            getAuthHeaders: vi.fn().mockResolvedValue({ 'Authorization': 'Bearer test-token' })
        };
        server.use(http.get(url, () => HttpResponse.json({ '$id': url, 'title': 'schema' })));
        const loader = new DirectUrlDocumentLoader(
            false,
            ax,
            [supportedRepo, unauthenticatedRepo],
            directUrlAuthPlugin,
            [supportedRepo]
        );

        await expect(loader.loadMissingDocument(url, 'schema')).resolves.toEqual({ '$id': url, 'title': 'schema' });
        expect(directUrlAuthPlugin.getAuthHeaders).not.toHaveBeenCalled();
        expect(requests[requests.length - 1].headers.get('Authorization')).toBeNull();
    });

    it('allows and authenticates a supported repository that is absent from allowedRemoteHosts', async () => {
        const supportedRepo = 'schemas.example.com';
        const url = `https://${supportedRepo}/supported.json`;
        const directUrlAuthPlugin = {
            getAuthHeaders: vi.fn().mockResolvedValue({ 'Authorization': 'Bearer test-token' })
        };
        server.use(http.get(url, () => HttpResponse.json({ '$id': url, 'title': 'schema' })));
        const loader = new DirectUrlDocumentLoader(false, ax, ['calm.finos.org'], directUrlAuthPlugin, [supportedRepo]);

        await expect(loader.loadMissingDocument(url, 'schema')).resolves.toEqual({ '$id': url, 'title': 'schema' });
        expect(directUrlAuthPlugin.getAuthHeaders).toHaveBeenCalledWith(url, undefined);
        expect(requests[requests.length - 1].headers.get('Authorization')).toBe('Bearer test-token');
    });

    it.each([
        ['an authenticated host', ['schemas.example.com']],
        ['any host, when no authenticated hosts are given', undefined],
    ])('does not send credentials over http to %s', async (_, authenticatedHosts) => {
        const url = 'http://schemas.example.com/protected.json';
        const directUrlAuthPlugin = {
            getAuthHeaders: vi.fn().mockResolvedValue({ 'Authorization': 'Bearer test-token' })
        };
        server.use(http.get(url, () => HttpResponse.json({ '$id': url })));
        const loader = new DirectUrlDocumentLoader(false, ax, ['schemas.example.com'], directUrlAuthPlugin, authenticatedHosts);

        const promise = loader.loadMissingDocument(url, 'schema');

        await expect(promise).rejects.toThrow('only over https');
        await expect(promise).rejects.toMatchObject({ recoverable: false });
        expect(directUrlAuthPlugin.getAuthHeaders).not.toHaveBeenCalled();
        expect(requests).toHaveLength(0);
    });

    it('loads a document over http from a host that needs no credentials', async () => {
        const url = 'http://public.example.com/public.json';
        const directUrlAuthPlugin = { getAuthHeaders: vi.fn() };
        server.use(http.get(url, () => HttpResponse.json({ '$id': url })));
        const loader = new DirectUrlDocumentLoader(false, ax, ['public.example.com'], directUrlAuthPlugin, ['schemas.example.com']);

        await expect(loader.loadMissingDocument(url, 'schema')).resolves.toEqual({ '$id': url });
        expect(directUrlAuthPlugin.getAuthHeaders).not.toHaveBeenCalled();
    });

    it('preserves the default allowlist when supported repositories are configured', async () => {
        const directUrlAuthPlugin = { getAuthHeaders: vi.fn().mockResolvedValue({}) };
        const loader = new DirectUrlDocumentLoader(
            false,
            ax,
            undefined,
            directUrlAuthPlugin,
            ['schemas.example.com']
        );
        const url = 'https://calm.finos.org/calm/schemas/2025-03/meta/core.json';

        await expect(loader.loadMissingDocument(url, 'schema')).resolves.toEqual({
            '$id': url,
            'value': 'test'
        });
        expect(directUrlAuthPlugin.getAuthHeaders).not.toHaveBeenCalled();
    });

    it('normalizes and deduplicates supported repositories in the allowlist', async () => {
        const url = 'https://SCHEMAS.EXAMPLE.COM/normalized-supported.json';
        const directUrlAuthPlugin = { getAuthHeaders: vi.fn().mockResolvedValue({}) };
        server.use(http.get('https://schemas.example.com/normalized-supported.json', () => HttpResponse.json({ '$id': url })));
        const loader = new DirectUrlDocumentLoader(
            false,
            ax,
            ['schemas.example.com'],
            directUrlAuthPlugin,
            ['SCHEMAS.EXAMPLE.COM', 'schemas.example.com']
        );

        await expect(loader.loadMissingDocument(url, 'schema')).resolves.toEqual({ '$id': url });
        expect(directUrlAuthPlugin.getAuthHeaders).toHaveBeenCalledWith(
            'https://schemas.example.com/normalized-supported.json',
            undefined
        );
    });

    it('does not create a custom HTTPS agent for direct URL auth plugins', async () => {
        const allowlistedHost = 'schemas.example.com';
        const url = `https://${allowlistedHost}/tls-protected.json`;
        const directUrlAuthPlugin = {
            getAuthHeaders: vi.fn().mockResolvedValue({
                'Authorization': 'Bearer test-token',
            }),
        };
        server.use(http.get(url, () => HttpResponse.json({ '$id': url, 'title': 'schema' })));
        const getSpy = vi.spyOn(ax, 'get');
        const allowlistedLoader = new DirectUrlDocumentLoader(false, ax, [allowlistedHost], directUrlAuthPlugin);

        const document = await allowlistedLoader.loadMissingDocument(url, 'schema');

        expect(document).toEqual({ '$id': url, 'title': 'schema' });
        expect(getSpy.mock.calls[0][1]?.httpsAgent).toBeUndefined();
        expect(directUrlAuthPlugin.getAuthHeaders).toHaveBeenCalledWith(url, undefined);
    });

    it('redacts sensitive auth headers in debug logs while keeping safe request metadata', async () => {
        const loggerModule = await import('../logger');
        const mockLogger: Logger = {
            log: vi.fn(),
            debug: vi.fn(),
            info: vi.fn(),
            warn: vi.fn(),
            error: vi.fn(),
        };
        vi.spyOn(loggerModule, 'initLogger').mockReturnValue(mockLogger);

        const allowlistedHost = 'schemas.example.com';
        const url = `https://${allowlistedHost}/debug-protected.json`;
        const directUrlAuthPlugin = {
            getAuthHeaders: vi.fn().mockResolvedValue({
                'Authorization': 'Bearer super-secret-token',
                'X-Api-Key': 'api-key-secret',
                'X-Trace-Id': 'trace-123'
            })
        };
        server.use(http.get(url, () => HttpResponse.json({ '$id': url, 'title': 'schema' })));

        const debugLoader = new DirectUrlDocumentLoader(true, ax, [allowlistedHost], directUrlAuthPlugin);
        await debugLoader.loadMissingDocument(url, 'schema');

        const debugOutput = (mockLogger.debug as ReturnType<typeof vi.fn>).mock.calls
            .map(([message]) => String(message))
            .join('\n');

        expect(debugOutput).toContain('Starting Request:');
        expect(debugOutput).toContain('"method": "get"');
        expect(debugOutput).toContain(`"url": "${url}"`);
        expect(debugOutput).toContain('"authHeadersPresent": true');
        expect(debugOutput).toContain('"authHeaderNames": [');
        expect(debugOutput).toContain('"Authorization"');
        expect(debugOutput).toContain('"X-Api-Key"');
        expect(debugOutput).toContain('"X-Trace-Id"');
        expect(debugOutput).toContain('"headers": {');
        expect(debugOutput).toContain('"Accept": "application/json, text/plain, */*"');
        expect(debugOutput).toContain('Response:');
        expect(debugOutput).toContain('"status": 200');
        expect(debugOutput).not.toContain('super-secret-token');
        expect(debugOutput).not.toContain('api-key-secret');
        expect(debugOutput).not.toContain('trace-123');
    });

    it('never logs values for custom auth header names returned by the plugin', async () => {
        const loggerModule = await import('../logger');
        const mockLogger: Logger = {
            log: vi.fn(),
            debug: vi.fn(),
            info: vi.fn(),
            warn: vi.fn(),
            error: vi.fn(),
        };
        vi.spyOn(loggerModule, 'initLogger').mockReturnValue(mockLogger);

        const allowlistedHost = 'schemas.example.com';
        const url = `https://${allowlistedHost}/custom-auth-headers.json`;
        const directUrlAuthPlugin = {
            getAuthHeaders: vi.fn().mockResolvedValue({
                'Private-Token': 'private-token-secret',
                'X-Client-Secret': 'client-secret-value',
                'Api-Key': 'api-key-value',
                'X-Amz-Security-Token': 'aws-session-token'
            })
        };
        server.use(http.get(url, () => HttpResponse.json({ '$id': url, 'title': 'schema' })));

        const debugLoader = new DirectUrlDocumentLoader(true, ax, [allowlistedHost], directUrlAuthPlugin);
        await debugLoader.loadMissingDocument(url, 'schema');

        const debugOutput = (mockLogger.debug as ReturnType<typeof vi.fn>).mock.calls
            .map(([message]) => String(message))
            .join('\n');

        expect(debugOutput).toContain('"Private-Token"');
        expect(debugOutput).toContain('"X-Client-Secret"');
        expect(debugOutput).toContain('"Api-Key"');
        expect(debugOutput).toContain('"X-Amz-Security-Token"');
        expect(debugOutput).not.toContain('private-token-secret');
        expect(debugOutput).not.toContain('client-secret-value');
        expect(debugOutput).not.toContain('api-key-value');
        expect(debugOutput).not.toContain('aws-session-token');
    });

    it('treats direct URL auth plugin runtime failures as fatal', async () => {
        const allowlistedHost = 'schemas.example.com';
        const url = `https://${allowlistedHost}/protected.json`;
        const authError = new Error('token exchange failed: super-secret-token');
        const directUrlAuthPlugin = {
            getAuthHeaders: vi.fn().mockRejectedValue(authError)
        };
        const allowlistedLoader = new DirectUrlDocumentLoader(false, ax, [allowlistedHost], directUrlAuthPlugin);

        let thrown: unknown;
        try {
            await allowlistedLoader.loadMissingDocument(url, 'schema');
        } catch (error) {
            thrown = error;
        }

        expect(thrown).toBeInstanceOf(DocumentLoadError);
        expect(thrown).toMatchObject({ recoverable: false, name: 'AUTHENTICATION_FAILED' });
        expect((thrown as Error).message)
            .toBe(`Direct URL authentication failed for ${url}. Check direct URL auth configuration and remote credentials.`);
        expect((thrown as Error).message).not.toContain('super-secret-token');
        expect((thrown as DocumentLoadError).cause).toBe(authError);
        expect(requests).toHaveLength(0);
    });

    it('sanitizes TLS certificate errors from a direct URL auth plugin', async () => {
        const allowlistedHost = 'schemas.example.com';
        const url = `https://${allowlistedHost}/protected.json`;
        const certificateDetails = 'Hostname/IP does not match certificate\'s altnames: DNS:internal.example.com, IP Address:10.0.0.1';
        const tlsError = Object.assign(new Error(`Direct URL auth token request failed: ${certificateDetails}`), {
            cause: new Error(certificateDetails),
        });
        const directUrlAuthPlugin = {
            getAuthHeaders: vi.fn().mockRejectedValue(tlsError)
        };
        const allowlistedLoader = new DirectUrlDocumentLoader(false, ax, [allowlistedHost], directUrlAuthPlugin);

        let thrown: unknown;
        try {
            await allowlistedLoader.loadMissingDocument(url, 'schema');
        } catch (error) {
            thrown = error;
        }

        expect(thrown).toMatchObject({ name: 'AUTHENTICATION_FAILED', recoverable: false });
        expect((thrown as DocumentLoadError).cause?.message)
            .toBe(`TLS certificate verification failed for ${allowlistedHost}.`);
        expect((thrown as DocumentLoadError).cause?.cause).toBeUndefined();
        expect((thrown as DocumentLoadError).cause?.message).not.toContain(certificateDetails);
        expect((thrown as DocumentLoadError).cause?.message).not.toContain('internal.example.com');
        expect((thrown as DocumentLoadError).cause?.message).not.toContain('10.0.0.1');
        expect(requests).toHaveLength(0);
    });

    it('surfaces explicit auth errors for HTTP 401 responses', async () => {
        const allowlistedHost = 'schemas.example.com';
        const url = `https://${allowlistedHost}/protected-401.json`;
        server.use(http.get(url, () => HttpResponse.json({ message: 'unauthorized' }, { status: 401 })));
        const allowlistedLoader = new DirectUrlDocumentLoader(false, ax, [allowlistedHost]);

        const promise = allowlistedLoader.loadMissingDocument(url, 'schema');

        await expect(promise).rejects.toBeInstanceOf(DocumentLoadError);
        await expect(promise).rejects.toMatchObject({ name: 'AUTHENTICATION_FAILED', recoverable: false });
        await expect(promise).rejects.toThrow(`Direct URL request was not authorized for ${url} (HTTP 401)`);
    });

    it('surfaces explicit auth errors for HTTP 403 responses', async () => {
        const allowlistedHost = 'schemas.example.com';
        const url = `https://${allowlistedHost}/protected-403.json`;
        server.use(http.get(url, () => HttpResponse.json({ message: 'forbidden' }, { status: 403 })));
        const allowlistedLoader = new DirectUrlDocumentLoader(false, ax, [allowlistedHost]);

        const promise = allowlistedLoader.loadMissingDocument(url, 'schema');

        await expect(promise).rejects.toBeInstanceOf(DocumentLoadError);
        await expect(promise).rejects.toMatchObject({ name: 'AUTHENTICATION_FAILED', recoverable: false });
        await expect(promise).rejects.toThrow(`Direct URL request was not authorized for ${url} (HTTP 403)`);
    });

    it('keeps 404 responses on the generic direct URL failure path', async () => {
        const allowlistedHost = 'schemas.example.com';
        const url = `https://${allowlistedHost}/missing.json`;
        server.use(http.get(url, () => HttpResponse.json({ message: 'not found' }, { status: 404 })));
        const allowlistedLoader = new DirectUrlDocumentLoader(false, ax, [allowlistedHost]);

        const promise = allowlistedLoader.loadMissingDocument(url, 'schema');

        await expect(promise).rejects.toBeInstanceOf(DocumentLoadError);
        await expect(promise).rejects.toMatchObject({ name: 'UNKNOWN', recoverable: false });
        await expect(promise).rejects.toThrow(`Failed to load document from URL: ${url}`);
    });

    it('keeps network failures on the generic direct URL failure path', async () => {
        const allowlistedHost = 'schemas.example.com';
        const url = `https://${allowlistedHost}/network-error.json`;
        server.use(http.get(url, () => HttpResponse.error()));
        const allowlistedLoader = new DirectUrlDocumentLoader(false, ax, [allowlistedHost]);

        const promise = allowlistedLoader.loadMissingDocument(url, 'schema');

        await expect(promise).rejects.toBeInstanceOf(DocumentLoadError);
        await expect(promise).rejects.toMatchObject({ name: 'UNKNOWN', recoverable: false });
        await expect(promise).rejects.toThrow(`Failed to load document from URL: ${url}`);
    });

    it('sanitizes TLS certificate errors from direct document requests', async () => {
        const allowlistedHost = 'schemas.example.com';
        const url = `https://${allowlistedHost}/tls-error.json`;
        const certificateDetails = 'Hostname/IP does not match certificate\'s altnames: DNS:internal.example.com, IP Address:10.0.0.1';
        const tlsError = Object.assign(new Error(certificateDetails), {
            code: 'ERR_TLS_CERT_ALTNAME_INVALID',
            cause: new Error(certificateDetails),
        });
        const tlsAxios = axios.create({});
        vi.spyOn(tlsAxios, 'get').mockRejectedValue(tlsError);
        const allowlistedLoader = new DirectUrlDocumentLoader(false, tlsAxios, [allowlistedHost]);

        let thrown: unknown;
        try {
            await allowlistedLoader.loadMissingDocument(url, 'schema');
        } catch (error) {
            thrown = error;
        }

        expect(thrown).toMatchObject({ name: 'UNKNOWN', recoverable: false });
        expect((thrown as Error).message).toBe(`Failed to load document from URL: ${url}`);
        expect((thrown as DocumentLoadError).cause?.message)
            .toBe(`TLS certificate verification failed for ${allowlistedHost}.`);
        expect((thrown as DocumentLoadError).cause?.cause).toBeUndefined();
        expect((thrown as DocumentLoadError).cause?.message).not.toContain(certificateDetails);
        expect((thrown as DocumentLoadError).cause?.message).not.toContain('internal.example.com');
        expect((thrown as DocumentLoadError).cause?.message).not.toContain('10.0.0.1');
    });

    it('throws DocumentLoadError for disallowed host', async () => {
        await expect(directUrlDocumentLoader.loadMissingDocument('https://finos.org/doc.json', 'schema'))
            .rejects.toBeInstanceOf(DocumentLoadError);
    });

    it('rejects URLs that include credentials', async () => {
        await expect(directUrlDocumentLoader.loadMissingDocument('https://user:secret@calm.finos.org/core.json', 'schema'))
            .rejects.toThrow('Credentials in URL are not allowed');
    });

    it('throws when response is a string instead of an object', async () => {
        server.use(http.get('https://calm.finos.org/string-response.json', () => HttpResponse.text('just a string')));
        const promise = directUrlDocumentLoader.loadMissingDocument('https://calm.finos.org/string-response.json', 'schema');
        await expect(promise).rejects.toBeInstanceOf(DocumentLoadError);
        await expect(promise).rejects.toThrow('Expected a JSON object');
    });

    it('throws when response is null', async () => {
        server.use(http.get('https://calm.finos.org/null-response.json', () => HttpResponse.json(null)));
        const promise = directUrlDocumentLoader.loadMissingDocument('https://calm.finos.org/null-response.json', 'schema');
        await expect(promise).rejects.toBeInstanceOf(DocumentLoadError);
        await expect(promise).rejects.toThrow('Expected a JSON object');
    });

    it('throws when response is an array', async () => {
        server.use(http.get('https://calm.finos.org/array-response.json', () => HttpResponse.json([{ '$id': 'foo' }])));
        const promise = directUrlDocumentLoader.loadMissingDocument('https://calm.finos.org/array-response.json', 'schema');
        await expect(promise).rejects.toBeInstanceOf(DocumentLoadError);
        await expect(promise).rejects.toThrow('Expected a JSON object');
    });

    it('rejects URLs with path traversal sequences', async () => {
        const url = 'https://calm.finos.org/calm/../secret.json';
        await expect(directUrlDocumentLoader.loadMissingDocument(url, 'schema'))
            .rejects.toThrow('directory traversal');
    });

    it.each([
        'https://calm.finos.org/calm/%2e%2e/secret.json',
        'https://calm.finos.org/calm/%2E%2E/secret.json',
        'https://calm.finos.org/calm/.%2e/secret.json',
        'https://calm.finos.org/calm\\..\\secret.json',
        'https://calm.finos.org/calm/.\t./secret.json',
    ])('rejects traversal that the URL parser resolves before the path check: %s', async (url) => {
        const promise = directUrlDocumentLoader.loadMissingDocument(url, 'schema');
        await expect(promise).rejects.toThrow('directory traversal');
        await expect(promise).rejects.toMatchObject({ recoverable: false });
        expect(requests).toHaveLength(0);
    });

    it('does not call the direct URL auth plugin for unsafe URLs', async () => {
        const directUrlAuthPlugin = {
            getAuthHeaders: vi.fn()
        };
        const loader = new DirectUrlDocumentLoader(false, ax, ['calm.finos.org'], directUrlAuthPlugin);
        const url = 'https://calm.finos.org/core.json;evil';

        await expect(loader.loadMissingDocument(url, 'schema')).rejects.toThrow('disallowed characters');
        expect(directUrlAuthPlugin.getAuthHeaders).not.toHaveBeenCalled();
    });

    it('rejects paths containing disallowed characters', async () => {
        const url = 'https://calm.finos.org/core.json;evil';
        await expect(directUrlDocumentLoader.loadMissingDocument(url, 'schema'))
            .rejects.toThrow('disallowed characters');
    });

    it('rejects URLs that include a query string', async () => {
        const url = 'https://calm.finos.org/calm/schemas/2025-03/meta/core.json?evil=1';
        await expect(directUrlDocumentLoader.loadMissingDocument(url, 'schema'))
            .rejects.toThrow('query string');
    });

    it('rejects a response redirected to a different origin', async () => {
        const redirectAx = axios.create({});
        vi.spyOn(redirectAx, 'get').mockResolvedValue({
            data: { '$id': 'https://evil.example/x.json' },
            status: 200,
            statusText: 'OK',
            headers: {},
            config: {},
            request: { responseURL: 'https://evil.example/x.json' }
        });
        const redirectedLoader = new DirectUrlDocumentLoader(false, redirectAx as unknown as Axios);

        const url = 'https://calm.finos.org/calm/schemas/2025-03/meta/core.json';
        await expect(redirectedLoader.loadMissingDocument(url, 'schema'))
            .rejects.toThrow('redirected to a different origin');
    });

    it('accepts a response whose responseURL confirms the same origin', async () => {
        const sameOriginAx = axios.create({});
        vi.spyOn(sameOriginAx, 'get').mockResolvedValue({
            data: { '$id': 'https://calm.finos.org/core.json' },
            status: 200,
            statusText: 'OK',
            headers: {},
            config: {},
            request: { responseURL: 'https://calm.finos.org/calm/schemas/2025-03/meta/core.json' }
        });
        const sameOriginLoader = new DirectUrlDocumentLoader(false, sameOriginAx as unknown as Axios);

        const url = 'https://calm.finos.org/calm/schemas/2025-03/meta/core.json';
        const document = await sameOriginLoader.loadMissingDocument(url, 'schema');
        expect(document).toEqual({ '$id': 'https://calm.finos.org/core.json' });
    });
});
