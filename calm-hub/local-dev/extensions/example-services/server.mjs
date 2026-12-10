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
    words.push(`You asked: "${question}". This example backend has no model, so it gives the same kind of answer each time.`);
    const proposal = /propose/i.test(question) ? proposeServices(mine, context) : undefined;
    return { status, text: words.join(' ').split(/(?<= )/), citations, proposal, slow: /slow/i.test(question), fail: /fail/i.test(question) };
}

// A made-up architecture with one node for each service that the caller owns. With a shared architecture it proposes a
// new version of it, else a new architecture. Hub does not save it: the user reviews it and saves it.
function proposeServices(mine, context) {
    const nodes = mine.map((s) => ({ 'unique-id': s.name, 'node-type': 'service', name: s.name, description: `Owned in ${s.namespace}` }));
    const target = context?.resourceType === 'architectures'
        ? { namespace: context.namespace, id: context.resourceId, baseVersion: context.version } : undefined;
    return {
        label: 'My services',
        resourceType: 'architectures',
        ...(target && { target }),
        document: { $schema: 'https://calm.finos.org/release/1.2/meta/calm.json', nodes, relationships: [] },
    };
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
    const suggestions = ['Which services do I own?', ...nodes.slice(0, 2).map((node) => `What does ${node['unique-id']} do?`)];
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
