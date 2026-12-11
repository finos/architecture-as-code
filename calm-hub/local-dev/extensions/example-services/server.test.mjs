// Run with: node --test calm-hub/local-dev/extensions/example-services/server.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startBackend } from '../../demo-extensions/backend-harness.mjs';

// The words of a chat reply come at once in the tests.
process.env.CHAT_WORD_DELAY_MS = '1';
const manifest = JSON.parse(readFileSync(new URL('./extension.json', import.meta.url), 'utf8'));

test('refuses a POST that is not JSON, also with no body or no Content-Type', async (t) => {
    const backend = await startBackend(new URL('./server.mjs', import.meta.url), 'example-services');
    t.after(backend.stop);
    const body = '{"hubApi":0,"query":"settlement","limit":10}';

    for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data']) {
        assert.equal((await backend.request('POST', '/search', body, { 'Content-Type': type })).status, 415, type);
        assert.equal((await backend.request('POST', '/search', undefined, { 'Content-Type': type })).status, 415, type);
    }
    const untyped = await backend.request('POST', '/search', Buffer.from(body), { 'Content-Type': undefined });
    assert.equal(untyped.status, 415);

    const json = await backend.request('POST', '/search', body);
    assert.equal(json.status, 200);
    assert.deepEqual((await json.json()).results.map((r) => r.id), ['finos/settlement-engine', 'finos/settlement-reports']);
});

const settlement = {
    id: 'finos/settlement-engine', title: 'settlement-engine', summary: 'A service that alice owns', namespace: 'finos',
    link: { screen: { extension: 'example-services', screen: 'services' } },
};

test('search returns only the services that the caller owns, in the search-provider reply', async (t) => {
    const backend = await startBackend(new URL('./server.mjs', import.meta.url), 'example-services');
    t.after(backend.stop);

    const all = await backend.request('POST', '/search', '{"hubApi":0,"query":"engine","limit":10}');
    assert.equal(all.status, 200);
    assert.deepEqual(await all.json(), { hubApi: 0, results: [settlement] });
    const other = await backend.request('POST', '/search', '{"hubApi":0,"query":"refunds","limit":10}');
    assert.deepEqual(await other.json(), { hubApi: 0, results: [] });
});

test('search pages with the cursor, and reads a cursor that is not a number as the first page', async (t) => {
    const backend = await startBackend(new URL('./server.mjs', import.meta.url), 'example-services');
    t.after(backend.stop);
    const first = await (await backend.request('POST', '/search', '{"hubApi":0,"query":"settlement","limit":1}')).json();
    assert.deepEqual(first.results.map((r) => r.id), ['finos/settlement-engine']);
    assert.equal(first.next, '1');
    const second = await (await backend.request('POST', '/search',
        JSON.stringify({ hubApi: 0, query: 'settlement', limit: 1, cursor: first.next }))).json();
    assert.deepEqual(second.results.map((r) => r.id), ['finos/settlement-reports']);
    assert.equal(second.next, undefined);
    const forged = await (await backend.request('POST', '/search', '{"hubApi":0,"query":"settlement","limit":1,"cursor":"x"}')).json();
    assert.deepEqual(forged.results.map((r) => r.id), ['finos/settlement-engine']);
});

test('every GET route that returns blocks is readOnly', () => {
    const routes = new Map(manifest.routes.map((r) => [r.id, r]));
    for (const { route } of [...manifest.contributes.screen, ...manifest.contributes['designer-tab']]) {
        assert.equal(routes.get(route).method, 'GET', route);
        assert.equal(routes.get(route).readOnly, true, route);
    }
});

test('the chat companion lists the services that the caller owns', async (t) => {
    const backend = await startBackend(new URL('./server.mjs', import.meta.url), 'example-services');
    t.after(backend.stop);
    const reply = await (await backend.request('GET', '/my-services?namespace=finos')).json();
    assert.equal(manifest.contributes.chat[0].companion, 'my-services');
    assert.deepEqual(reply.blocks[1].rows, [['settlement-engine', 'finos'], ['settlement-reports', 'finos']]);
});

const question = (content, context) => JSON.stringify({
    hubApi: 0, conversationId: 'c1', messageId: 'm1', messages: [{ role: 'user', content }], ...(context && { context }),
});

function events(text) {
    return text.split('\n\n').filter(Boolean).map((block) => {
        const lines = Object.fromEntries(block.split('\n').map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 2)]));
        return { event: lines.event, data: JSON.parse(lines.data) };
    });
}

