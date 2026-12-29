import fs from 'fs';
import axios from 'axios';
import { http, HttpResponse } from 'msw';
import { useMswServer } from '../test/mocks/msw-server';
import { DirectUrlDocumentLoader } from '../document-loader/direct-url-document-loader';
import { vi } from 'vitest';
import { Resolvable } from '@finos/calm-models/model';
import { ModelWalker } from '../model-visitor/model-walker';
import {
    CompositeReferenceResolver,
    FileReferenceResolver,
    HttpReferenceResolver,
    InMemoryResolver,
    MappedReferenceResolver
} from './calm-reference-resolver';

describe('FileReferenceResolver', () => {
    let existsSyncSpy: ReturnType<typeof vi.spyOn>;
    let readFileSyncSpy: ReturnType<typeof vi.spyOn>;
    let loggerInfoSpy: ReturnType<typeof vi.spyOn>;
    let resolver: FileReferenceResolver;

    beforeEach(() => {
        resolver = new FileReferenceResolver();
        existsSyncSpy = vi.spyOn(fs, 'existsSync');
        readFileSyncSpy = vi.spyOn(fs, 'readFileSync');
        loggerInfoSpy = vi.spyOn(FileReferenceResolver['logger'], 'info');
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('returns true if file exists', () => {
        existsSyncSpy.mockReturnValue(true);
        expect(resolver.canResolve('test.json')).toBe(true);
    });

    it('returns parsed JSON if file exists', async () => {
        existsSyncSpy.mockReturnValue(true);
        readFileSyncSpy.mockReturnValue('{"key": "value"}');
        const result = await resolver.resolve('test.json');
        expect(result).toEqual({ key: 'value' });
    });

    it('throws error if file does not exist', async () => {
        existsSyncSpy.mockReturnValue(false);
        await expect(resolver.resolve('nonexistent.json')).rejects.toThrow('File not found: nonexistent.json');
    });

    it('throws error if file contains invalid JSON', async () => {
        existsSyncSpy.mockReturnValue(true);
        readFileSyncSpy.mockReturnValue('not-json');
        await expect(resolver.resolve('bad.json')).rejects.toThrow();
    });

    it('logs info when resolving a file', async () => {
        existsSyncSpy.mockReturnValue(true);
        readFileSyncSpy.mockReturnValue('{"key": "value"}');
        await resolver.resolve('test.json');
        expect(loggerInfoSpy).toHaveBeenCalledWith('Resolving reference: test.json');
    });
});

describe('InMemoryResolver', () => {
    let resolver: InMemoryResolver;
    const dataStore = { 'key': 'value' };

    beforeEach(() => {
        resolver = new InMemoryResolver(dataStore);
    });

    it('returns true if key exists', () => {
        expect(resolver.canResolve('key')).toBe(true);
    });

    it('returns false if key does not exist', () => {
        expect(resolver.canResolve('nonexistent')).toBe(false);
    });

    it('resolves value if key exists', async () => {
        const result = await resolver.resolve('key');
        expect(result).toEqual('value');
    });

    it('throws error if key does not exist', async () => {
        await expect(resolver.resolve('nonexistent')).rejects.toThrow('Mocked reference not found: nonexistent');
    });

    it('handles non-string keys', async () => {
        const dataStore = { 123: 'number-key', symbol: 'symbol-key' };
        const resolver = new InMemoryResolver(dataStore);
        expect(resolver.canResolve('123')).toBe(true);
        expect(await resolver.resolve('123')).toBe('number-key');
    });

    it('resolves complex objects as values', async () => {
        const dataStore = { obj: { a: 1, b: 2 } };
        const resolver = new InMemoryResolver(dataStore);
        expect(resolver.canResolve('obj')).toBe(true);
        expect(await resolver.resolve('obj')).toEqual({ a: 1, b: 2 });
    });
});

describe('HttpReferenceResolver', () => {
    const ax = axios.create({});
    const { server, requests } = useMswServer();
    let resolver: HttpReferenceResolver;
    let loggerInfoSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        resolver = new HttpReferenceResolver(new DirectUrlDocumentLoader(false, ax, ['calm.finos.org', 'example.com']));
        loggerInfoSpy = vi.spyOn(HttpReferenceResolver['logger'], 'info');
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('returns true for http URL', () => {
        expect(resolver.canResolve('http://example.com')).toBe(true);
    });

    it('returns true for https URL', () => {
        expect(resolver.canResolve('https://example.com')).toBe(true);
    });

    it('returns false for non-http URL', () => {
        expect(resolver.canResolve('ftp://example.com')).toBe(false);
    });

    it('resolves data from an allowed host', async () => {
        server.use(http.get('http://example.com/test.json', () => HttpResponse.json({ key: 'value' })));
        const result = await resolver.resolve('http://example.com/test.json');
        expect(result).toEqual({ key: 'value' });
    });

    it('allows only calm.finos.org by default', async () => {
        await expect(new HttpReferenceResolver().resolve('https://example.com/test.json'))
            .rejects.toThrow('Host \'example.com\' is not allowlisted');
    });

    it.each([
        ['a host that is not allowed', 'http://internal.corp/secret.json', 'is not allowlisted'],
        ['a private address', 'http://127.0.0.1:8080/secret', 'private or internal network'],
        ['a link-local metadata address', 'http://169.254.169.254/latest/meta-data/', 'private or internal network'],
        ['a query string', 'https://example.com/x.json?token=1', 'query string'],
        ['credentials in the URL', 'https://user:pass@example.com/x.json', 'Credentials in URL'],
    ])('refuses %s without sending a request', async (_case, url, message) => {
        await expect(resolver.resolve(url)).rejects.toThrow(message);
        expect(requests).toHaveLength(0);
    });

    it('does not follow a redirect', async () => {
        server.use(
            http.get('https://example.com/moved.json', () => new HttpResponse(null, {
                status: 302,
                headers: { Location: 'https://example.com/final.json' },
            })),
            http.get('https://example.com/final.json', () => HttpResponse.json({ key: 'value' })),
        );
        await expect(resolver.resolve('https://example.com/moved.json')).rejects.toThrow('status code 302');
        expect(requests.map(r => r.url)).toEqual(['https://example.com/moved.json']);
    });

    it('refuses a response that is not a JSON object', async () => {
        server.use(http.get('http://example.com/text', () => HttpResponse.text('plain text')));
        await expect(resolver.resolve('http://example.com/text')).rejects.toThrow('Expected a JSON object');
    });

    it('throws when the request fails', async () => {
        server.use(http.get('http://example.com/test.json', () => HttpResponse.error()));
        await expect(resolver.resolve('http://example.com/test.json'))
            .rejects.toThrow('HTTP request failed for http://example.com/test.json: Failed to load document from URL: http://example.com/test.json');
        expect(requests).toHaveLength(1);
    });

    it('gives the reason of a failed request', async () => {
        server.use(http.get('https://example.com/missing.json', () => new HttpResponse(null, { status: 404 })));
        await expect(resolver.resolve('https://example.com/missing.json'))
            .rejects.toThrow('Request failed with status code 404');
    });

    it('logs info when fetching a reference', async () => {
        server.use(http.get('http://example.com/test.json', () => HttpResponse.json({ key: 'value' })));
        await resolver.resolve('http://example.com/test.json');
        expect(loggerInfoSpy).toHaveBeenCalledWith('Fetching reference via HTTP: http://example.com/test.json');
    });
});

describe('CompositeReferenceResolver', () => {
    let resolver: CompositeReferenceResolver;
    let httpResolveSpy: ReturnType<typeof vi.spyOn>;
    let existsSyncSpy: ReturnType<typeof vi.spyOn>;
    let readFileSyncSpy: ReturnType<typeof vi.spyOn>;
    let loggerDebugSpy: ReturnType<typeof vi.spyOn>;
    let loggerInfoSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        resolver = new CompositeReferenceResolver();
        httpResolveSpy = vi.spyOn(HttpReferenceResolver.prototype, 'resolve');
        existsSyncSpy = vi.spyOn(fs, 'existsSync');
        readFileSyncSpy = vi.spyOn(fs, 'readFileSync');
        loggerInfoSpy = vi.spyOn(CompositeReferenceResolver['logger'], 'info');
        loggerDebugSpy = vi.spyOn(CompositeReferenceResolver['logger'], 'debug');
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.clearAllMocks();
    });

    it('returns true if the HTTP resolver can resolve', () => {
        expect(resolver.canResolve('http://example.com/test.json')).toBe(true);
    });

    it('returns true if the file resolver can resolve', () => {
        existsSyncSpy.mockReturnValue(true);
        expect(resolver.canResolve('/path/to/file.json')).toBe(true);
    });

    it('returns false if neither resolver can resolve', () => {
        existsSyncSpy.mockReturnValue(false);
        expect(resolver.canResolve('ftp://example.com/test.json')).toBe(false);
    });

    it('uses file resolver if it succeeds', async () => {
        existsSyncSpy.mockReturnValue(true);
        readFileSyncSpy.mockReturnValue(JSON.stringify({ key: 'file-value' }));

        const result = await resolver.resolve('file:///test.json');
        expect(result).toEqual({ key: 'file-value' });

        expect(existsSyncSpy).toHaveBeenCalledWith('file:///test.json');
        expect(readFileSyncSpy).toHaveBeenCalledWith('file:///test.json', 'utf-8');
        expect(httpResolveSpy).not.toHaveBeenCalled();
    });

    it('falls back to HTTP resolver if file resolution fails', async () => {
        existsSyncSpy.mockReturnValue(false);
        httpResolveSpy.mockResolvedValue({ key: 'http-value' });

        const result = await resolver.resolve('http://example.com/test.json');
        expect(result).toEqual({ key: 'http-value' });

        expect(existsSyncSpy).toHaveBeenCalledWith('http://example.com/test.json');
        expect(readFileSyncSpy).not.toHaveBeenCalled();
        expect(httpResolveSpy).toHaveBeenCalledWith('http://example.com/test.json');
    });

    it('throws an error if neither file nor HTTP resolver can resolve', async () => {
        existsSyncSpy.mockReturnValue(false);
        httpResolveSpy.mockRejectedValue(new Error('HTTP error'));

        await expect(resolver.resolve('http://nonexistent.com/test.json'))
            .rejects.toThrow('Composite resolver: Unable to resolve reference http://nonexistent.com/test.json');

        expect(existsSyncSpy).toHaveBeenCalledWith('http://nonexistent.com/test.json');
        expect(readFileSyncSpy).not.toHaveBeenCalled();
        expect(httpResolveSpy).toHaveBeenCalledWith('http://nonexistent.com/test.json');
    });

    it('prioritizes file resolver over HTTP when both are available', async () => {
        existsSyncSpy.mockReturnValue(true);
        readFileSyncSpy.mockReturnValue(JSON.stringify({ key: 'file-value' }));
        httpResolveSpy.mockResolvedValue({ key: 'http-value' });

        const result = await resolver.resolve('file:///test.json');
        expect(result).toEqual({ key: 'file-value' });

        expect(existsSyncSpy).toHaveBeenCalledWith('file:///test.json');
        expect(readFileSyncSpy).toHaveBeenCalledWith('file:///test.json', 'utf-8');
        expect(httpResolveSpy).not.toHaveBeenCalled();
    });

    it('logs debug on file fallback', async () => {
        // Simulate file exists but fails to read
        existsSyncSpy.mockReturnValue(true);
        readFileSyncSpy.mockImplementation(function () {
            throw new Error('bad file');
        });

        // Simulate fallback to HTTP
        httpResolveSpy.mockResolvedValue({ key: 'http-value' });

        const result = await resolver.resolve('http://example.com/file.json'); // must be resolvable by HTTP
        expect(result).toEqual({ key: 'http-value' });

        expect(loggerDebugSpy).toHaveBeenCalledWith(
            expect.stringContaining('File resolution failed for http://example.com/file.json')
        );
    });



    it('logs info on HTTP fallback', async () => {
        existsSyncSpy.mockReturnValue(false);
        httpResolveSpy.mockImplementation(function () { throw new Error('bad http'); });
        await expect(resolver.resolve('http://bad.com')).rejects.toThrow();
        expect(loggerInfoSpy).toHaveBeenCalled();
    });

    it('handles both resolvers failing with different error types', async () => {
        existsSyncSpy.mockReturnValue(true);
        readFileSyncSpy.mockImplementation(function () { throw new Error('bad file'); });
        httpResolveSpy.mockImplementation(function () { throw new Error('bad http'); });
        await expect(resolver.resolve('file.json')).rejects.toThrow('Composite resolver: Unable to resolve reference file.json');
    });
});

