import axios from 'axios';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { ChatCallError, ExtensionCallError, ExtensionService, extensionRequest, formOutcome, MAX_REQUEST_LINE, readEventStream, wizardState } from './extension-service.js';
import { ExtensionRoute } from '../model/extensions.js';
import { startMswServer } from '../test-support/msw-server.js';
import { fakeExtension, withCallerScreen } from '../test-support/fake-extensions.js';
import { migrationStore } from './utils/migration-store.js';
import { authStore } from './utils/auth-store.js';
import { getAuthHeaders } from '../authService.js';
// One list for the clients and Hub: TestExtensionToolsShould checks it against ExtensionPaths.
import PATH_VALUES from '../../../calm-hub/src/test/resources/extensions-test/path-values.json' with { type: 'json' };
vi.mock('../authService.js', () => ({ getAuthHeaders: vi.fn().mockResolvedValue({ Authorization: 'test' }) }));
const ax = axios.create();
vi.spyOn(axios, 'create').mockReturnValue(ax);
const { server, requests } = startMswServer();
const route: ExtensionRoute = { id: 'summary', method: 'GET', path: '/summary/{namespace}', scope: 'read', readOnly: true };
const entry = (id: string, fields: object = {}) => ({ id, hubApi: 0, routes: [], contributes: {}, ...fields });
const views = (...list: object[]) => ({ contributes: { 'decorator-views': list } });

