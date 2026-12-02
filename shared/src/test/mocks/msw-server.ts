import { setupServer } from 'msw/node';

/**
 * Starts an msw server for the enclosing file or describe block. A request without a handler fails the
 * test. `requests` holds a clone of each request that the server received since the last test started.
 */
export function useMswServer() {
    const server = setupServer();
    const requests: Request[] = [];

    server.events.on('request:start', ({ request }) => {
        requests.push(request.clone());
    });

    beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
    afterEach(() => {
        server.resetHandlers();
        requests.length = 0;
    });
    afterAll(() => server.close());

    return { server, requests };
}
