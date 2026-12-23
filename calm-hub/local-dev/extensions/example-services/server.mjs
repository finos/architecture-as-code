// A fixture backend for the example-services extension. It has no dependencies.
// It answers only requests that carry a valid CALM Hub identity assertion, and it never sees the user's token.
import { createServer } from 'node:http';
import { createVerifier } from './identity.mjs';

const PORT = Number(process.env.PORT ?? 8091);
const MAX_BODY_BYTES = 1024 * 1024;
const HUB_URL = process.env.CALM_HUB_URL ?? 'http://localhost:8080';
// The pause between the words of a chat reply. A question that contains "slow" waits longer, so you can try Stop.
const WORD_DELAY_MS = Number(process.env.CHAT_WORD_DELAY_MS ?? 60);
// How long each status of a chat reply shows before the next one or the first word.
const STATUS_DELAY_MS = WORD_DELAY_MS * 15;
const ISSUER = process.env.CALM_HUB_ISSUER ?? HUB_URL;

// Made-up data: the services that each namespace owns, and the owner of each service.
const services = {
    finos: [
        { name: 'settlement-engine', owner: 'alice' },
        { name: 'settlement-reports', owner: 'alice' },
        { name: 'refunds-worker', owner: 'bob' },
    ],
};

const verifyAssertion = createVerifier({
    issuer: ISSUER,
    audience: 'example-services',
    fetchJwks: async () => {
        const res = await fetch(`${HUB_URL}/api/calm/auth/jwks`);
        if (!res.ok) throw new Error(`JWKS request failed with ${res.status}`);
        return res.json();
    },
});

function send(res, status, body) {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
}

async function readBody(req) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) throw new Error('body too large');
        chunks.push(chunk);
    }
    return Buffer.concat(chunks);
}

// A cross-site form can send text/plain, but not JSON. CALM Hub refuses other types too.
function isJson(contentType = '') {
    const type = contentType.split(';')[0].trim().toLowerCase();
    return type === 'application/json' || (type.startsWith('application/') && type.endsWith('+json'));
}

// Hub checked the route's scope for the namespace in the path, and says so in ns. Hub sends ns only for
// a read, write or admin route, and dom only for a domain_* route. Each reply uses only sub and ns, so that it
// holds nothing that the user cannot read.
function handle(req, claims, url, body) {
    const json = () => (body.length ? JSON.parse(body.toString('utf8')) : {});
    const match = url.pathname.match(/^\/namespaces\/([^/]+)\/services$/);
    if (req.method === 'GET' && url.pathname === '/screen') {
        const mine = Object.values(services).flat().filter((s) => s.owner === claims.sub);
        return [200, { hubApi: 0, title: 'Services', blocks: [
            { type: 'markdown', text: `Hello **${claims.sub}**. You own ${mine.length} service(s).` },
            { type: 'table', columns: ['Service'], rows: mine.map((s) => [s.name]) },
        ] }];
    }
    // The companion of the chat: the inspector shows it above the conversation.
    if (req.method === 'GET' && url.pathname === '/my-services') {
        const mine = Object.entries(services).flatMap(([ns, list]) => list.filter((s) => s.owner === claims.sub).map((s) => [s.name, ns]));
        return [200, { hubApi: 0, blocks: [
            { type: 'stats', items: [{ label: 'Services you own', value: mine.length }] },
            { type: 'table', columns: ['Service', 'Namespace'], rows: mine },
        ] }];
    }
    if (match && claims.ns !== match[1]) return [403, { error: 'ns does not match the path' }];
    if (req.method === 'GET' && match) {
        return [200, { services: (services[claims.ns] ?? []).map((s) => s.name) }];
    }
    if (req.method === 'POST' && match) {
        const { name } = json();
        if (typeof name !== 'string' || !name) return [400, { error: 'name is required' }];
        (services[claims.ns] ??= []).push({ name, owner: claims.sub });
        return [201, { name }];
    }
    // The search provider. Its route is authenticated, so Hub checked no namespace: search only the caller's own
    // services. Hub also leaves out a result in a namespace that the caller cannot read. The cursor comes back
    // from the browser, so treat it as untrusted input.
    if (req.method === 'POST' && url.pathname === '/search') {
        const { query = '', limit = 10, cursor = '0' } = json();
        const start = /^\d{1,6}$/.test(cursor) ? Number(cursor) : 0;
        const hits = Object.entries(services).flatMap(([ns, list]) => list
            .filter((s) => s.owner === claims.sub && s.name.includes(String(query).toLowerCase()))
            .map((s) => ({ id: `${ns}/${s.name}`, title: s.name, summary: `A service that ${s.owner} owns`, namespace: ns,
                link: { screen: { extension: 'example-services', screen: 'services' } } })));
        const end = start + Math.min(Number(limit) || 10, 10);
        return [200, { hubApi: 0, results: hits.slice(start, end), ...(end < hits.length ? { next: String(end) } : {}) }];
    }
    return [404, { error: 'not found' }];
}