describe('ExtensionService', () => {
    it('loads the registry', async () => {
        server.use(http.get('/api/calm/extensions', () => HttpResponse.json({ values: [entry('test')] })));
        expect(await new ExtensionService(ax).fetchExtensions()).toEqual([entry('test')]);
    });
    it('treats an absent registry values list as empty', async () => {
        server.use(http.get('/api/calm/extensions', () => HttpResponse.json({})));
        const service = new ExtensionService(ax);
        expect(await service.fetchExtensions()).toEqual([]);
        expect(await service.fetchDecoratorViews()).toEqual([]);
    });
    it('rejects registry failures', async () => {
        server.use(http.get('/api/calm/extensions', () => new HttpResponse(null, { status: 500 })));
        await expect(new ExtensionService(ax).fetchExtensions()).rejects.toThrow('Error fetching extensions');
    });
    it('keeps registry and contribution order, including views without routes', async () => {
        const first = { id: 'scanner', match: { type: 'scan' }, label: 'Scan' };
        const second = { id: 'audit', match: { schema: 'https://example.org/audit' }, label: 'Audit' };
        server.use(http.get('/api/calm/extensions', () => HttpResponse.json({ values: [
            entry('a', views(first, second)), entry('b'), entry('c', views(second)),
        ] })));
        expect(await new ExtensionService(ax).fetchDecoratorViews()).toMatchObject([first, second, second]);
        expect(requests[0].headers.get('authorization')).toBe('test');
    });
    it('tags each decorator view with its extension, and marks built-in ones', async () => {
        const view = { id: 'risk', match: { type: 'risk' }, label: 'Risk' };
        server.use(http.get('/api/calm/extensions', () => HttpResponse.json({ values: [
            entry('release-tracker', { name: 'Release tracker', ...views(view) }),
            entry('deployment', { name: 'Deployments', ...views(view) }),
            entry('nameless', views(view)),
        ] })));
        expect((await new ExtensionService(ax).fetchDecoratorViews()).map((v) => v.source)).toEqual([
            { id: 'release-tracker', name: 'Release tracker', builtIn: false },
            { id: 'deployment', name: 'Deployments', builtIn: true },
            { id: 'nameless', name: 'nameless', builtIn: false },
        ]);
        expect(requests[0].headers.get('authorization')).toBe('test');
    });
    it('rejects a failed decorator view request', async () => {
        server.use(http.get('/api/calm/extensions', () => new HttpResponse(null, { status: 503 })));
        await expect(new ExtensionService(ax).fetchDecoratorViews()).rejects.toThrow('Error fetching decorator views:');
    });
    it('shares one registry request between extensions and decorator views', async () => {
        server.use(http.get('/api/calm/extensions', () => HttpResponse.json({ values: [entry('test')] })));
        const service = new ExtensionService(ax);
        await Promise.all([service.fetchExtensions(), service.fetchDecoratorViews(), service.fetchExtensions()]);
        expect(requests).toHaveLength(1);
    });
    it('retries the registry after a failure', async () => {
        server.use(
            http.get('/api/calm/extensions', () => new HttpResponse(null, { status: 500 }), { once: true }),
            http.get('/api/calm/extensions', () => HttpResponse.json({ values: [entry('test')] })),
        );
        const service = new ExtensionService(ax);
        await expect(service.fetchExtensions()).rejects.toThrow();
        expect(await service.fetchExtensions()).toEqual([entry('test')]);
    });
    it('sends context through the proxy with auth', async () => {
        server.use(http.get('/api/calm/extensions/test/api/summary/a%20b', () => HttpResponse.json({ hubApi: 0, blocks: [] })));
        expect(
            await new ExtensionService(ax).call('test', route, { namespace: 'a b', resource: 'architectures/1', version: '1', selectedElement: 'node' })
        ).toEqual({ hubApi: 0, blocks: [] });
        expect(Object.fromEntries(new URL(requests[0].url).searchParams)).toEqual({ namespace: 'a b', resource: 'architectures/1', version: '1', selectedElement: 'node' });
        expect(requests[0].headers.get('authorization')).toBe('test');
    });
    it('sends write context in the body', async () => {
        server.use(http.post('/api/calm/extensions/test/api/summary/ns', () => new HttpResponse(null, { status: 204 })));
        await new ExtensionService(ax).call('test', { ...route, method: 'POST', readOnly: false }, { namespace: 'ns' });
        expect(await requests[0].json()).toEqual({ namespace: 'ns' });
    });
    it('rejects proxy failures', async () => {
        server.use(http.get('*', () => new HttpResponse(null, { status: 502 })));
        await expect(new ExtensionService(ax).call('test', route, { namespace: 'ns' })).rejects.toThrow();
    });
    it('keeps the title and detail of a problem reply', async () => {
        server.use(http.get('*', () => HttpResponse.json({ type: 'about:blank', title: 'No C4 mapping', detail: 'Add one to the namespace', status: 422 }, { status: 422 })));
        await expect(new ExtensionService(ax).call('test', route, { namespace: 'ns' }))
            .rejects.toMatchObject({ problem: { title: 'No C4 mapping', detail: 'Add one to the namespace' } });
    });
    it('shows the error message of a refusal by Hub', async () => {
        server.use(http.get('*', () => HttpResponse.json({ error: 'The document is too large for this extension' }, { status: 413 })));
        await expect(new ExtensionService(ax).call('test', route, { namespace: 'ns' }))
            .rejects.toMatchObject({ problem: { title: 'The document is too large for this extension' } });
    });
    it('reads the notation of a lens, and the core notation once', async () => {
        server.use(http.get('/api/calm/extensions/c%204/lenses/a%2Fb/notation', () => HttpResponse.json({ shapes: {} })));
        server.use(http.get('/api/calm/extensions/notations/core', () => HttpResponse.json({ markers: {} }), { once: true }));
        const service = new ExtensionService(ax);
        expect(await service.fetchLensNotation('c 4', 'a/b')).toEqual({ shapes: {} });
        expect(await service.fetchCoreNotation()).toEqual({ markers: {} });
        expect(await service.fetchCoreNotation()).toEqual({ markers: {} });
    });
    it('reads the caller menu of an extension once, keeps only string ids, and tries again after a failure', async () => {
        const extension = withCallerScreen(fakeExtension(1, []), 'Admin');
        server.use(http.get('/api/calm/extensions/ext-1/api/menu', () => new HttpResponse(null, { status: 503 }), { once: true }));
        const service = new ExtensionService(ax);
        const changes = vi.fn();
        service.subscribeCallerMenus(changes);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        service.requestCallerMenus([extension]);
        service.requestCallerMenus([extension]);
        await vi.waitFor(() => expect(requests).toHaveLength(1));
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(service.callerMenus().has('ext-1')).toBe(false);
        expect(service.callerMenuFailures().has('ext-1')).toBe(true);
        server.use(http.get('/api/calm/extensions/ext-1/api/menu', () => HttpResponse.json({ screens: ['admin', 7, null, 'other'], chats: ['ask', false] })));
        service.requestCallerMenus([extension]);
        await vi.waitFor(() => expect(service.callerMenus().has('ext-1')).toBe(true));
        expect(service.callerMenus().get('ext-1')).toEqual({ screens: new Set(['admin', 'other']), chats: new Set(['ask']) });
        expect(service.callerMenuFailures().has('ext-1')).toBe(false);
        service.requestCallerMenus([extension]);
        expect(requests).toHaveLength(2);
    });
    it('reads no caller menu for an extension without a menu route, and empty sets for a reply with no lists', async () => {
        const service = new ExtensionService(ax);
        server.use(http.get('/api/calm/extensions/ext-2/api/menu', () => HttpResponse.json({ screens: 'admin' })));
        service.requestCallerMenus([fakeExtension(1), withCallerScreen(fakeExtension(2, []), 'Admin')]);
        await vi.waitFor(() => expect(service.callerMenus().get('ext-2')).toEqual({ screens: new Set(), chats: new Set() }));
        expect(service.callerMenus().has('ext-1')).toBe(false);
        expect(requests).toHaveLength(1);
    });
    it('keeps registry and proxy failures out of the global error pages', async () => {
        server.use(
            http.get('/api/calm/extensions', () => new HttpResponse(null, { status: 503 })),
            http.get('*', () => new HttpResponse(null, { status: 401 })),
        );
        const service = new ExtensionService();
        await expect(service.fetchDecoratorViews()).rejects.toThrow();
        await expect(service.fetchExtensions()).rejects.toThrow();
        await expect(service.call('test', route, { namespace: 'ns' })).rejects.toThrow();
        await expect(service.search('test', 'records', 'q')).rejects.toThrow();
        expect(migrationStore.getMigrationError()).toBeNull();
        expect(authStore.getAuthError()).toBeNull();
    });
    it('opens the sign-in prompt on a registry 401, which is a Hub call', async () => {
        server.use(http.get('/api/calm/extensions', () => new HttpResponse(null, { status: 401 })));
        await expect(new ExtensionService(ax).fetchExtensions()).rejects.toMatchObject({ signedOut: true });
        expect(authStore.getAuthError()).toBe(401);
        authStore.setAuthError(null);
    });
    it('does not mark another registry failure as signed out', async () => {
        server.use(http.get('/api/calm/extensions', () => new HttpResponse(null, { status: 403 })));
        await expect(new ExtensionService(ax).fetchExtensions()).rejects.toMatchObject({ signedOut: false });
        expect(authStore.getAuthError()).toBeNull();
    });
    it('drops registry entries of an unsupported contract from extensions and decorator views alike', async () => {
        const view = { id: 'risk', match: { type: 'risk' }, label: 'Risk' };
        server.use(http.get('/api/calm/extensions', () => HttpResponse.json({ values: [
            entry('now', views(view)),
            entry('future', { hubApi: 1, ...views({ ...view, id: 'future-risk' }) }),
            null,
        ] })));
        const service = new ExtensionService(ax);
        expect((await service.fetchExtensions()).map((e) => e.id)).toEqual(['now']);
        expect((await service.fetchDecoratorViews()).map((v) => v.id)).toEqual(['risk']);
    });
    it('drops a malformed registry entry, so a page does not read a missing field', async () => {
        const wizard = { id: 'w', title: 'W', target: 'none', state: 's', route: 'r', steps: [] };
        const route = { id: 'r', method: 'GET', path: '/x', scope: 'read', readOnly: true };
        server.use(http.get('/api/calm/extensions', () => HttpResponse.json({ values: [
            entry('good'), entry('good-views', views({ id: 'risk' })),
            entry('good-screen', { routes: [route], contributes: { screen: [{ id: 's', title: 'S', route: 'r' }], future: 'kept' } }),
            { hubApi: 0, routes: [], contributes: {} }, entry('numeric', { id: 7 }),
            entry('no-routes', { routes: undefined }), entry('object-routes', { routes: {} }),
            entry('no-contributes', { contributes: undefined }), entry('list-contributes', { contributes: [] }),
            entry('null-contributes', { contributes: null }), 'scanner', [],
            entry('null-route', { routes: [null] }), entry('route-no-path', { routes: [{ id: 'r', method: 'GET' }] }),
            entry('object-screen', { contributes: { screen: { id: 's' } } }),
            entry('null-action', { contributes: { action: [null] } }),
            entry('tab-no-title', { contributes: { 'designer-tab': [{ id: 't', route: 'r' }] } }),
            entry('good-lens', { contributes: { 'diagram-lens': [{ id: 'l', title: 'L', route: 'r', notation: 'n.json', params: {} }] } }),
            entry('lens-no-notation', { contributes: { 'diagram-lens': [{ id: 'l', title: 'L', route: 'r' }] } }),
            entry('lens-list-params', { contributes: { 'diagram-lens': [{ id: 'l', title: 'L', route: 'r', notation: 'n.json', params: [] }] } }),
            entry('good-search', { contributes: { 'search-provider': [{ id: 's', title: 'S', route: 'r' }] } }),
            entry('search-no-title', { contributes: { 'search-provider': [{ id: 's', route: 'r' }] } }),
            entry('good-wizard', { contributes: { wizard: [{ ...wizard, steps: [{ id: 'a', title: 'A', fields: [] }, { id: 'b', title: 'B', forms: ['f'] }] }] } }),
            entry('wizard-no-state', { contributes: { wizard: [{ ...wizard, state: undefined }] } }),
            entry('wizard-step-no-fields', { contributes: { wizard: [{ ...wizard, steps: [{ id: 'a', title: 'A' }] }] } }),
            entry('wizard-bad-forms', { contributes: { wizard: [{ ...wizard, steps: [{ id: 'a', title: 'A', forms: [1] }] }] } }),
        ] })));
        const service = new ExtensionService(ax);
        expect((await service.fetchExtensions()).map((e) => e.id)).toEqual(['good', 'good-views', 'good-screen', 'good-lens', 'good-search', 'good-wizard']);
        expect((await service.fetchDecoratorViews()).map((v) => v.id)).toEqual(['risk']);
    });
    it('keeps a logo, and drops only a malformed logo, not its extension', async () => {
        server.use(http.get('/api/calm/extensions', () => HttpResponse.json({
            values: [
                entry('both', { logo: { light: 'logo.svg', dark: 'logo-dark.png' } }),
                entry('light', { logo: { light: 'logo.svg' } }),
                entry('no-light', { logo: { dark: 'logo.svg' } }),
                entry('bad-dark', { logo: { light: 'logo.svg', dark: 7 } }),
                entry('not-object', { logo: 'https://images.example.com/logo.svg' }),
            ],
        })));
        const extensions = await new ExtensionService(ax).fetchExtensions();
        expect(extensions.map((e) => [e.id, e.logo])).toEqual([
            ['both', { light: 'logo.svg', dark: 'logo-dark.png' }],
            ['light', { light: 'logo.svg' }],
            ['no-light', undefined],
            ['bad-dark', undefined],
            ['not-object', undefined],
        ]);
    });

    it('logs one warning for each dropped registry entry, with its id if it has one', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        server.use(http.get('/api/calm/extensions', () => HttpResponse.json({ values: [entry('good'), entry('bad', { routes: {} }), null] })));
        expect((await new ExtensionService(ax).fetchExtensions()).map((e) => e.id)).toEqual(['good']);
        expect(warn.mock.calls).toEqual([
            ['%s', 'Dropped extension registry entry: bad'],
            ['%s', 'Dropped an extension registry entry with no id'],
        ]);
        warn.mockRestore();
    });
    it('skips a decorator-views value that is not a list, and keeps the other views', async () => {
        server.use(http.get('/api/calm/extensions', () => HttpResponse.json({ values: [
            entry('object', { contributes: { 'decorator-views': { id: 'risk' } } }),
            entry('text', { contributes: { 'decorator-views': 'risk' } }),
            entry('null', { contributes: { 'decorator-views': null } }),
            entry('good', views({ id: 'audit' })),
        ] })));
        expect((await new ExtensionService(ax).fetchDecoratorViews()).map((v) => v.id)).toEqual(['audit']);
    });
    it('searches with a provider through its Hub endpoint, with the query and the cursor', async () => {
        const page = { results: [{ id: 'a', title: 'Payments', summary: 'S', namespace: 'finos', link: { href: 'https://example.org' } }], next: 'p2' };
        server.use(http.get('/api/calm/extensions/release%2Ftracker/search/records', () => HttpResponse.json(page)));
        expect(await new ExtensionService(ax).search('release/tracker', 'records', 'pay ments', 'p1')).toEqual(page);
        expect(Object.fromEntries(new URL(requests[0].url).searchParams)).toEqual({ q: 'pay ments', cursor: 'p1' });
        expect(requests[0].headers.get('authorization')).toBe('test');

        requests.length = 0;
        await new ExtensionService(ax).search('release/tracker', 'records', 'pay');
        expect(Object.fromEntries(new URL(requests[0].url).searchParams)).toEqual({ q: 'pay' });
    });
    it.each([
        ['a reply with no results list', { next: 'x' }],
        ['a result with no title', { results: [{ id: 'a' }] }],
        ['a result that is not an object', { results: ['a'] }],
        ['a link that is not an object', { results: [{ id: 'a', title: 'T', link: 'https://example.org' }] }],
        ['a cursor that is not text', { results: [], next: 2 }],
    ])('rejects %s', async (_name, reply) => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        server.use(http.get('/api/calm/extensions/x/search/y', () => HttpResponse.json(reply)));
        await expect(new ExtensionService(ax).search('x', 'y', 'q')).rejects.toMatchObject({ timedOut: false });
    });
    it('reports a search that timed out apart from one that failed', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        server.use(http.get('/api/calm/extensions/x/search/y', () => HttpResponse.json({ error: 'The extension did not reply in time' }, { status: 504 }), { once: true }));
        await expect(new ExtensionService(ax).search('x', 'y', 'q')).rejects.toMatchObject({ timedOut: true });
        server.use(http.get('/api/calm/extensions/x/search/y', () => HttpResponse.json({ error: 'The search provider failed' }, { status: 502 }), { once: true }));
        await expect(new ExtensionService(ax).search('x', 'y', 'q')).rejects.toMatchObject({ timedOut: false });
    });
    it('rejects missing route context', () => {
        expect(() => extensionRequest('test', route, {})).toThrow('Missing extension context');
    });
    // Some JSON parsers refuse a lone surrogate, so the shared list has none.
    it.each([...PATH_VALUES.refused, ...PATH_VALUES.lookAlikes.map((c) => `a${c}b`), '\ud800', 'a\udc00b'])('rejects the invalid path value %j', (value) => {
        expect(() => extensionRequest('test', route, { namespace: value })).toThrow(`Invalid extension context: namespace`);
    });
    it('rejects the delete control character in a path value', () => {
        expect(() => extensionRequest('test', route, { namespace: 'a\u007fb' })).toThrow('Invalid extension context: namespace');
    });
    it.each(PATH_VALUES.accepted)('accepts the path value %j', (value) => {
        expect(extensionRequest('test', route, { namespace: value }).url).toBe(`/api/calm/extensions/test/api/summary/${encodeURIComponent(value)}`);
    });
    it.each(['a\nb', 'a\tb', 'a\u007fb', '\ud800'])('rejects a context value for the query with %j', (value) => {
        expect(() => extensionRequest('test', route, { namespace: 'ns', selectedElement: value })).toThrow('Invalid extension context: selectedElement');
    });
    it('treats a path value with a slash as invalid, and keeps it in the query', () => {
        const typed = { ...route, path: '/releases/{resourceType}/{resourceId}' };
        const context = { resource: 'architectures/1', resourceType: 'architectures', resourceId: '1' };
        expect(extensionRequest('test', typed, context)).toEqual({
            url: '/api/calm/extensions/test/api/releases/architectures/1',
            params: context,
        });
        expect(() => extensionRequest('test', { ...route, path: '/releases/{resource}' }, context)).toThrow('Invalid extension context: resource');
        expect(() => extensionRequest('test', typed, { ...context, resourceId: 'a/b' })).toThrow('Invalid extension context: resourceId');
    });
    it('rejects traversal paths', () => {
        expect(() => extensionRequest('test', { ...route, path: '/../x' }, {})).toThrow('Invalid extension route');
    });
    it('measures the request line as the browser sends it, with the path, the query and its own encoding', () => {
        const service = new ExtensionService(ax);
        // `GET /api/calm/extensions/test/api/summary/ns?namespace=ns&q=<q> HTTP/1.1`
        const room = MAX_REQUEST_LINE - 'GET /api/calm/extensions/test/api/summary/ns?namespace=ns&q= HTTP/1.1'.length;
        const fits = (q: string) => service.fitsRequestLine('test', route, { namespace: 'ns', q });
        expect(fits('a'.repeat(room))).toBe(true);
        expect(fits('a'.repeat(room + 1))).toBe(false);
        // axios leaves ' as it is, and the browser sends it as %27.
        expect(fits(`${'a'.repeat(room - 3)}'`)).toBe(true);
        expect(fits(`${'a'.repeat(room - 1)}'`)).toBe(false);
        // A call that is not valid fits here, and `call` refuses it.
        expect(service.fitsRequestLine('test', route, {})).toBe(true);
    });
});

