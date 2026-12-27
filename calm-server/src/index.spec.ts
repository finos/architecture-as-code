import { ChildProcess, spawn, spawnSync } from 'child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'fs';
import { AddressInfo, createServer } from 'net';
import path from 'path';
import request from 'supertest';
import { build } from 'tsup';
import { copyCalmSchemas, ROOT_PACKAGE_JSON, schemaPackageJsonPaths } from '../../scripts/copy-calm-schemas.mjs';

const packageDirectory = path.join(__dirname, '..');

function freePort(): Promise<number> {
    return new Promise((resolve) => {
        const server = createServer().listen(0, '127.0.0.1', () => {
            const { port } = server.address() as AddressInfo;
            server.close(() => resolve(port));
        });
    });
}

describe('calm-server bundle', { timeout: 60_000 }, () => {
    let directory: string;
    let server: ChildProcess | undefined;
    let proxiedServer: ChildProcess | undefined;

    // Inside node_modules, so that the bundle finds its dependencies.
    beforeAll(async () => {
        mkdirSync(path.join(packageDirectory, 'node_modules'), { recursive: true });
        directory = mkdtempSync(path.join(packageDirectory, 'node_modules/.bundle-spec-'));
        await build({ config: path.join(packageDirectory, 'tsup.config.ts'), entry: [path.join(packageDirectory, 'src/index.ts')], outDir: directory, silent: true });
        copyCalmSchemas(path.join(directory, 'calm'), schemaPackageJsonPaths(ROOT_PACKAGE_JSON));
    }, 60_000);

    afterAll(() => {
        server?.kill();
        proxiedServer?.kill();
        rmSync(directory, { recursive: true, force: true });
    });

    it('stops slow requests at the time limit and answers all other requests', async () => {
        const url = `http://127.0.0.1:${await freePort()}`;
        server = spawn(process.execPath, [path.join(directory, 'index.js'), '--port', new URL(url).port], { stdio: 'ignore' });
        const health = async () => (await fetch(`${url}/health`)).status;
        const validate = async (body: unknown) => (await fetch(`${url}/calm/validate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: typeof body === 'string' ? body : JSON.stringify(body)
        })).status;
        await vi.waitFor(async () => expect(await health()).toBe(200), 30_000);

        const valid = JSON.parse(readFileSync(
            path.join(packageDirectory, 'test_fixtures/validation_route/valid_instantiation_with_pattern.json'), 'utf-8'));
        expect(await validate(valid)).toBe(201);

        // Node can parse this body but cannot copy it to a worker.
        expect(await validate(`{"architecture":${'['.repeat(40_000)}${']'.repeat(40_000)}}`)).toBe(400);

        // Each of these takes the built-in engine more than an hour.
        const $id = 'https://example.com/pattern';
        const text = 'a'.repeat(50) + '!';
        const regex = '^(a+)+$';
        let stopped = false;
        const slow = [
            { properties: { name: { pattern: regex } } },
            { properties: { [text]: {} }, patternProperties: { [regex]: { type: 'string' } } },
        ].map((schema) => validate({
            architecture: JSON.stringify({ $schema: $id, name: text }),
            pattern: JSON.stringify({ $id, ...schema }),
        }).finally(() => stopped = true));
        const healthChecks = [];
        while (!stopped) {
            healthChecks.push(await health());
            await new Promise((resolve) => setTimeout(resolve, 100));
        }

        expect(healthChecks.length).toBeGreaterThan(10);
        expect(new Set(healthChecks)).toEqual(new Set([200]));
        expect(await Promise.all(slow)).toEqual([503, 503]);
        expect(await validate(valid)).toBe(201);
    });

    it('accepts the names in --allowed-host-headers', async () => {
        const url = `http://127.0.0.1:${await freePort()}`;
        proxiedServer = spawn(process.execPath, [
            path.join(directory, 'index.js'), '--port', new URL(url).port, '--allowed-host-headers', 'calm.example.com, calm-server'
        ], { stdio: 'ignore' });
        const health = async (hostHeader: string) => (await request(url).get('/health').set('Host', hostHeader)).status;
        await vi.waitFor(async () => expect(await health('localhost')).toBe(200), 30_000);

        expect(await health('calm.example.com')).toBe(200);
        expect(await health('calm-server:3000')).toBe(200);
        expect(await health('site.example')).toBe(403);
    });

    it.each([
        ['--allowed-host-headers', 'calm.example.com:443', 'without a scheme, a port or a wildcard'],
        ['--allowed-host-headers', 'calm-server,*.example.com', 'without a scheme, a port or a wildcard'],
        ['--allowed-host-headers', '', 'without a scheme, a port or a wildcard'],
        ['--calm-hub-url', 'not-a-url', 'Invalid CalmHub URL'],
        ['--validation-timeout', 'soon', 'Use a whole number'],
        ['--validation-timeout', '0', 'Use a whole number'],
        ['--validation-timeout', '2147483648', 'Use a whole number'],
    ])('does not start with %s %s', async (option, value, message) => {
        const { status, stderr } = spawnSync(
            process.execPath, [path.join(directory, 'index.js'), '--port', String(await freePort()), option, value],
            { encoding: 'utf-8', timeout: 30_000 }
        );

        expect(status).toBe(1);
        expect(stderr).toContain(message);
    });
});
