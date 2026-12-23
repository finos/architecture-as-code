import { copyFile, mkdir } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { complianceBlocks } from './blocks.js';
import { createTenantVerifier, type Tenant } from './identity.js';
import { Problem } from './problem.js';
import type { Compliance } from './run.js';

const extensionId = 'compliance';
const routePattern = /^\/(tab|run)\/([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*)\/(architectures)\/([A-Za-z0-9_-]+)\/(\d+(?:\.\d+\.\d+|-\d+-\d+)(?:-SNAPSHOT)?)$/;

function reply(res: ServerResponse, status: number, value: unknown) {
    const contentType = status >= 400 ? 'application/problem+json' : 'application/json';
    res.writeHead(status, { 'Content-Type': contentType, 'Cache-Control': 'private, no-store' });
    res.end(JSON.stringify(value));
}

async function readBody(req: IncomingMessage) {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
        size += (chunk as Buffer).length;
        if (size > 1024 * 1024) throw new Problem(413, 'Request is too large');
        chunks.push(chunk as Buffer);
    }
    return Buffer.concat(chunks);
}

export function createComplianceHandler(compliance: Compliance, tenant: Tenant) {
    const verify = createTenantVerifier([tenant], extensionId);

    async function handle(req: IncomingMessage, res: ServerResponse) {
        const path = req.url ?? '';
        if (req.method === 'GET' && path === '/healthz') return reply(res, 200, { status: 'ok' });
        const body = await readBody(req);
        const token = req.headers['x-calm-hub-identity'];
        const method = req.method ?? '';
        const claims = await verify(typeof token === 'string' ? token : undefined, { method, pathAndQuery: path, body })
            .catch(() => { throw new Problem(401, 'CALM Hub identity is missing or invalid'); });

        const match = routePattern.exec(path.split('?')[0]);
        if (!match) throw new Problem(404, 'Compliance requires an exact architecture version');
        const [, route, namespace, , resourceId, version] = match;
        const run = route === 'run';
        const scope = run ? 'write' : 'read';
        if (claims.ns !== namespace || claims.perm?.namespace !== namespace || claims.hubApi !== 0
            || claims.route !== route || claims.scope !== scope || method !== (run ? 'POST' : 'GET')
            || !claims.perm.actions.includes('read') || (run && !claims.perm.actions.includes('write'))) {
            throw new Problem(403, 'The caller lacks access to this compliance route');
        }
        const target = await compliance.target(namespace, resourceId, version);
        if (run) {
            await compliance.run(namespace, target);
            return reply(res, 200, { message: 'Compliance analysis saved.' });
        }
        const report = await compliance.latestReport(namespace, target);
        const assessments = report ? [] : await compliance.assessments(namespace, target);
        const assessmentId = assessments.length === 1 ? assessments[0].value.uniqueId : undefined;
        return reply(res, 200, complianceBlocks(version, claims.perm.actions.includes('write'), report, assessmentId));
    }

    return (req: IncomingMessage, res: ServerResponse) => {
        handle(req, res).catch((error: unknown) => {
            const problem = error instanceof Problem ? error : new Problem(502, 'Compliance analysis could not be loaded or saved');
            if (!(error instanceof Problem)) console.error(error);
            if (!res.headersSent) reply(res, problem.status, { title: problem.title, status: problem.status });
            else res.destroy();
        });
    };
}

export function createComplianceServer(compliance: Compliance, tenant: Tenant) {
    return createServer(createComplianceHandler(compliance, tenant));
}

export async function exportExtension(dir: string, from = fileURLToPath(new URL('..', import.meta.url))) {
    const target = join(dir, extensionId);
    await mkdir(target, { recursive: true });
    await copyFile(join(from, 'extension.json'), join(target, 'extension.json'));
    return target;
}