describe('form submissions', () => {
    const body = { submission: '0b0e7c1e-6a1d-4a43-9d6c-2b0a8f8d1a10', context: { namespace: 'finos' }, input: { note: 'a' } };
    const sent = { 'calm-extension-dispatch': 'sent' };
    const notSent = { 'calm-extension-dispatch': 'not-sent' };

    it.each([
        ['a 2xx', 201, sent, { message: 'Review 12 opened.' }, { kind: 'success', message: 'Review 12 opened.' }],
        ['a 2xx with a next link', 200, sent, { next: { label: 'Open', href: 'https://example.org' } }, { kind: 'success', next: { label: 'Open', href: 'https://example.org' } }],
        ['Hub busy before it sent the call', 503, notSent, { error: 'The extension is busy' }, { kind: 'failed', sent: false, message: 'The extension is busy' }],
        // A backend can copy the body of a Hub refusal. Only the header, which Hub sets, says that Hub did not send it.
        ['a backend 503 with the body of a Hub refusal', 503, sent, { error: 'The extension is busy' }, { kind: 'unknown' }],
        ['a backend timeout', 504, { 'calm-extension-dispatch': 'unknown' }, { error: 'The extension did not reply in time' }, { kind: 'unknown' }],
        ['a 5xx from a proxy in front of Hub', 502, {}, '<html>Bad gateway</html>', { kind: 'unknown' }],
        // A 4xx without the header did not come through Hub's dispatch, so the backend did not see it.
        ['a 4xx from a proxy in front of Hub', 413, {}, '', { kind: 'failed', sent: false }],
        ['a backend refusal', 409, sent, { title: 'A review is already open', detail: 'Review 11 is open.' }, { kind: 'failed', sent: true, message: 'A review is already open Review 11 is open.' }],
        ['a field error', 422, notSent, { error: 'Check the form', fields: { note: 'Enter a value.', bad: 7 } }, { kind: 'failed', sent: false, message: 'Check the form', fields: { note: 'Enter a value.' } }],
    ])('reads %s', (_name, status, headers, data, outcome) => {
        expect(formOutcome(status, (headers as Record<string, string>)['calm-extension-dispatch'], data)).toEqual(outcome);
    });

    it('passes on a proposal in a success reply for the form to check', () => {
        const proposal = { label: 'Imported', resourceType: 'architectures', document: {} };
        expect(formOutcome(201, 'sent', { message: 'Done', proposal })).toEqual({ kind: 'success', message: 'Done', proposal });
    });

    it('posts the submission to the form endpoint of Hub', async () => {
        server.use(http.post('/api/calm/extensions/release%20tracker/forms/request-review', () => HttpResponse.json({ message: 'Done' }, { status: 201, headers: sent })));
        expect(await new ExtensionService(ax).submitForm('release tracker', 'request-review', body)).toEqual({ kind: 'success', message: 'Done' });
        expect(await requests[0].json()).toEqual(body);
    });

    it('reports an unknown outcome when no reply comes back', async () => {
        server.use(http.post('/api/calm/extensions/test/forms/f', () => HttpResponse.error()));
        expect(await new ExtensionService(ax).submitForm('test', 'f', body)).toEqual({ kind: 'unknown' });
    });

    it('does not send a submission that it cannot sign', async () => {
        vi.mocked(getAuthHeaders).mockRejectedValueOnce(new Error('expired'));
        expect(await new ExtensionService(ax).submitForm('test', 'f', body)).toEqual({
            kind: 'failed',
            sent: false,
            message: 'Sign in again, then send the form.',
        });
        expect(requests).toHaveLength(0);
    });

    it('does not open the global sign-in or outage page', async () => {
        server.use(http.post('/api/calm/extensions/test/forms/f', () => HttpResponse.text('Down for maintenance', { status: 503, headers: notSent })));
        const migration = vi.spyOn(migrationStore, 'setMigrationError');
        const auth = vi.spyOn(authStore, 'setAuthError');
        expect(await new ExtensionService(ax).submitForm('test', 'f', body)).toEqual({ kind: 'failed', sent: false });
        expect(migration).not.toHaveBeenCalled();
        expect(auth).not.toHaveBeenCalled();
    });
});

