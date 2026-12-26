import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { cp, mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { publishDemoControls } from './publish-demo-controls.js';

const fixtures = new URL('../fixtures/', import.meta.url);
const domain = 'demo-common-cloud-controls';
const schemaCount = 3;

type Requirement = { title: string; 'framework-mappings': { framework: string; 'requirement-id': string }[] };
type MockHub = { domains: string[]; controls: { id: string; name: string }[]; versions: Record<string, Record<string, Requirement>>;
    schemas: Requirement[];
    requests: { method: string; url: string; authorization?: string; remoteUser?: string }[]; failWith?: number; hideVersions?: boolean };

let server: Server;
let hub: MockHub;
let hubUrl: string;

beforeEach(async () => {
    hub = { domains: [], controls: [], versions: {}, schemas: [], requests: [] };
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
                hub.schemas.push(JSON.parse(request.requirementJson));
                hub.versions[control.id] = { '1.0.0': JSON.parse(request.requirementJson) };
                return send(201, control);
            }
            const versionRoute = /\/controls\/(\d+)\/requirement\/versions(?:\/([^/]+))?$/.exec(url);
            if (versionRoute) {
                const [, id, version] = versionRoute;
                const stored = hub.versions[id];
                if (!version && method === 'GET') return send(200, { values: hub.hideVersions ? [] : Object.keys(stored ?? {}) });
                if (version && method === 'GET') return stored?.[version] ? send(200, stored[version]) : send(404, {});
                if (version && method === 'POST' && stored && !stored[version]) {
                    stored[version] = JSON.parse(JSON.parse(body).requirementJson);
                    return send(201);
                }
            }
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
        const requirementIds = hub.schemas.flatMap(schema => schema['framework-mappings']
            .filter(mapping => mapping.framework === 'FINOS CCC')
            .map(mapping => mapping['requirement-id']));
        expect(requirementIds).toEqual(['CCC.Core.CN04.AR01', 'CCC.Core.CN02.AR01', 'CCC.Core.CN01.AR01']);
        expect(requirementIds).not.toContain('CCC.Core.CN15.AR01');
        const applicability = await readFile(new URL('4017-compliance-example-applicability.architecture.json', outDir), 'utf8');
        expect(applicability).toContain('https://example.invalid/requirements/storage-encryption.json');
        expect(Object.keys(urlMap)).toContain('https://controls.example.com/encryption-at-rest.requirement.json');
        for (const hubSchemaUrl of Object.values(urlMap)) {
            expect(hubSchemaUrl).toMatch(new RegExp(`^${hubUrl}/api/calm/domains/${domain}/controls/\\d+/requirement/versions/1\\.0\\.0$`));
        }
        const architectureDir = new URL('architecture/', fixtures);
        const files = await readdir(architectureDir);
        expect(await readdir(outDir)).toEqual(files);
        for (const file of files) {
            const source = await readFile(new URL(file, architectureDir), 'utf8');
            const rewritten = await readFile(new URL(file, outDir), 'utf8');
            expect(rewritten).not.toContain('controls.example.com');
            for (const [logical, published] of Object.entries(urlMap)) {
                if (source.includes(logical)) expect(rewritten).toContain(published);
            }
        }
    });

    it('rewrites only requirement-url values', async () => {
        const fixtureDir = await mkdtemp(join(tmpdir(), 'compliance-fixtures-'));
        const logical = 'https://controls.example.com/encryption-at-rest.requirement.json';
        await cp(new URL('controls-req-framework/', fixtures), join(fixtureDir, 'controls-req-framework'), { recursive: true });
        await mkdir(join(fixtureDir, 'architecture'));
        await writeFile(join(fixtureDir, 'architecture', 'a.architecture.json'), JSON.stringify({
            description: `Mentions ${logical} in text`,
            controls: { c: { 'requirement-url': logical }, d: { 'requirement-url': 'https://example.invalid/other.json' } },
        }));
        const outDir = await outputDirectory();
        const urlMap = await publishDemoControls({ hubUrl, domain, fixtures: pathToFileURL(`${fixtureDir}/`), outDir });

        const rewritten = JSON.parse(await readFile(new URL('a.architecture.json', outDir), 'utf8'));
        expect(rewritten.description).toBe(`Mentions ${logical} in text`);
        expect(rewritten.controls.c['requirement-url']).toBe(urlMap[logical]);
        expect(rewritten.controls.d['requirement-url']).toBe('https://example.invalid/other.json');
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
        const outDir = await outputDirectory();
        await publishDemoControls({ hubUrl, domain, fixtures, outDir });
        for (const stored of Object.values(hub.versions)) {
            stored['1.10.0'] = stored['1.0.0'];
            stored['1.9.0'] = stored['1.0.0'];
        }
        const urlMap = await publishDemoControls({ hubUrl, domain, fixtures, outDir });

        for (const hubSchemaUrl of Object.values(urlMap)) expect(hubSchemaUrl).toMatch(/\/versions\/1\.10\.0$/);
    });

    it('publishes a new version when the stored requirement differs from the fixture', async () => {
        const outDir = await outputDirectory();
        const first = await publishDemoControls({ hubUrl, domain, fixtures, outDir });
        hub.versions['1'] = { '1.0.0': { ...hub.versions['1']['1.0.0'], description: 'stale' } as Requirement };
        const second = await publishDemoControls({ hubUrl, domain, fixtures, outDir });

        expect(Object.keys(hub.versions['1'])).toEqual(['1.0.0', '1.1.0']);
        expect(Object.keys(hub.versions['2'])).toEqual(['1.0.0']);
        const [changed] = Object.keys(first);
        expect(second[changed]).toMatch(/\/controls\/1\/requirement\/versions\/1\.1\.0$/);
        const architectures = await Promise.all((await readdir(outDir)).map(file => readFile(new URL(file, outDir), 'utf8')));
        expect(architectures.join('')).toContain(second[changed]);
    });

    it('ignores extra fields that Hub adds to a stored requirement', async () => {
        const outDir = await outputDirectory();
        await publishDemoControls({ hubUrl, domain, fixtures, outDir });
        for (const stored of Object.values(hub.versions)) stored['1.0.0'] = { ...stored['1.0.0'], hubField: 1 } as Requirement;
        await publishDemoControls({ hubUrl, domain, fixtures, outDir });

        expect(Object.values(hub.versions).every(stored => Object.keys(stored).length === 1)).toBe(true);
    });

    it('refuses a version that is not major.minor.patch and writes nothing', async () => {
        const outDir = await outputDirectory();
        await publishDemoControls({ hubUrl, domain, fixtures, outDir });
        hub.versions['1']['1.1.0-rc1'] = hub.versions['1']['1.0.0'];
        const writes = () => hub.requests.filter(request => request.method === 'POST').length;
        const before = writes();

        await expect(publishDemoControls({ hubUrl, domain, fixtures, outDir }))
            .rejects.toThrow('Unsupported version 1.1.0-rc1: expected major.minor.patch.');
        expect(writes()).toBe(before);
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
        hub.hideVersions = true;

        await expect(publishDemoControls({ hubUrl, domain, fixtures, outDir: await outputDirectory() }))
            .rejects.toThrow('has no requirement versions');
    });
});
