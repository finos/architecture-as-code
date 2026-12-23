import { HubClient } from './hub-client.js';
import { Compliance } from './run.js';
import { createComplianceServer, exportExtension } from './server.js';

const env = process.env;
const hubUrl = env.CALM_HUB_URL ?? 'http://localhost:8080';
const issuer = env.CALM_HUB_ISSUER ?? hubUrl;
const remoteUser = env.CALM_COMPLIANCE_REMOTE_USER;
const bearerToken = env.CALM_COMPLIANCE_BEARER_TOKEN;
const reviewer = env.CALM_COMPLIANCE_REVIEWER;
if (Boolean(remoteUser) === Boolean(bearerToken) || !reviewer) {
    throw new Error('Set exactly one compliance service credential and set CALM_COMPLIANCE_REVIEWER');
}

const domains = [...new Set((env.CALM_COMPLIANCE_DOMAINS ?? 'demo-common-cloud-controls').split(',')
    .map(domain => domain.trim()).filter(Boolean))];
if (!domains.length || domains.some(domain => !/^[A-Za-z0-9-]+$/.test(domain))) {
    throw new Error('CALM_COMPLIANCE_DOMAINS must list valid Hub domains');
}
if (env.CALM_COMPLIANCE_EXPORT_DIR) {
    console.log(`Copied manifest to ${await exportExtension(env.CALM_COMPLIANCE_EXPORT_DIR)}`);
}

const port = Number(env.PORT ?? 8095);
const host = env.HOST ?? '127.0.0.1';
const hub = new HubClient(hubUrl, remoteUser ? { remoteUser } : { bearerToken: bearerToken! }, issuer);
const compliance = new Compliance(hub, domains, reviewer);
createComplianceServer(compliance, { issuer, jwksUrl: new URL('/api/calm/auth/jwks', hubUrl).href })
    .listen(port, host, () => console.log(`Compliance service listening on ${host}:${port}`));