describe('ExtensionService chat', () => {
    const chat = { extension: 'knowledge', contribution: 'atlas' };
    it('reads the chat that the operator chose from the one registry request', async () => {
        server.use(http.get('/api/calm/extensions', () => HttpResponse.json({ values: [entry('knowledge')], chat })));
        const service = new ExtensionService(ax);
        expect(await service.fetchChatProvider()).toBeUndefined();
        await service.fetchExtensions();
        expect(await service.fetchChatProvider()).toEqual(chat);
        expect(requests).toHaveLength(1);
    });
    it.each([{ extension: 'knowledge' }, 'knowledge', { extension: 1, contribution: 'atlas' }])('ignores a chat value that is not an entry: %j', async (value) => {
        server.use(http.get('/api/calm/extensions', () => HttpResponse.json({ values: [entry('knowledge')], chat: value })));
        const service = new ExtensionService(ax);
        await service.fetchExtensions();
        expect(await service.fetchChatProvider()).toBeUndefined();
    });
    it('refuses a successful reply that is not an event stream', async () => {
        const fetchFn = vi.fn().mockResolvedValue(new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
        const sent = new ExtensionService(ax, fetchFn).sendChatMessage('knowledge', 'atlas', { conversationId: 'c', messageId: 'm', messages: [] }, vi.fn());
        await expect(sent).rejects.toEqual(new ChatCallError('The chat provider sent a reply that CALM Hub cannot show', 200));
    });
    it.each([
        [{ error: 'The chat message needs 1 to 100 messages' }, 'The chat message needs 1 to 100 messages'],
        [{ message: 'Slow down' }, 'Slow down'],
        [{ title: 'Too many questions', detail: 'Wait a minute' }, 'Wait a minute'],
    ])('shows the message of a refusal %j', async (body, message) => {
        const fetchFn = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status: 429, headers: { 'Content-Type': 'application/json' } }));
        const sent = new ExtensionService(ax, fetchFn).sendChatMessage('knowledge', 'atlas', { conversationId: 'c', messageId: 'm', messages: [] }, vi.fn());
        await expect(sent).rejects.toEqual(new ChatCallError(message, 429));
    });
    it('names a network failure', async () => {
        const fetchFn = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
        const sent = new ExtensionService(ax, fetchFn).sendChatMessage('knowledge', 'atlas', { conversationId: 'c', messageId: 'm', messages: [] }, vi.fn());
        await expect(sent).rejects.toThrow('CALM Hub could not be reached');
    });
});

