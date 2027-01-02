import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { closeSync, openSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { publishDemoControls } from './dist/publish-demo-controls.js';
import { findingType, reportType, ruleSetTarget, ruleSetType } from './dist/payload-schemas.js';
import { ruleSetDecorator } from './dist/rule-set-store.js';

const root = new URL('../../', import.meta.url);
const output = new URL('sandbox/compliance-demo-hub/', root);
const fixtures = new URL('./fixtures/', import.meta.url);
const port = process.env.COMPLIANCE_HUB_PORT ?? '8080';
const sidecarUrl = `http://127.0.0.1:${process.env.COMPLIANCE_SIDECAR_PORT ?? '8095'}`;
const database = process.env.COMPLIANCE_HUB_DATABASE ?? 'calmComplianceDemo';
const hub = `http://127.0.0.1:${port}`;
const namespace = 'compliance-demo';
const domain = 'demo-common-cloud-controls';
const admin = 'compliance-admin';
const service = 'compliance-service';
const writer = 'compliance-writer';
const reviewer = 'compliance-reviewer';
const reader = 'compliance-reader';
const denied = 'compliance-denied';
const namespaces = '/api/calm/namespaces';
const demo = `${namespaces}/${namespace}`;
const decorators = `${demo}/decorators`;
const proxyLog = new URL('proxy-auth.log', output);
const readinessPath = '/api/calm/auth/config';

function run(command, args) {
    const result = spawnSync(command, args, { cwd: root, stdio: 'inherit' });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, `${command} ${args.join(' ')} failed`);
}

