import { describe, it, expect, afterEach } from 'vitest';
import { startServer } from './server';
import fetch from 'node-fetch';
import request from 'supertest';
import { AddressInfo, isIPv6 } from 'net';
import { Server } from 'http';
import { vi } from 'vitest';

describe('startServer', () => {
    let serverInstance: Server;
    const port = '3001';
    const host = '127.0.0.1';
    const validator = { validate: vi.fn() };

    afterEach(() => {
        if (serverInstance) {
            serverInstance.close();
        }
        vi.restoreAllMocks();
    });

    it('should start the server and respond to /health', async () => {
        serverInstance = startServer(port, host, validator, false, 900000, 100);

        // Wait for server to be ready
        await new Promise((resolve) => setTimeout(resolve, 100));

        const response = await fetch(`http://${host}:${port}/health`);
        expect(response.status).toBe(200);
        const data = (await response.json()) as { status: string };
        expect(data.status).toBe('OK');
    });

    it('should exit with code 1 when the port is already in use', async () => {
        const exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
        serverInstance = startServer(port, host, validator, false, 900000, 100);
        await new Promise((resolve) => serverInstance.once('listening', resolve));

        const secondServer = startServer(port, host, validator, false, 900000, 100);
        await vi.waitFor(() => expect(exitSpy).toHaveBeenCalledWith(1));
        expect(secondServer.listening).toBe(false);
    });

    describe('Host header', () => {
        async function start(bindAddress: string, allowedHostHeaders?: string[], rateLimitMaxRequests = 100) {
            serverInstance = startServer('0', bindAddress, validator, false, 900000, rateLimitMaxRequests, allowedHostHeaders);
            await new Promise((resolve) => serverInstance.once('listening', resolve));
        }

        const health = async (hostHeader: string) =>
            (await request(serverInstance).get('/health').set('Host', hostHeader)).status;

        it.each(['localhost', 'LocalHost:3000', '127.0.0.1:3000', '192.168.1.20', '[::1]:3000'])(
            'accepts %s', async (hostHeader) => {
                await start('127.0.0.1');
                expect(await health(hostHeader)).toBe(200);
            });

        it.each(['site.example:3000', 'localhost.site.example', '127.0.0.1.site.example', 'site.example@localhost'])(
            'refuses %s', async (hostHeader) => {
                await start('127.0.0.1');
                expect(await health(hostHeader)).toBe(403);
            });

        it('refuses a validation request before it reads the body or uses the rate limit', async () => {
            await start('localhost', undefined, 1);
            const { address, port: boundPort } = serverInstance.address() as AddressInfo;
            const url = `http://${isIPv6(address) ? `[${address}]` : address}:${boundPort}`;
            const refused = await request(url).post('/calm/validate')
                .set('Host', 'site.example').set('X-Forwarded-Host', 'localhost')
                .set('Content-Type', 'application/json').send('not JSON');

            expect(refused.status).toBe(403);
            expect(refused.body.error).toContain('--allowed-host-headers');

            // The rate limit is one request. This one reaches the route, which refuses a body without an architecture.
            expect((await request(url).post('/calm/validate').send({})).status).toBe(400);
        });

        it('accepts a listed name and still refuses other names', async () => {
            await start('127.0.0.1', ['Calm.example.com']);
            expect(await health('calm.example.com:8443')).toBe(200);
            expect(await health('localhost')).toBe(200);
            expect(await health('site.example')).toBe(403);
        });

        it('checks the name on a network address only when names are listed', async () => {
            await start('0.0.0.0');
            expect(await health('calm-server')).toBe(200);
            serverInstance.close();

            await start('0.0.0.0', ['calm-server']);
            expect(await health('calm-server')).toBe(200);
            expect(await health('site.example')).toBe(403);
        });
    });
});