describe('readEventStream', () => {
    const streamOf = (...chunks: string[]) =>
        new ReadableStream<Uint8Array>({
            start(controller) {
                for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
                controller.close();
            },
        });
    const read = async (...chunks: string[]) => {
        const events: { name: string; data: string }[] = [];
        await readEventStream(streamOf(...chunks), (event) => events.push(event));
        return events;
    };

    it('joins data lines, names an unnamed event message, and skips comments', async () => {
        expect(await read(': heartbeat\n\nevent: delta\ndata: {"text":\ndata: "a"}\n\ndata: plain\n\n')).toEqual([
            { name: 'delta', data: '{"text":\n"a"}' },
            { name: 'message', data: 'plain' },
        ]);
    });
    it('reads an event that a chunk splits, also between CR and LF and inside a character', async () => {
        const bytes = new TextEncoder().encode('event: delta\r\ndata: {"text":"\u00e9"}\r\n\r\n');
        const at = bytes.indexOf(0xa9);
        const events: { name: string; data: string }[] = [];
        const stream = new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(bytes.slice(0, 13));
                controller.enqueue(bytes.slice(13, at));
                controller.enqueue(bytes.slice(at));
                controller.close();
            },
        });
        await readEventStream(stream, (event) => events.push(event));
        expect(events).toEqual([{ name: 'delta', data: '{"text":"\u00e9"}' }]);
    });
    it('drops a last event with no blank line after it', async () => {
        expect(await read('event: done\ndata: {}\n\nevent: delta\ndata: {"text":"cut"}')).toEqual([{ name: 'done', data: '{}' }]);
    });
});

