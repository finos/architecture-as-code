import { afterAll, afterEach, beforeAll, expect } from 'vitest';
import { setupServer } from 'msw/node';

/**
 * Starts an msw server for the enclosing file or describe block. A request without a handler fails the
 * test. `requests` holds a clone of each request that the server received since the last test started.
 */
export function startMswServer() {
    const server = setupServer();
    const requests: Request[] = [];
    const unhandled: string[] = [];

    server.events.on('request:start', ({ request }) => {
        requests.push(request.clone());
    });
    server.events.on('request:unhandled', ({ request }) => {
        unhandled.push(`${request.method} ${request.url}`);
    });

    // A function, not 'error': with 'error', msw lets unhandled requests for assets such as *.json through.
    beforeAll(() => server.listen({ onUnhandledFrame: () => { throw new Error('Request without an msw handler'); } }));
    afterEach(() => {
        server.resetHandlers();
        requests.length = 0;
        expect(unhandled.splice(0), 'requests without an msw handler').toEqual([]);
    });
    afterAll(() => server.close());

    return { server, requests };
}