test('chat streams its status, then deltas, then citations, then done', async (t) => {
    const backend = await startBackend(new URL('./server.mjs', import.meta.url), 'example-services');
    t.after(backend.stop);
    const context = { namespace: 'finos', resourceType: 'architectures', resourceId: '1', version: '1.0.0',
        selectedElement: 'api-gateway', document: { nodes: [{}, {}] } };

    const reply = await backend.request('POST', '/chat', question('What do I own?', context));

    assert.equal(reply.status, 200);
    assert.equal(reply.headers.get('content-type'), 'text/event-stream');
    const received = events(await reply.text());
    assert.deepEqual(received.slice(0, 3).map((e) => [e.event, e.data.text]), [
        ['status', 'Looking up the services you own'],
        ['status', 'Reading architectures/1 1.0.0'],
        ['delta', 'You '],
    ]);
    const text = received.filter((e) => e.event === 'delta').map((e) => e.data.text).join('');
    assert.match(text, /^You own 2 service\(s\): settlement-engine, settlement-reports\. You shared architectures\/1 1\.0\.0 in finos, which has 2 node\(s\), with api-gateway selected\./);
    assert.deepEqual(received.filter((e) => e.event === 'citation').map((e) => e.data), [
        { label: '1 1.0.0', hub: { namespace: 'finos', type: 'architectures', id: '1', version: '1.0.0' } },
        { label: 'Services screen', screen: { extension: 'example-services', screen: 'services' } },
        { label: 'CALM documentation', href: 'https://calm.finos.org/' },
    ]);
    assert.deepEqual(received.at(-1), { event: 'done', data: {} });
});

test('chat opens a conversation about the shared resource when the request has no messages', async (t) => {
    const backend = await startBackend(new URL('./server.mjs', import.meta.url), 'example-services');
    t.after(backend.stop);
    const context = { namespace: 'finos', resourceType: 'architectures', resourceId: '1', version: '1.0.0',
        document: { nodes: [{ 'unique-id': 'api-gateway' }, { 'unique-id': 'ledger' }, { 'unique-id': 'web' }] } };

    const reply = await backend.request('POST', '/chat', JSON.stringify({ hubApi: 0, conversationId: 'c1', messageId: 'm1', messages: [], context }));

    const received = events(await reply.text());
    const text = received.filter((e) => e.event === 'delta').map((e) => e.data.text).join('');
    assert.equal(text, 'I have read architectures/1 1.0.0 in finos. It has 3 node(s). Ask me about any of them.');
    assert.deepEqual(received.at(-2), { event: 'suggestions',
        data: { suggestions: ['Which services do I own?', 'What does api-gateway do?', 'What does ledger do?'] } });
    assert.deepEqual(received.at(-1), { event: 'done', data: {} });
});

test('chat names the patterns and standards of a shared namespace from the hubData that Hub sends', async (t) => {
    const backend = await startBackend(new URL('./server.mjs', import.meta.url), 'example-services');
    t.after(backend.stop);
    const hubData = { patterns: [{ namespace: 'finos', id: '3', name: 'Web app', version: '1.0.0', document: {} }], standards: [] };

    const reply = await backend.request('POST', '/chat', JSON.stringify({ hubApi: 0, conversationId: 'c1', messageId: 'm1',
        messages: [], context: { namespace: 'finos' }, hubData }));

    const text = events(await reply.text()).filter((e) => e.event === 'delta').map((e) => e.data.text).join('');
    assert.equal(text, 'I have read the namespace finos. Its patterns: Web app. Its standards: none. Ask me which one fits your design.');
});

test('chat proposes a new version of the shared architecture when the question asks it to propose', async (t) => {
    const backend = await startBackend(new URL('./server.mjs', import.meta.url), 'example-services');
    t.after(backend.stop);
    const context = { namespace: 'finos', resourceType: 'architectures', resourceId: 'payments', version: '1.0.0', document: { nodes: [] } };

    const received = events(await (await backend.request('POST', '/chat', question('Propose my services', context))).text());

    const proposal = received.find((e) => e.event === 'proposal').data;
    assert.deepEqual(proposal.target, { namespace: 'finos', id: 'payments', baseVersion: '1.0.0' });
    assert.deepEqual(proposal.document.nodes.map((n) => n['unique-id']), ['settlement-engine', 'settlement-reports']);
    assert.deepEqual(received.at(-1), { event: 'done', data: {} });

    const plain = events(await (await backend.request('POST', '/chat', question('What do I own?'))).text());
    assert.equal(plain.some((e) => e.event === 'proposal'), false);
});

test('chat ends a question that asks it to fail with no done event', async (t) => {
    const backend = await startBackend(new URL('./server.mjs', import.meta.url), 'example-services');
    t.after(backend.stop);

    const reply = await backend.request('POST', '/chat', question('Please fail'));
    const text = await reply.text().catch(() => '');

    assert.equal(text.includes('event: done'), false);
});

test('the chat entry names a readOnly POST route with no path parameters', () => {
    const routes = new Map(manifest.routes.map((r) => [r.id, r]));
    for (const { route } of manifest.contributes.chat) {
        assert.equal(routes.get(route).method, 'POST', route);
        assert.equal(routes.get(route).readOnly, true, route);
        assert.equal(routes.get(route).path.includes('{'), false, route);
    }
});