describe('wizards', () => {
    const body = { submission: '0b0e7c1e-6a1d-4a43-9d6c-2b0a8f8d1a10', context: { namespace: 'finos' }, input: { team: 'a' } };

    it('saves a step through the wizard step endpoint of Hub and reads the outcome as for a form', async () => {
        server.use(http.post('/api/calm/extensions/release%20tracker/wizards/onboard/steps/owner', () => HttpResponse.json({ message: 'Done' }, { headers: { 'calm-extension-dispatch': 'sent' } })));
        expect(await new ExtensionService(ax).saveWizardStep('release tracker', 'onboard', 'owner', body)).toEqual({ kind: 'success', message: 'Done' });
        expect(await requests[0].json()).toEqual(body);
        server.use(http.post('/api/calm/extensions/test/wizards/w/steps/s', () => HttpResponse.error()));
        expect(await new ExtensionService(ax).saveWizardStep('test', 'w', 's', body)).toEqual({ kind: 'unknown' });
    });

    it('reads the state for the target in the query', async () => {
        server.use(http.get('/api/calm/extensions/test/wizards/onboard/state', () => HttpResponse.json({ steps: { owner: { status: 'done', values: { team: 'a' } } }, current: 'risk' })));
        expect(await new ExtensionService(ax).fetchWizardState('test', 'onboard', { namespace: 'finos', version: '1.0.0' })).toEqual({
            steps: { owner: { status: 'done', values: { team: 'a' } } },
            current: 'risk',
        });
        expect(Object.fromEntries(new URL(requests[0].url).searchParams)).toEqual({ namespace: 'finos', version: '1.0.0' });
    });

    it('rejects a state that it cannot read, or a failed read', async () => {
        const path = '/api/calm/extensions/test/wizards/onboard/state';
        server.use(
            http.get(path, () => HttpResponse.json([]), { once: true }),
            http.get(path, () => HttpResponse.json({ error: 'Bad state' }, { status: 502 }), { once: true }),
        );
        const service = new ExtensionService(ax);
        await expect(service.fetchWizardState('test', 'onboard', {})).rejects.toThrow('Error calling extension');
        await expect(service.fetchWizardState('test', 'onboard', {})).rejects.toMatchObject({ problem: { title: 'Bad state' } });
    });

    it('keeps only the entries of a state that it can read', () => {
        expect(wizardState({ steps: { a: { status: 'todo', message: ' ', values: [] }, b: { status: 'started' }, c: 'done', d: { status: 'blocked', message: 'Wait' } }, current: 1 }))
            .toEqual({ steps: { a: { status: 'todo' }, d: { status: 'blocked', message: 'Wait' } } });
        expect(wizardState({})).toEqual({ steps: {} });
        expect(() => wizardState({ steps: [] })).toThrow();
    });
});

