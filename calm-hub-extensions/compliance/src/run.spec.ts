import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import architecture from '../fixtures/architecture/payments-api-no-controls.architecture.json' with { type: 'json' };
import assessment from '../fixtures/threat-model/submit-payment-no-controls.stride.threat-model.decorator.json' with { type: 'json' };
import rules from '../fixtures/ccc-rules/0.1.0.rule-set.json' with { type: 'json' };
import { complianceBlocks } from './blocks.js';
import { HubClient } from './hub-client.js';
import { decorator, findingType, reportType, ruleSetTarget, ruleSetType } from './payload-schemas.js';
import { Compliance } from './run.js';
import { ruleSetDecorator } from './rule-set-store.js';

const url = 'http://hub.test';
const namespace = 'demo';
const target = '/api/calm/namespaces/demo/architectures/7/versions/1-0-0';
const controlBase = '/api/calm/domains/demo-controls/controls';
const controlVersions = controlBase + '/1/requirement/versions';
const paymentDb = 'payments-db';
const vcs = (values: unknown[]) => Response.json({ values });

function mockHub() {
    const records = new Map<number, Record<string, unknown>>([
        [1, {
            schema: assessment.$schema, type: assessment.type, uniqueId: assessment['unique-id'], target: [target],
            targetType: assessment['target-type'], appliesTo: assessment['applies-to'], data: assessment.data,
        }],
        [2, { type: ruleSetType, uniqueId: rules.version, target: [ruleSetTarget], createdBy: 'reviewer', data: rules }],
        [3, {
            type: findingType, uniqueId: 'other', target: [target.split('/versions/')[0]],
            data: { threatId: assessment.data.threats[0]['unique-id'] },
        }],
    ]);
    let next = records.size + 1;
    const requests = vi.fn(async (input: URL, init: RequestInit) => {
        const path = input.pathname;
        if (path === '/calm/namespaces/demo/architectures') return vcs([{ id: '7', customId: 'payment' }]);
        if (path === target) return Response.json(architecture);
        if (path === controlBase) return vcs([{ id: '1' }, { id: '2' }]);
        if (path === controlVersions) return vcs(['1.0.0', '1.2.0']);
        if (path === controlBase + '/2/requirement/versions') return vcs([]);
        if (path === controlVersions + '/1.2.0') return Response.json({
            'framework-mappings': [
                { framework: 'FINOS CCC', 'requirement-id': 'CCC.Core.CN02.AR01' },
                { framework: 'other', 'requirement-id': 'ignored' },
            ],
        });
        const item = /\/decorators\/(\d+)$/.exec(path);
        if (init.method === 'GET' && item) return Response.json(records.get(Number(item[1])));
        if (init.method === 'GET' && path.endsWith('/decorators')) {
            const queryTarget = input.searchParams.get('target');
            return vcs([...records].filter(([, value]) => value.type === input.searchParams.get('type')
                && (value.target as string[]).some(entry => queryTarget === entry || queryTarget?.startsWith(entry + '/versions/')))
                .map(([id]) => id));
        }
        if (init.method === 'POST' || init.method === 'PUT') {
            const value = JSON.parse(init.body as string);
            if (item) records.delete(Number(item[1]));
            records.set(next++, value);
            return Response.json({ id: next - 1 });
        }
        return new Response(null, { status: 404 });
    });
    vi.stubGlobal('fetch', requests);
    const hub = new HubClient(url, { remoteUser: 'service' });
    return { hub, records, requests, compliance: new Compliance(hub, ['demo-controls'], 'reviewer') };
}

afterEach(() => vi.unstubAllGlobals());

