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
        data: { suggestions: ['help', 'Which services do I own?', 'What does api-gateway do?', 'What does ledger do?'] } });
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
    const gateway = { 'unique-id': 'gateway', 'node-type': 'service', name: 'Gateway', description: 'In front' };
    const owned = { 'unique-id': 'settlement-engine', 'node-type': 'service', name: 'settlement-engine', description: 'Already here' };
    const context = { namespace: 'finos', resourceType: 'architectures', resourceId: 'payments', version: '1.0.0',
        document: { nodes: [gateway, owned], relationships: [] } };

    const received = events(await (await backend.request('POST', '/chat', question('Propose my services', context))).text());

    const proposal = received.find((e) => e.event === 'proposal').data;
    assert.deepEqual(proposal.target, { namespace: 'finos', id: 'payments', baseVersion: '1.0.0' });
    // It keeps the shared nodes, and adds only the owned services that the architecture does not have.
    assert.deepEqual(proposal.document.nodes.map((n) => n['unique-id']), ['gateway', 'settlement-engine', 'settlement-reports']);
    assert.equal(proposal.document.nodes[1].description, 'Already here');
    assert.deepEqual(received.at(-1), { event: 'done', data: {} });

    const plain = events(await (await backend.request('POST', '/chat', question('What do I own?'))).text());
    assert.equal(plain.some((e) => e.event === 'proposal'), false);
});

test('chat changes the shared architecture with a fixed command, and refuses one that it cannot apply', async (t) => {
    const backend = await startBackend(new URL('./server.mjs', import.meta.url), 'example-services');
    t.after(backend.stop);
    const node = (id, type = 'service') => ({ 'unique-id': id, 'node-type': type, name: id === 'order-service' ? 'Order Service' : id, description: id });
    const link = (id, from, to) => ({ 'unique-id': id, 'relationship-type': { connects: { source: { node: from }, destination: { node: to } } } });
    const document = { nodes: [node('order-service'), node('db', 'database')], relationships: [link('order-to-db', 'order-service', 'db')] };
    const context = { namespace: 'finos', resourceType: 'architectures', resourceId: 'payments', version: '1.0.0', document };
    const ask = async (text, shared = context) => {
        const received = events(await (await backend.request('POST', '/chat', question(text, shared))).text());
        return { text: received.filter((e) => e.event === 'delta').map((e) => e.data.text).join(''),
            proposal: received.find((e) => e.event === 'proposal')?.data };
    };

    const added = await ask('add node trade-service');
    assert.equal(added.text, 'Added the service node trade-service.');
    assert.equal(added.proposal.label, 'Add node trade-service');
    assert.deepEqual(added.proposal.target, { namespace: 'finos', id: 'payments', baseVersion: '1.0.0' });
    assert.deepEqual(added.proposal.document.nodes.at(-1), { 'unique-id': 'trade-service', 'node-type': 'service', name: 'trade-service', description: 'Added in the chat' });
    assert.equal((await ask('add node cache database')).proposal.document.nodes.at(-1)['node-type'], 'database');

    // A node is named by its unique-id or by its name in quotes.
    const connected = await ask('connect "Order Service" to db');
    assert.equal(connected.text, 'order-service already connects to db. ' + (await ask('help')).text);
    const back = (await ask('connect db to order-service')).proposal.document.relationships.at(-1);
    assert.deepEqual(back, { 'unique-id': 'db-to-order-service', description: 'db connects to order-service',
        'relationship-type': { connects: { source: { node: 'db' }, destination: { node: 'order-service' } } } });

    const disconnected = await ask('disconnect order-service from db');
    assert.equal(disconnected.text, 'Disconnected order-service from db.');
    assert.deepEqual(disconnected.proposal.document.relationships, []);

    const removed = await ask('remove node db');
    assert.equal(removed.text, 'Removed the node db and 1 relationship(s) with it.');
    assert.deepEqual(removed.proposal.document, { ...document, $schema: 'https://calm.finos.org/release/1.2/meta/calm.json',
        nodes: [document.nodes[0]], relationships: [] });

    // Only a relationship with the node at an end goes, not one that has the same text somewhere else.
    const viaInterface = { 'unique-id': 'order-to-queue', 'relationship-type': { connects: {
        source: { node: 'order-service', interfaces: ['db'] }, destination: { node: 'queue' } } } };
    const typed = { ...document, nodes: [...document.nodes, node('queue')], relationships: [...document.relationships, viaInterface] };
    assert.deepEqual((await ask('remove node db', { ...context, document: typed })).proposal.document.relationships, [viaInterface]);

    for (const refused of ['add node order-service', 'add node x printer', 'remove node nothing', 'connect db to nothing',
        'disconnect db from order-service', 'connect db order-service']) {
        assert.equal((await ask(refused)).proposal, undefined, refused);
    }
    assert.equal((await ask('add node trade-service', null)).proposal, undefined);
    assert.match((await ask('delete the trade-service')).text, /Send help to see the commands/);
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