// A made-up chat: no model, so it shows the hubApi 0 chat contract and nothing else. It answers from the services
// that the caller owns and from the resource or the namespace that the caller shared, if any. Hub checked the caller's
// read access to it, and sent the document of a resource and the hubData of the namespace.
function chatReply(claims, request) {
    // An opening request has no messages and the shared resource: the backend opens the conversation about it.
    if (request.messages.length === 0) return chatOpening(request.context, request.hubData);
    const question = request.messages.at(-1).content;
    const mine = Object.entries(services).flatMap(([ns, list]) =>
        list.filter((s) => s.owner === claims.sub).map((s) => ({ namespace: ns, name: s.name })));
    const words = [`You own ${mine.length} service(s)${mine.length ? `: ${mine.map((s) => s.name).join(', ')}` : ''}.`];
    const citations = [
        { label: 'Services screen', screen: { extension: 'example-services', screen: 'services' } },
        { label: 'CALM documentation', href: 'https://calm.finos.org/' },
    ];
    const { context, hubData } = request;
    const status = ['Looking up the services you own'];
    if (context && !context.resourceType) {
        status.push(`Reading the namespace ${context.namespace}`);
        words.push(`You shared the namespace ${context.namespace}.`, namespaceSummary(hubData));
    } else if (context) {
        status.push(`Reading ${context.resourceType}/${context.resourceId} ${context.version}`);
        const nodes = Array.isArray(context.document?.nodes) ? context.document.nodes.length : 0;
        words.push(`You shared ${context.resourceType}/${context.resourceId} ${context.version} in ${context.namespace},`,
            `which has ${nodes} node(s)${context.selectedElement ? `, with ${context.selectedElement} selected` : ''}.`);
        citations.unshift({ label: `${context.resourceId} ${context.version}`,
            hub: { namespace: context.namespace, type: context.resourceType, id: context.resourceId, version: context.version } });
    } else {
        words.push('Share a resource with your question to ask about it.');
    }
    const command = editCommand(question, context);
    if (command) {
        return { status, text: command.text.split(/(?<= )/), citations, proposal: command.proposal, suggestions: command.suggestions };
    }
    words.push(`You asked: "${question}". This example backend has no model, so it gives the same kind of answer each time.`,
        'Send help to see the commands that change the architecture.');
    const proposal = /propose/i.test(question) ? proposeServices(mine, context) : undefined;
    return { status, text: words.join(' ').split(/(?<= )/), citations, proposal, slow: /slow/i.test(question), fail: /fail/i.test(question) };
}

// The shared architecture with a node for each service that the caller owns and that it does not have yet. Without a
// shared architecture, those nodes alone. The user reviews it and saves it, or Hub applies it when the operator lets it.
function proposeServices(mine, context) {
    const shared = context?.resourceType === 'architectures' ? context : undefined;
    const base = shared?.document ?? {};
    const nodes = Array.isArray(base.nodes) ? base.nodes : [];
    const added = mine
        .filter((s) => !nodes.some((node) => node['unique-id'] === s.name))
        .map((s) => ({ 'unique-id': s.name, 'node-type': 'service', name: s.name, description: `Owned in ${s.namespace}` }));
    return architectureProposal('My services', shared, { ...base, nodes: [...nodes, ...added] });
}

function architectureProposal(label, shared, document) {
    const target = shared && { namespace: shared.namespace, id: shared.resourceId, baseVersion: shared.version };
    return {
        label,
        resourceType: 'architectures',
        ...(target && { target }),
        document: {
            ...document,
            $schema: document.$schema ?? 'https://calm.finos.org/release/1.2/meta/calm.json',
            nodes: document.nodes ?? [],
            relationships: Array.isArray(document.relationships) ? document.relationships : [],
        },
    };
}

const NODE_TYPES = ['actor', 'ecosystem', 'system', 'service', 'database', 'network', 'ldap', 'webclient', 'data-asset'];
const COMMANDS = [
    'add node <id> [type]',
    'remove node <id>',
    'connect <from> to <to>',
    'disconnect <from> from <to>',
];

