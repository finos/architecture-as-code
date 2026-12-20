import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { publishDemoControls } from './publish-demo-controls.js';

const fixtures = new URL('../fixtures/', import.meta.url);
const domain = 'demo-common-cloud-controls';
const schemaCount = 3;

type MockHub = { domains: string[]; controls: { id: string; name: string }[]; versions: string[];
    requests: { method: string; url: string; authorization?: string; remoteUser?: string }[]; failWith?: number };

let server: Server;
let hub: MockHub;
let hubUrl: string;

beforeEach(async () => {
    hub = { domains: [], controls: [], versions: ['1.0.0'], requests: [] };
    server = createServer((request, response) => {
        let body = '';
        request.on('data', chunk => { body += chunk; });
        request.on('end', () => {
            const { method = '', url = '' } = request;
            hub.requests.push({
                method, url, authorization: request.headers.authorization,
                remoteUser: request.headers['remote-user'] as string | undefined,
            });
            const send = (status: number, payload?: unknown) => {
                response.writeHead(status, { 'Content-Type': 'application/json' });
                response.end(payload === undefined ? '' : JSON.stringify(payload));
            };
            if (hub.failWith) return send(hub.failWith, { error: 'denied' });
            if (url === '/api/calm/domains' && method === 'GET') return send(200, { values: hub.domains });
            if (url === '/api/calm/domains' && method === 'POST') {
                hub.domains.push(JSON.parse(body).name);
                return send(201);
            }
            if (url.endsWith('/controls') && method === 'GET') return send(200, { values: hub.controls });
            if (url.endsWith('/controls') && method === 'POST') {
                const request = JSON.parse(body);
                if (typeof request.requirementJson !== 'string') return send(400, {});
                const control = { id: String(hub.controls.length + 1), name: request.name };
                hub.controls.push(control);
                return send(201, control);
            }
            if (url.endsWith('/requirement/versions')) return send(200, { values: hub.versions });
            send(404, {});
        });
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    hubUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(() => new Promise<void>(resolve => { server.close(() => resolve()); }));

async function outputDirectory() {
    return pathToFileURL(`${await mkdtemp(join(tmpdir(), 'compliance-hub-ready-'))}/`);
}

describe('publishDemoControls', () => {
    it('creates the domain and one control per schema, then rewrites the architectures', async () => {
        const outDir = await outputDirectory();
        const urlMap = await publishDemoControls({ hubUrl, domain, fixtures, outDir });

        expect(hub.domains).toEqual([domain]);
        expect(hub.controls).toHaveLength(schemaCount);
        expect(Object.keys(urlMap)).toContain('https://controls.example.com/encryption-at-rest.requirement.json');
        for (const hubSchemaUrl of Object.values(urlMap)) {
            expect(hubSchemaUrl).toMatch(new RegExp(`^${hubUrl}/api/calm/domains/${domain}/controls/\\d+/requirement/versions/1\\.0\\.0$`));
        }
        const payments = await readFile(new URL('payments-api.architecture.json', outDir), 'utf8');
        expect(payments).not.toContain('controls.example.com');
        expect(payments).toContain(urlMap['https://controls.example.com/encryption-at-rest.requirement.json']);
        expect((await readdir(outDir)).length).toBe((await readdir(new URL('architecture/', fixtures))).length);
    });

    it('creates nothing on a second run', async () => {
        const outDir = await outputDirectory();
        const first = await publishDemoControls({ hubUrl, domain, fixtures, outDir });
        const second = await publishDemoControls({ hubUrl, domain, fixtures, outDir });

        expect(second).toEqual(first);
        expect(hub.requests.filter(request => request.method === 'POST')).toHaveLength(1 + schemaCount);
    });

    it('keeps an existing domain', async () => {
        hub.domains.push(domain);
        await publishDemoControls({ hubUrl, domain, fixtures, outDir: await outputDirectory() });

        expect(hub.requests.some(request => request.method === 'POST' && request.url === '/api/calm/domains')).toBe(false);
    });

    it('sends the configured local proxy identity to Hub', async () => {
        await publishDemoControls({
            hubUrl, domain, fixtures, outDir: await outputDirectory(), remoteUser: 'compliance-admin',
        });

        expect(hub.requests.every(request => request.remoteUser === 'compliance-admin')).toBe(true);
    });

    it('links the latest version of each control', async () => {
        hub.versions = ['1.2.0', '1.10.0', '1.9.0'];
        const urlMap = await publishDemoControls({ hubUrl, domain, fixtures, outDir: await outputDirectory() });

        for (const hubSchemaUrl of Object.values(urlMap)) expect(hubSchemaUrl).toMatch(/\/versions\/1\.10\.0$/);
    });

    it('sends the bearer token on every request', async () => {
        await publishDemoControls({ hubUrl, domain, token: 'secret', fixtures, outDir: await outputDirectory() });

        expect(hub.requests.length).toBeGreaterThan(0);
        expect(hub.requests.every(request => request.authorization === 'Bearer secret')).toBe(true);
    });

    it('reports a Hub error and writes no architectures', async () => {
        hub.failWith = 403;
        const outDir = await outputDirectory();

        await expect(publishDemoControls({ hubUrl, domain, fixtures, outDir }))
            .rejects.toThrow('GET /domains returned 403');
        expect(await readdir(outDir)).toEqual([]);
    });

    it('rejects a control with no requirement versions', async () => {
        hub.versions = [];

        await expect(publishDemoControls({ hubUrl, domain, fixtures, outDir: await outputDirectory() }))
            .rejects.toThrow('has no requirement versions');
    });
});