describe('proposals', () => {
    const proposal = { label: 'Imported', resourceType: 'architectures' as const, document: { nodes: [] } };
    const save = { namespace: 'users.alice', name: 'payments', version: '1.0.0', title: 'Payments', description: '', document: {}, proposedTarget: null };

    it('checks a proposal with Hub and reads the result', async () => {
        server.use(http.post('/api/calm/extensions/importer/proposals/check', () =>
            HttpResponse.json({ valid: false, errors: [{ location: '/nodes', error: 'must be an array' }, { bad: 1 }], moreErrors: 4 })));
        expect(await new ExtensionService(ax).checkProposal('importer', proposal)).toEqual({
            valid: false,
            errors: [{ location: '/nodes', error: 'must be an array' }],
            moreErrors: 4,
        });
        expect(await requests[0].json()).toEqual(proposal);
    });

    it('rejects a check reply that is not a check', async () => {
        server.use(http.post('/api/calm/extensions/importer/proposals/check', () => HttpResponse.json({ ok: true })));
        await expect(new ExtensionService(ax).checkProposal('importer', proposal)).rejects.toBeInstanceOf(ExtensionCallError);
    });

    it.each([
        ['a save', 201, null, { kind: 'saved' }],
        ['a refused grant', 403, { error: 'You cannot write to namespace finos' }, { kind: 'failed', status: 403, message: 'You cannot write to namespace finos' }],
        ['a release that exists', 409, 'Version 1.0.0 already exists', { kind: 'failed', status: 409, message: 'Version 1.0.0 already exists' }],
        ['a schema refusal', 422, { valid: false, errors: [], moreErrors: 0 }, { kind: 'failed', status: 422, check: { valid: false, errors: [], moreErrors: 0 } }],
        ['a server failure', 502, null, { kind: 'unknown' }],
        ['a Hub that cannot write', 501, { error: 'Not supported' }, { kind: 'failed', status: 501, message: 'Not supported' }],
    ])('reads %s', async (_name, status, data, outcome) => {
        server.use(http.post('/api/calm/extensions/importer/proposals/save', () =>
            typeof data === 'string' ? HttpResponse.text(data, { status }) : HttpResponse.json(data, { status })));
        expect(await new ExtensionService(ax).saveProposal('importer', save)).toEqual(outcome);
    });

    it('reports an unknown outcome when no reply comes back, and sends nothing it cannot sign', async () => {
        server.use(http.post('/api/calm/extensions/importer/proposals/save', () => HttpResponse.error()));
        expect(await new ExtensionService(ax).saveProposal('importer', save)).toEqual({ kind: 'unknown' });
        vi.mocked(getAuthHeaders).mockRejectedValueOnce(new Error('expired'));
        expect(await new ExtensionService(ax).saveProposal('importer', save)).toEqual({ kind: 'failed', message: 'Sign in again, then save.' });
        expect(requests).toHaveLength(1);
    });
});
