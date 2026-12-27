import express, { Application } from 'express';
import { ServerRoutes } from './routes/routes';
import type { Validator } from './routes/validation-route';
import { initLogger } from '@finos/calm-shared';
import { Server } from 'http';
import { AddressInfo, isIP } from 'net';

const LOOPBACK_ADDRESS = /^(127\.|::1$|::ffff:127\.)/;

function isAllowedHost(hostname: string | undefined, allowedHostHeaders: string[]): boolean {
    const name = hostname?.toLowerCase() ?? '';
    return name === 'localhost'
        || isIP(name.replace(/^\[|\]$/g, '')) !== 0
        || allowedHostHeaders.some((allowed) => allowed.toLowerCase() === name);
}

export function startServer(
    port: string,
    host: string,
    validator: Validator,
    verbose: boolean,
    rateLimitWindowMs: number = 900000, // 15 minutes
    rateLimitMaxRequests: number = 100,
    allowedHostHeaders: string[] = []
): Server {
    const app: Application = express();
    const serverRoutesInstance = new ServerRoutes(
        validator,
        verbose,
        rateLimitWindowMs,
        rateLimitMaxRequests
    );
    const allRoutes = serverRoutesInstance.router;

    // DNS rebinding lets a web page reach this server under the page's own host name. No page can do that with
    // localhost or an IP address. This comes first, so that a refused request does not use the rate limit.
    let checkHost = true;
    app.use((req, res, next) => {
        if (!checkHost || isAllowedHost(req.hostname, allowedHostHeaders)) {
            next();
            return;
        }
        res.status(403).json({
            error: 'This server does not accept this host name. Use localhost or an IP address, or start the server with --allowed-host-headers.'
        });
    });
    app.use(express.json());
    app.use('/', allRoutes);

    // Express 5 passes listen errors, such as EADDRINUSE, to this callback instead of emitting them.
    const server = app.listen(parseInt(port), host, (error?: Error) => {
        const logger = initLogger(verbose, 'calm-server');
        if (error) {
            logger.error(`CALM Server failed to start on http://${host}:${port}: ${error.message}`);
            process.exit(1);
            return;
        }
        logger.info(`CALM Server is running on http://${host}:${port}`);

        checkHost = allowedHostHeaders.length > 0 || LOOPBACK_ADDRESS.test((server.address() as AddressInfo).address);
        if (!checkHost) {
            logger.warn('⚠️  This server accepts requests for any host name. Use --allowed-host-headers to limit them.');
        }
    });
    return server;
}