// Fixed commands that change the shared architecture, so the chat can be tested without a model. A node is named by its
// unique-id or its name, in quotes when it has a space. Returns undefined for a message that is not a command.
function editCommand(question, context) {
    const words = [...question.trim().matchAll(/"([^"]+)"|(\S+)/g)].map((m) => m[1] ?? m[2]);
    const [verb, kind] = words.map((w) => w.toLowerCase());
    const known = verb === 'help' && words.length === 1
        || (verb === 'add' || verb === 'remove') && kind === 'node'
        || verb === 'connect' || verb === 'disconnect';
    if (!known) return undefined;
    const help = `Commands: ${COMMANDS.join('; ')}. Node types: ${NODE_TYPES.join(', ')}.`;
    const fail = (text) => ({ text: `${text} ${help}` });
    if (verb === 'help') return { text: help };

    const shared = context?.resourceType === 'architectures' ? context : undefined;
    if (!shared) return fail('Share an architecture to change it.');
    const base = shared.document ?? {};
    const nodes = Array.isArray(base.nodes) ? base.nodes : [];
    const relationships = Array.isArray(base.relationships) ? base.relationships : [];
    const find = (ref) => nodes.find((node) => [node['unique-id'], node.name].some((v) => String(v).toLowerCase() === ref.toLowerCase()));
    const done = (text, label, document) => ({ text, proposal: architectureProposal(label, shared, { ...base, ...document }) });

    if (verb === 'add' && kind === 'node') {
        const [id, type = 'service'] = words.slice(2);
        if (!id || words.length > 4 || !/^[a-z0-9][a-z0-9-]*$/i.test(id)) return fail('Give the node an id of letters, digits and dashes.');
        if (!NODE_TYPES.includes(type.toLowerCase())) return fail(`${type} is not a node type.`);
        if (find(id)) return fail(`The architecture already has a node ${id}.`);
        const node = { 'unique-id': id, 'node-type': type.toLowerCase(), name: id, description: 'Added in the chat' };
        return done(`Added the ${node['node-type']} node ${id}.`, `Add node ${id}`, { nodes: [...nodes, node] });
    }
    if (verb === 'remove' && kind === 'node') {
        const node = words.length === 3 && find(words[2]);
        if (!node) return fail(`There is no node ${words[2] ?? ''}.`.replace(' .', '.'));
        const id = node['unique-id'];
        const kept = relationships.filter((r) => !mentions(r, id));
        const gone = relationships.length - kept.length;
        return done(`Removed the node ${id} and ${gone} relationship(s) with it.`, `Remove node ${id}`,
            { nodes: nodes.filter((n) => n !== node), relationships: kept });
    }
    const joiner = verb === 'connect' ? 'to' : 'from';
    const at = words.findIndex((w, i) => i > 1 && w.toLowerCase() === joiner);
    if (at < 0 || at !== words.length - 2) return fail(`Write ${verb} <from> ${joiner} <to>.`);
    const [from, to] = [find(words.slice(1, at).join(' ')), find(words[at + 1])];
    if (!from || !to) return fail(`There is no node ${!from ? words.slice(1, at).join(' ') : words[at + 1]}.`);
    const [source, destination] = [from['unique-id'], to['unique-id']];
    const between = (r) => r['relationship-type']?.connects?.source?.node === source && r['relationship-type']?.connects?.destination?.node === destination;
    if (verb === 'connect') {
        if (relationships.some(between)) return fail(`${source} already connects to ${destination}.`);
        let id = `${source}-to-${destination}`;
        for (let n = 2; relationships.some((r) => r['unique-id'] === id); n++) id = `${source}-to-${destination}-${n}`;
        const relationship = { 'unique-id': id, description: `${source} connects to ${destination}`,
            'relationship-type': { connects: { source: { node: source }, destination: { node: destination } } } };
        return done(`Connected ${source} to ${destination} as ${id}.`, `Connect ${source} to ${destination}`,
            { relationships: [...relationships, relationship] });
    }
    if (!relationships.some(between)) return fail(`${source} does not connect to ${destination}.`);
    return done(`Disconnected ${source} from ${destination}.`, `Disconnect ${source} from ${destination}`,
        { relationships: relationships.filter((r) => !between(r)) });
}

// Whether a relationship has the node at one of its ends: connects, interacts, composed-of or deployed-in.
function mentions(relationship, id) {
    const type = relationship['relationship-type'] ?? {};
    const list = (value) => (Array.isArray(value) ? value : []);
    const ends = [
        type.connects?.source?.node,
        type.connects?.destination?.node,
        type.interacts?.actor,
        ...list(type.interacts?.nodes),
        type['composed-of']?.container,
        ...list(type['composed-of']?.nodes),
        type['deployed-in']?.container,
        ...list(type['deployed-in']?.nodes),
    ];
    return ends.includes(id);
}

