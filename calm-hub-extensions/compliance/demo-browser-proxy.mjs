import { createServer, request } from 'node:http';

const host = '127.0.0.1';
const hubPort = readPort('COMPLIANCE_HUB_PORT', 8080, 1);
const browserPort = readPort('COMPLIANCE_BROWSER_PORT', 8081, 0);

function readPort(name, fallback, min) {
    const value = process.env[name] ?? String(fallback);
    const port = Number(value);
    if (!/^\d+$/.test(value) || port < min || port > 65535) {
        throw new Error(`${name} must be a port between ${min} and 65535`);
    }
    return port;
}

if (browserPort === hubPort) {
    throw new Error('COMPLIANCE_BROWSER_PORT and COMPLIANCE_HUB_PORT must differ');
}

const proxy = createServer((browserRequest, browserResponse) => {
    const unavailable = () => {
        if (browserResponse.headersSent) {
            browserResponse.destroy();
            return;
        }
        browserResponse.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
        browserResponse.end(`Cannot reach local CALM Hub at http://${host}:${hubPort}\n`);
    };
    const hubRequest = request({
        host,
        port: hubPort,
        path: browserRequest.url,
        method: browserRequest.method,
        headers: { ...browserRequest.headers, 'remote-user': 'compliance-writer' },
    }, hubResponse => {
        hubResponse.on('error', unavailable);
        browserResponse.writeHead(hubResponse.statusCode, hubResponse.headers);
        hubResponse.pipe(browserResponse);
    });
    hubRequest.on('error', unavailable);
    browserResponse.on('close', () => hubRequest.destroy());
    browserRequest.pipe(hubRequest);
});

proxy.on('error', error => {
    console.error(`Cannot start the demo browser proxy on ${host}:${browserPort}: ${error.message}`);
    process.exitCode = 1;
});

proxy.listen(browserPort, host, () => {
    console.log(`Open http://${host}:${proxy.address().port}`);
});
