import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';

const modulePath = fileURLToPath(new URL('./demo-browser-proxy.mjs', import.meta.url));
const execute = promisify(execFile);

async function listen(server) {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return server.address().port;
}

function close(server) {
    return new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}

it('forwards browser requests as the demo writer and reports an unavailable Hub', async () => {
    const hub = createServer(async (request, response) => {
        const chunks = [];
        for await (const chunk of request) chunks.push(chunk);
        response.writeHead(201, { 'content-type': 'application/json' });
        response.end(JSON.stringify({
            method: request.method,
            url: request.url,
            user: request.headers['remote-user'],
            body: Buffer.concat(chunks).toString(),
        }));
    });
    const hubPort = await listen(hub);
    const proxy = spawn(process.execPath, [modulePath], {
        env: { ...process.env, COMPLIANCE_HUB_PORT: String(hubPort), COMPLIANCE_BROWSER_PORT: '0' },
        stdio: ['ignore', 'pipe', 'inherit'],
    });
    const exited = once(proxy, 'exit');
    try {
        const address = await Promise.race([
            once(proxy.stdout, 'data').then(([line]) => line.toString().trim().replace(/^Open /, '')),
            exited.then(([code]) => { throw new Error(`Proxy exited before startup with code ${code}`); }),
        ]);
        expect(address).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
        const path = '/resource?version=1.0.0';
        const get = await fetch(address + path);
        expect(get.status).toBe(201);
        await expect(get.json()).resolves.toEqual({
            method: 'GET', url: path, user: 'compliance-writer', body: '',
        });
        const post = await fetch(address + path, {
            method: 'POST',
            headers: { 'Remote-User': 'placeholder' },
            body: 'submitted data',
        });
        await expect(post.json()).resolves.toEqual({
            method: 'POST', url: path, user: 'compliance-writer', body: 'submitted data',
        });

        await close(hub);
        const unavailable = await fetch(address + path);
        expect(unavailable.status).toBe(502);
        await expect(unavailable.text()).resolves.toContain(`http://127.0.0.1:${hubPort}`);
    } finally {
        proxy.kill();
        await exited;
        if (hub.listening) await close(hub);
    }
});

it('reports an occupied browser port', async () => {
    const server = createServer();
    const port = await listen(server);
    try {
        await expect(execute(process.execPath, [modulePath], {
            env: { ...process.env, COMPLIANCE_HUB_PORT: '8080', COMPLIANCE_BROWSER_PORT: String(port) },
        })).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining(`127.0.0.1:${port}`) });
    } finally {
        await close(server);
    }
});