describe('compliance publication', () => {
    it('resolves a named architecture, validates and hashes the report, and keeps only one current finding per threat', async () => {
        const { compliance, records, requests } = mockHub();
        expect(await compliance.target(namespace, 'payment', '1.0.0')).toBe(target);
        expect(await compliance.target(namespace, '7', '1.0.0')).toBe(target);
        await expect(compliance.target(namespace, 'missing', '1.0.0')).rejects.toMatchObject({ status: 404 });
        expect(await compliance.latestReport(namespace, target)).toBeUndefined();

        const report = await compliance.run(namespace, target);
        expect(report.findings.some(entry => entry.elements.some(element => element.id === paymentDb))).toBe(true);
        const saved = [...records.values()].find(entry => entry.type === reportType)!;
        expect(saved.data).toMatchObject({
            report,
            ruleSetHash: createHash('sha256').update(JSON.stringify(rules)).digest('hex'),
            runId: expect.any(String),
        });
        expect(saved).not.toHaveProperty('applies-to');
        expect(await compliance.latestReport(namespace, target)).toEqual(report);
        await compliance.run(namespace, target);

        const findings = [...records.values()].filter(value => value.type === findingType && (value.target as string[]).includes(target));
        expect(findings).toHaveLength(assessment.data.threats.length);
        expect(records.has(3)).toBe(true);
        expect(requests.mock.calls.filter(([, init]) => init.method === 'PUT')).toHaveLength(findings.length);
    });

    it.each(['missing', 'untrusted', 'invalid'] as const)('writes nothing when the rule set is %s', async (reason) => {
        const { compliance, records, requests } = mockHub();
        if (reason === 'missing') records.delete(2);
        else if (reason === 'untrusted') records.get(2)!.createdBy = 'another-user';
        else records.get(2)!.data = {};
        await expect(compliance.run(namespace, target)).rejects.toMatchObject({ status: 422 });
        expect(requests.mock.calls.every(([, init]) => init.method === 'GET')).toBe(true);
    });

    it.each(['missing', 'wrong standard', 'ambiguous', 'invalid data'] as const)('writes nothing when the assessment is %s', async (reason) => {
        const { compliance, records, requests } = mockHub();
        if (reason === 'missing') records.delete(1);
        else if (reason === 'wrong standard') records.get(1)!.schema = 'other';
        else if (reason === 'ambiguous') records.set(4, records.get(1)!);
        else records.get(1)!.data = { ...assessment.data, methodology: 'other' };
        await expect(compliance.run(namespace, target)).rejects.toMatchObject({ status: 422 });
        expect(requests.mock.calls.every(([, init]) => init.method === 'GET')).toBe(true);
    });

    it('rejects malformed decorator targets and payloads', () => {
        expect(ruleSetDecorator(rules)).toMatchObject({ type: ruleSetType, target: [ruleSetTarget] });
        expect(() => decorator(reportType, 'run', '/some:target', {})).toThrow('Invalid decorator target');
        expect(() => decorator(reportType, 'run', target, { runId: 'run' })).toThrow('Invalid compliance decorator');
        expect(() => decorator(findingType, 'finding', target, { status: 'other' })).toThrow('Invalid compliance decorator');
    });

    it('keeps the displayed version, report and write access in the tab', async () => {
        const { compliance } = mockHub();
        const empty = complianceBlocks('1.0.0', true, undefined, 'payment-assessment');
        expect(empty.blocks).toContainEqual({ type: 'form', form: 'run' });
        const report = await compliance.run(namespace, target);
        const readOnly = complianceBlocks('1.0.0', false, report);
        expect(readOnly.blocks).not.toContainEqual({ type: 'form', form: 'run' });
        expect(JSON.stringify(readOnly)).toContain('Configuration values are not checked');
    });
});

describe('Hub requirement versions', () => {
    it('loads eligible exact versions and skips references outside the configured domain or Hub', async () => {
        const { hub, requests } = mockHub();
        const old = url + controlVersions + '/1.0.0';
        const gone = url + controlVersions + '/0.0.1';
        const namedPath = '/calm/domains/demo-controls/controls/encryption/requirement/versions/1.1.0';
        const named = 'https://public.hub.test' + namedPath;
        const original = requests.getMockImplementation()!;
        requests.mockImplementation((input, init) => input.href === old || input.pathname === namedPath
            ? Promise.resolve(Response.json({ 'framework-mappings': [{ framework: 'FINOS CCC', 'requirement-id': 'older' }] }))
            : original(input, init));
        const references = [old, gone, named, url + controlVersions + '/1.2.0',
            old + '?other=1', old + '#fragment', old.replace('hub.test', 'name@hub.test'),
            old.replace('demo-controls', 'unknown'), old.replace('hub.test', 'external.test'), 'not a URL'];
        const document = {
            ...architecture,
            nodes: [{
                ...architecture.nodes[0],
                controls: { encryption: { description: 'Encryption', requirements: references.map(
                    reference => ({ 'requirement-url': reference, config: {} })) } },
            }],
        };
        const publicHub = new HubClient(url, { bearerToken: 'service' }, 'https://public.hub.test');
        const schemas = await publicHub.requirements(document, ['demo-controls']);
        expect(schemas.map(schema => [schema.url, schema.latest])).toEqual([
            [url + controlVersions + '/1.2.0', true], [old, false], [named, false],
        ]);
        expect((requests.mock.calls[0][1].headers as Headers).get('Authorization')).toBe('Bearer service');
        expect(requests.mock.calls.map(([input]) => input.href)).toContain(gone);
        expect(requests.mock.calls.map(([input]) => input.href)).not.toContain('https://public.hub.test' + namedPath);

        requests.mockResolvedValueOnce(new Response(null, { status: 403 }));
        await expect(hub.requirements(document, ['demo-controls'])).rejects.toMatchObject({ status: 502 });
    });

    it('rejects route values that could redirect a Hub request, without sending a request', async () => {
        const { hub, requests } = mockHub();
        for (const bad of ['../x', '//evil.test', '%2e%2e', 'a/b', 'a?b', '']) {
            await expect(hub.architectureTarget(bad, '7', '1.0.0')).rejects.toMatchObject({ status: 400 });
            await expect(hub.architectureTarget(namespace, bad, '1.0.0')).rejects.toMatchObject({ status: 400 });
            await expect(hub.architectureTarget(namespace, '7', bad)).rejects.toMatchObject({ status: 400 });
            await expect(hub.decorators(bad, target, 'compliance-report')).rejects.toMatchObject({ status: 400 });
            await expect(hub.saveDecorator(bad, {})).rejects.toMatchObject({ status: 400 });
        }
        expect(requests).not.toHaveBeenCalled();
    });

    it('refuses to send a credential to another host or outside the Hub API', async () => {
        const { hub, requests } = mockHub();
        const request = (path: string) => (hub as unknown as { request(path: string): Promise<unknown> }).request(path);
        for (const path of ['//evil.test/api/calm/x', 'https://evil.test/api/calm/x', '/other/path', '/api/calm/../admin']) {
            await expect(request(path)).rejects.toMatchObject({ status: 400 });
        }
        expect(requests).not.toHaveBeenCalled();
    });
});