describe('MappedReferenceResolver', () => {
    let delegate: InMemoryResolver;
    let mapping: Map<string, string>;
    let resolver: MappedReferenceResolver;

    beforeEach(() => {
        mapping = new Map([
            ['alias', 'real-key']
        ]);
        delegate = new InMemoryResolver({ 'real-key': 'resolved-value', 'other': 'other-value' });
        resolver = new MappedReferenceResolver(mapping, delegate);
    });

    it('returns true if mapping exists and delegate can resolve', () => {
        expect(resolver.canResolve('alias')).toBe(true);
    });

    it('returns false if mapping does not exist and delegate cannot resolve', () => {
        expect(resolver.canResolve('missing')).toBe(false);
    });

    it('resolves mapped reference correctly', async () => {
        const result = await resolver.resolve('alias');
        expect(result).toBe('resolved-value');
    });

    it('resolves original reference if not mapped', async () => {
        const result = await resolver.resolve('other');
        expect(result).toBe('other-value');
    });

    it('refuses a reference to a network path, but not a mapping to one', async () => {
        const reference = '//host/share/a.json';
        const networkFiles = new InMemoryResolver({ [reference]: 'from the network' });

        const canResolve = vi.spyOn(networkFiles, 'canResolve');
        const unmapped = new MappedReferenceResolver(new Map(), networkFiles);
        const walker = new ModelWalker(unmapped);
        await walker.walk(new Resolvable(reference));
        expect(walker.errors).toMatchObject([{ reference, message: expect.stringContaining('network path') }]);
        expect(canResolve).not.toHaveBeenCalled();

        const mapped = new MappedReferenceResolver(new Map([['https://example.com/a.json', reference]]), networkFiles);
        expect(mapped.canResolve('https://example.com/a.json')).toBe(true);
        await expect(mapped.resolve('https://example.com/a.json')).resolves.toBe('from the network');
    });

    it('throws error if delegate cannot resolve mapped reference', async () => {
        await expect(resolver.resolve('missing')).rejects.toThrow('Mocked reference not found: missing');
    });
});
