import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import type { Jwks } from './identity.js';
import { type Compliance } from './run.js';
import { createComplianceHandler } from './server.js';

const tab = '/tab/demo/architectures/payment/1.0.0';
const run = '/run/demo/architectures/payment/1.0.0';
const issuer = 'http://calm-hub';
const keys = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const jwks: Jwks = { keys: [{ ...keys.publicKey.export({ format: 'jwk' }), kid: 'hub', alg: 'ES256' }] };
const save = vi.fn();
const compliance = {
    target: async () => 'target',
    latestReport: async () => undefined,
    assessments: async () => [],
    run: save,
} as unknown as Compliance;
const handle = createComplianceHandler(compliance, { issuer, jwks });

function token(path: string, extra: Record<string, unknown> = {}) {
    const running = path.startsWith('/run');
    const now = Math.floor(Date.now() / 1000);
    const claims = {
        iss: issuer, aud: 'compliance', exp: now + 60, iat: now, jti: randomUUID(),
        htm: running ? 'POST' : 'GET', htp: path, hubApi: 0,
        ns: 'demo', scope: running ? 'write' : 'read', route: running ? 'run' : 'tab',
        perm: { namespace: 'demo', actions: ['read', 'write'] }, ...extra,
    };
    const input = [{ typ: 'calm-ext+jwt', kid: 'hub', alg: 'ES256' }, claims]
        .map(part => Buffer.from(JSON.stringify(part)).toString('base64url')).join('.');
    const signature = sign('sha256', Buffer.from(input), { key: keys.privateKey, dsaEncoding: 'ieee-p1363' });
    return `${input}.${signature.toString('base64url')}`;
}

function request(path: string, assertion?: string, body?: string) {
    const req = Object.assign(Readable.from(body ? [Buffer.from(body)] : []), {
        url: path, method: path.startsWith('/run') ? 'POST' : 'GET',
        headers: { 'x-calm-hub-identity': assertion },
    }) as IncomingMessage;
    return new Promise<Response>(resolve => {
        let status: number;
        const res = {
            headersSent: false,
            writeHead: (value: number) => { status = value; },
            end: (json: string) => resolve(new Response(json, { status })),
        } as unknown as ServerResponse;
        handle(req, res);
    });
}

describe('signed compliance routes', () => {
    it('serves health and accepts a Hub-signed tab request once', async () => {
        expect((await request('/healthz')).status).toBe(200);
        const assertion = token(tab);
        const response = await request(tab, assertion);
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({ hubApi: 0, blocks: expect.arrayContaining([{ type: 'form', form: 'run' }]) });
        expect((await request(tab, assertion)).status).toBe(401);
    });

    it('accepts dotted namespaces and an exact version in Hub path format', async () => {
        const namespace = 'org.demo';
        const path = '/tab/org.demo/architectures/payment/1-1-0-SNAPSHOT';
        const response = await request(path, token(path, { ns: namespace, perm: { namespace, actions: ['read'] } }));
        expect(response.status).toBe(200);
        expect((await response.json()).blocks[0].rows[0][0]).toBe('1-1-0-SNAPSHOT');
    });

    it('rejects missing identity, target changes and a valid assertion for the wrong route', async () => {
        expect((await request(tab)).status).toBe(401);
        expect((await request(tab + '?selectedElement=node', token(tab))).status).toBe(401);
        expect((await request(tab, token(tab, { route: 'other' }))).status).toBe(403);
        expect((await request(tab, token(tab, { ns: 'other' }))).status).toBe(403);
        expect((await request('/other', token('/other'))).status).toBe(404);
    });

    it('checks the write and read permission and binds the run to the body', async () => {
        const body = '{}';
        const bdh = createHash('sha256').update(body).digest('base64url');
        expect((await request(run, token(run), body)).status).toBe(401);
        expect((await request(run, token(run, { bdh, perm: { namespace: 'demo', actions: ['write'] } }), body)).status).toBe(403);
        expect(save).not.toHaveBeenCalled();
        expect((await request(run, token(run, { bdh }), body)).status).toBe(200);
        expect(save).toHaveBeenCalledWith('demo', 'target');
    });
});
