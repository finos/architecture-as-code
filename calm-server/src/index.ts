/**
 * CALM Server - A server implementation for the Common Architecture Language Model
 */

import { Command, InvalidArgumentError } from 'commander';
import { version } from '../package.json';
import { startServer } from './server/server';
import { ValidationPool } from './server/validation-pool';
import { startValidationWorker } from './server/validation-worker';
import { buildDocumentLoader, initLogger } from '@finos/calm-shared';
import { parseDocumentLoaderConfig } from './document-loader-config';
import path from 'path';
import { isMainThread } from 'worker_threads';

const BUNDLED_SCHEMA_PATH = path.join(__dirname, 'calm');

const PORT_OPTION = '--port <port>';
const HOST_OPTION = '--host <host>';
const SCHEMAS_OPTION = '-s, --schema-directory <path>';
const VERBOSE_OPTION = '-v, --verbose';
const CALMHUB_URL_OPTION = '-c, --calm-hub-url <url>';
const RATE_LIMIT_WINDOW_OPTION = '--rate-limit-window <ms>';
const RATE_LIMIT_MAX_OPTION = '--rate-limit-max <requests>';
const VALIDATION_TIMEOUT_OPTION = '--validation-timeout <ms>';
const ALLOWED_REMOTE_HOSTS_OPTION = '--allowed-remote-hosts <hosts>';
const ALLOWED_HOST_HEADERS_OPTION = '--allowed-host-headers <names>';

// setTimeout runs at once when its delay is larger than this.
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

function parseValidationTimeout(value: string): number {
    const timeoutMs = Number(value);
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_TIMEOUT_MS) {
        throw new InvalidArgumentError(`Use a whole number from 1 to ${MAX_TIMEOUT_MS}.`);
    }
    return timeoutMs;
}

function parseAllowedHostHeaders(value: string): string[] {
    const names = value.split(',').map((name) => name.trim());
    if (names.some((name) => !/^[a-z0-9._-]+$/i.test(name))) {
        throw new InvalidArgumentError('Use host names without a scheme, a port or a wildcard, separated by commas.');
    }
    return names;
}

const program = new Command();

program
    .name('calm-server')
    .version(version)
    .description('CALM Server - A server implementation for the Common Architecture Language Model')
    .option(PORT_OPTION, 'Port to run the server on', '3000')
    .option(HOST_OPTION, 'Host to bind the server to', '127.0.0.1')
    .option(SCHEMAS_OPTION, 'Path to the directory containing the meta schemas to use.', BUNDLED_SCHEMA_PATH)
    .option(VERBOSE_OPTION, 'Enable verbose logging.', false)
    .option(CALMHUB_URL_OPTION, 'URL to CALMHub instance')
    .option(RATE_LIMIT_WINDOW_OPTION, 'Rate limit window in milliseconds (default: 900000 = 15 minutes)', '900000')
    .option(RATE_LIMIT_MAX_OPTION, 'Max requests per IP within the rate limit window (default: 100)', '100')
    .option(VALIDATION_TIMEOUT_OPTION, 'Time limit for one validation request in milliseconds', parseValidationTimeout, 10000)
    .option(ALLOWED_REMOTE_HOSTS_OPTION, 'Comma-separated list of trusted remote hosts allowed for $ref resolution in user-supplied patterns (default: calm.finos.org). Can also be set via the CALM_ALLOWED_REMOTE_HOSTS environment variable.')
    .option(ALLOWED_HOST_HEADERS_OPTION, 'Comma-separated list of host names that clients use to reach this server, for example through a proxy. The server always accepts localhost and IP addresses.', parseAllowedHostHeaders)
    .action(async (options) => {
        try {
            const debug = !!options.verbose;
            const logger = initLogger(debug, 'calm-server');

            // Warn if host is explicitly provided (not default)
            if (options.host && options.host !== '127.0.0.1') {
                logger.warn('⚠️  WARNING: Server is configured to listen on ' + options.host);
                logger.warn('⚠️  This server has NO authentication or authorization controls.');
                logger.warn('⚠️  Only bind to non-localhost addresses in trusted network environments.');
            }

            const documentLoaderOptions = parseDocumentLoaderConfig(options);
            // Each worker builds its own loader later. This one makes a bad option stop the server at start-up.
            buildDocumentLoader(documentLoaderOptions);
            const validator = new ValidationPool(__filename, { documentLoaderOptions, debug }, options.validationTimeout);
            startServer(
                options.port,
                options.host,
                validator,
                debug,
                parseInt(options.rateLimitWindow),
                parseInt(options.rateLimitMax),
                options.allowedHostHeaders
            );
        } catch (error) {
            console.error('Fatal error:', error);
            process.exit(1);
        }
    });

// ValidationPool starts this file again as its worker, so the package needs only one bundle.
if (isMainThread) {
    program.parse(process.argv);
} else {
    startValidationWorker();
}