async function request(method, path, { user = admin, body, status } = {}) {
    const headers = { 'Remote-User': user, Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(new URL(path, hub), {
        method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
    });
    if (status === undefined ? !response.ok : response.status !== status) {
        throw new Error(`${method} ${path} as ${user}: HTTP ${response.status} ${await response.text()}`);
    }
    return response;
}

async function grant(path, username, permission) {
    const grants = await (await request('GET', path)).json();
    if (!grants.some(grant => grant.username === username && grant.permission === permission)) {
        await request('POST', path, { body: { username, permission } });
    }
}

async function startHub(profile, action, options = []) {
    const log = new URL(`${profile}.log`, output);
    const fd = openSync(log, 'w');
    const child = spawn('java', [
        `-Dquarkus.profile=${profile}`, '-Dquarkus.http.host=127.0.0.1',
        `-Dquarkus.http.port=${port}`, '-Dquarkus.devservices.enabled=false',
        `-Dquarkus.mongodb.database=${database}`, `-Dcalm.hub.base-url=${hub}`, ...options,
        '-jar', 'calm-hub/target/quarkus-app/quarkus-run.jar',
    ], { cwd: root, stdio: ['ignore', fd, fd] });
    closeSync(fd);
    const exited = once(child, 'exit');
    const stop = () => child.kill();
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    try {
        for (let attempt = 0; ; attempt++) {
            assert(child.exitCode === null && child.signalCode === null && attempt < 120,
                `Hub did not start. See ${fileURLToPath(log)}`);
            const ready = await fetch(`${hub}${readinessPath}`, {
                signal: AbortSignal.timeout(1000),
            }).then(response => response.ok, () => false);
            if (ready) break;
            await delay(500);
        }
        await action(exited);
    } finally {
        stop();
        await exited;
        process.removeListener('SIGINT', stop);
        process.removeListener('SIGTERM', stop);
    }
}

async function startSidecar(action) {
    const extensions = new URL('extensions/', output);
    const privateKey = new URL('hub-private.pem', output);
    const publicKey = new URL('hub-public.pem', output);
    const keys = generateKeyPairSync('ec', {
        namedCurve: 'prime256v1',
        privateKeyEncoding: { format: 'pem', type: 'pkcs8' },
        publicKeyEncoding: { format: 'pem', type: 'spki' },
    });
    await writeFile(privateKey, keys.privateKey, { mode: 0o600 });
    await writeFile(publicKey, keys.publicKey);
    const child = spawn(process.execPath, ['calm-hub-extensions/compliance/dist/sidecar.js'], {
        cwd: root, stdio: 'inherit',
        env: {
            ...process.env, HOST: '127.0.0.1', PORT: new URL(sidecarUrl).port,
            CALM_HUB_URL: hub, CALM_HUB_ISSUER: hub,
            CALM_COMPLIANCE_DOMAINS: domain, CALM_COMPLIANCE_REMOTE_USER: service,
            CALM_COMPLIANCE_BEARER_TOKEN: '',
            CALM_COMPLIANCE_REVIEWER: reviewer, CALM_COMPLIANCE_EXPORT_DIR: fileURLToPath(extensions),
        },
    });
    const exited = once(child, 'exit');
    try {
        for (let attempt = 0; ; attempt++) {
            assert(child.exitCode === null && child.signalCode === null && attempt < 30, 'Compliance sidecar did not start');
            const ready = await fetch(`${sidecarUrl}/healthz`, { signal: AbortSignal.timeout(1000) })
                .then(response => response.ok, () => false);
            if (ready) break;
            await delay(250);
        }
        await action([
            `-Dcalm.extensions.dir=${fileURLToPath(extensions)}`,
            `-Dcalm.extensions.compliance.backend-url=${sidecarUrl}`,
            `-Dcalm.extensions.identity.private-key-location=${fileURLToPath(privateKey)}`,
            `-Dcalm.extensions.identity.public-key-locations=${fileURLToPath(publicKey)}`,
            `-Dcalm.decorators.reserved."${ruleSetType}".writers=${reviewer}`,
            `-Dcalm.decorators.reserved."${reportType}".writers=${service}`,
            `-Dcalm.decorators.reserved."${findingType}".writers=${service}`,
        ]);
    } finally {
        child.kill();
        await exited;
    }
}

async function seedRuleSet() {
    const data = JSON.parse(await readFile(new URL('ccc-rules/0.1.0.rule-set.json', fixtures)));
    const query = new URLSearchParams({ target: ruleSetTarget, type: ruleSetType });
    const { values } = await (await request('GET', `${decorators}/values?${query}`)).json();
    if (values.length === 0) await request('POST', decorators, { user: reviewer, body: ruleSetDecorator(data) });
    const { values: saved } = await (await request('GET', `${decorators}/values?${query}`)).json();
    assert(saved.some(entry => entry.uniqueId === data.version && entry.createdBy === reviewer),
        'The reviewed rule set could not be read back by its fixed target');
}

async function seedArchitecture(name, versions) {
    const base = `${demo}/architectures`;
    const { values } = await (await request('GET', base)).json();
    let id = values.find(architecture => architecture.name === name)?.id;
    for (const [version, architectureFile, assessmentFile] of versions) {
        const body = {
            name, description: name,
            architectureJson: await readFile(new URL(architectureFile, output), 'utf8'),
        };
        if (id === undefined) {
            const created = await request('POST', base, { body });
            id = created.headers.get('location').split('/').at(-3);
        } else {
            const path = `${base}/${id}/versions`;
            const available = await (await request('GET', path)).json();
            if (!available.values.includes(version)) {
                await request('POST', `${path}/${version}`, { body });
            }
        }
        const target = `${base}/${id}/versions/${version.replaceAll('.', '-')}`;
        const assessment = JSON.parse(await readFile(new URL(`threat-model/${assessmentFile}`, fixtures)));
        const query = new URLSearchParams({ target, type: 'threat-model' });
        const linked = await (await request('GET', `${decorators}/values?${query}`)).json();
        if (linked.values.length === 0) {
            const created = await request('POST', decorators, {
                user: service, body: { ...assessment, target: [target] },
            });
            await verifyWriter((await created.json()).id);
        }
        console.log(`${name} ${version} — ${hub}${target}`);
    }
}

async function verifyWriter(id) {
    const saved = await (await request('GET', `${decorators}/${id}`)).json();
    assert.equal(saved.createdBy, service);
    assert.equal(saved.updatedBy, service);
    const audit = await readFile(proxyLog, 'utf8');
    assert(audit.split('\n').some(line =>
        line.includes(`AUDIT actor=[${service}]`) && line.includes('action=[CREATE]')
        && line.includes('entityType=[DECORATOR]') && line.includes(`entityId=[${id}]`)
        && line.includes('outcome=[SUCCESS]')), `No successful decorator audit entry for ${service}, id ${id}`);
}

async function seedControls() {
    const urls = await publishDemoControls({ hubUrl: hub, domain, remoteUser: admin, fixtures, outDir: output });
    await grant(`/api/calm/domains/${domain}/user-access`, service, 'read');
    const file = 'controls-req-framework/encryption-at-rest.requirement.json';
    const requirementJson = await readFile(new URL(file, fixtures), 'utf8');
    const schema = JSON.parse(requirementJson);
    const base = urls[schema.$id].replace(/\/[^/]+$/, '');
    const versions = await (await request('GET', base)).json();
    if (!versions.values.includes('1.1.0')) {
        await request('POST', `${base}/1.1.0`, {
            body: { name: schema.title, description: schema.description, requirementJson },
        });
    }
    for (const version of ['1.0.0', '1.1.0']) {
        const stored = await (await request('GET', `${base}/${version}`, { user: service })).json();
        assert.deepEqual(stored['framework-mappings'], schema['framework-mappings']);
    }
}

await mkdir(output, { recursive: true });
const portInUse = await fetch(`${hub}${readinessPath}`, {
    signal: AbortSignal.timeout(1000),
}).then(() => true, () => false);
assert(!portInUse, `Port ${port} already serves HTTP. Set COMPLIANCE_HUB_PORT to an unused port.`);
run('npm', ['run', 'calm-hub:copy-schemas']);
run('docker', ['compose', '-f', 'calm-hub/local-dev/docker-compose.yml', 'up', '-d', 'mongodb']);
run('npm', ['run', 'calm-hub-ui:prod']);
const buildHub = profile => run('./mvnw', [
    '-pl', 'calm-hub', '-am', '-Pserver-only', 'package', '-DskipTests', `-Dquarkus.profile=${profile}`,
]);

buildHub('no-auth');
await startHub('no-auth', async () => {
    await grant(`${namespaces}/GLOBAL/user-access`, admin, 'admin');
});
buildHub('proxy-auth');
await startSidecar(options => startHub('proxy-auth', async exited => {
    const { values } = await (await request('GET', namespaces)).json();
    if (!values.some(value => (value.name ?? value) === namespace)) {
        await request('POST', namespaces, { body: { name: namespace, description: 'Compliance demo' } });
    }
    const access = `${demo}/user-access`;
    const grants = await (await request('GET', access)).json();
    for (const grant of grants.filter(grant => grant.username === '*' && grant.permission === 'read')) {
        await request('DELETE', `${access}/${grant.userAccessId}`);
    }
    await grant(access, writer, 'write');
    await grant(access, reader, 'read');
    await grant(access, service, 'write');
    await grant(access, reviewer, 'write');
    await seedRuleSet();
    await seedControls();
    await seedArchitecture('Submit Payment', [
        ['1.0.0', 'payments-api-no-controls.architecture.json', 'submit-payment-no-controls.stride.threat-model.decorator.json'],
        ['1.1.0', 'payments-api.architecture.json', 'submit-payment.stride.threat-model.decorator.json'],
    ]);
    await seedArchitecture('Record Audit Event', [
        ['1.0.0', '4017-compliance-example.architecture.json', 'record-audit-event.decorator.json'],
        ['1.1.0', '4017-compliance-example-applicability.architecture.json', 'record-audit-event-applicability.decorator.json'],
    ]);
    for (const [user, expected] of [[writer, ['write']], [reader, ['read']], [denied, []]]) {
        const grants = await (await request('GET', '/api/calm/user-access/current', { user })).json();
        assert.deepEqual(grants.filter(grant => grant.namespace === namespace).map(grant => grant.permission),
            expected, `Unexpected demo namespace grants for ${user}`);
    }
    for (const user of [writer, reader]) await request('GET', `${demo}/architectures`, { user });
    await request('GET', `${demo}/architectures`, { user: denied, status: 403 });
    console.log(`Demo Hub ready at ${hub}. Send Remote-User: ${writer} for write access. Press Ctrl+C to stop Hub.`);
    await exited;
}, options));