// Hub sends the patterns and standards of the shared namespace and its parents, as the hubData of the chat route asks.
function namespaceSummary(hubData = {}) {
    const names = (list) => (Array.isArray(list) && list.length ? list.map((item) => item.name ?? item.id).join(', ') : 'none');
    return `Its patterns: ${names(hubData.patterns)}. Its standards: ${names(hubData.standards)}.`;
}

function chatOpening({ namespace, resourceType, resourceId, version, document }, hubData) {
    if (!resourceType) {
        const text = `I have read the namespace ${namespace}. ${namespaceSummary(hubData)} Ask me which one fits your design.`;
        return { text: text.split(/(?<= )/), citations: [], suggestions: ['Which pattern fits a web app?'] };
    }
    const nodes = Array.isArray(document?.nodes) ? document.nodes : [];
    const text = `I have read ${resourceType}/${resourceId} ${version} in ${namespace}. It has ${nodes.length} node(s). Ask me about any of them.`;
    const suggestions = ['help', 'Which services do I own?', ...nodes.slice(0, 2).map((node) => `What does ${node['unique-id']} do?`)];
    return { text: text.split(/(?<= )/), citations: [], suggestions };
}

// Writes the reply as text/event-stream: any status events, delta events, then citation events, any proposal and suggestions, then done. Hub ends the stream for the
// caller when it closes, for example after Stop, and this backend then stops writing.
function streamChat(req, res, claims, body) {
    const request = JSON.parse(body.toString('utf8'));
    console.log(`POST /chat for ${claims.sub} (route ${claims.route}, jti ${claims.jti}, message ${request.messageId})`);
    const reply = chatReply(claims, request);
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
    const event = (name, data) => res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
    const delay = reply.slow ? WORD_DELAY_MS * 10 : WORD_DELAY_MS;
    const status = [...(reply.status ?? [])];
    let index = 0;
    let timer;
    const words = () => (timer = setInterval(() => {
        if (reply.fail && index === 3) {
            clearInterval(timer);
            // Ends the connection with no done event, as a backend that fails part way does.
            return res.destroy();
        }
        if (index < reply.text.length) return event('delta', { text: reply.text[index++] });
        clearInterval(timer);
        reply.citations.forEach((citation) => event('citation', citation));
        if (reply.proposal) event('proposal', reply.proposal);
        if (reply.suggestions) event('suggestions', { suggestions: reply.suggestions });
        event('done', {});
        res.end();
        console.log(`chat ${request.messageId} for ${claims.sub} done after ${index} word(s)`);
    }, delay));
    const next = () => {
        if (status.length === 0) return words();
        event('status', { text: status.shift() });
        timer = setTimeout(next, STATUS_DELAY_MS);
    };
    next();
    res.on('close', () => {
        if (!res.writableFinished) console.log(`chat ${request.messageId} for ${claims.sub} stopped after ${index} word(s)`);
        clearInterval(timer);
    });
}

createServer(async (req, res) => {
    const url = new URL(req.url, 'http://backend');
    let body;
    try {
        body = await readBody(req);
    } catch (e) {
        return send(res, 413, { error: 'request body is too large' });
    }
    // A POST needs a JSON type also with no body: a cross-site form or a bodyless fetch can send one
    // with none. The other methods need a preflight, so for them only a body must be JSON.
    const needsJson = req.method === 'POST' || body.length > 0;
    if (needsJson && !isJson(req.headers['content-type'])) {
        return send(res, 415, { error: 'request must be JSON' });
    }
    let claims;
    try {
        // htp is relative to the backend URL. This backend is at the root of its URL, so htp is req.url.
        claims = await verifyAssertion(req.headers['x-calm-hub-identity'],
            { method: req.method, pathAndQuery: req.url, body });
    } catch (e) {
        console.warn(`rejected ${req.method} ${url.pathname}: ${e.message}`);
        return send(res, 401, { error: 'CALM Hub identity is missing or not valid' });
    }
    if (req.method === 'POST' && url.pathname === '/chat') {
        try {
            return streamChat(req, res, claims, body);
        } catch (e) {
            return send(res, 400, { error: 'bad request' });
        }
    }
    try {
        const [status, reply] = handle(req, claims, url, body);
        console.log(`${req.method} ${url.pathname} for ${claims.sub} (route ${claims.route}, jti ${claims.jti}): ${status}`);
        return send(res, status, reply);
    } catch (e) {
        return send(res, 400, { error: 'bad request' });
    }
}).listen(PORT, '127.0.0.1', () => console.log(`example-services backend on http://localhost:${PORT}, trusting ${HUB_URL}`));
