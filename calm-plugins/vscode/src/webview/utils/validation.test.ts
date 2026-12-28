import { readFileSync } from 'fs';
import { describe, it, expect } from 'vitest';
import { validateControls, validateControlConfig, validateArchitecture, type ResolvedRequirements } from './validation';
import type { ParsedRequirement } from '../../extension/services/requirement-parser';
import { requirementCacheKey } from '../panels/control-metadata';
import sampleCalm from '../../../sample.calm.json';

const URL_A = 'https://example.com/controls/gateway.requirement.json';

const requirement = (schema: Record<string, unknown>): ParsedRequirement => ({
    identity: { controlId: 'CR-1', name: 'Gateway', description: 'Gateway control' },
    properties: {},
    schema,
});

const gatewaySchema = {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: URL_A,
    type: 'object',
    properties: {
        gateway: { enum: ['Kong', 'Envoy'] },
        path: { type: 'string', pattern: '^/[a-z]+$' },
        replicas: { type: 'integer' },
    },
    required: ['gateway'],
};

const resolved: ResolvedRequirements = { [URL_A]: requirement(gatewaySchema) };

const control = (config?: Record<string, unknown>, url = URL_A) => ({
    requirements: [{ 'requirement-url': url, ...(config ? { config } : {}) }],
});

describe('validateControlConfig', () => {
    it('errors when a required property is missing', () => {
        const issues = validateControlConfig('gw', control({}), '"Svc"', 'svc-1', resolved);
        expect(issues).toEqual([{
            severity: 'error',
            message: 'Control "gw" on "Svc": property "gateway" is required',
            nodeId: 'svc-1',
            controlId: 'gw',
            path: '/controls/gw/requirements/0/config',
        }]);
    });

    it('errors when a value is not allowed by the schema enum', () => {
        const issues = validateControlConfig('gw', control({ gateway: 'Nginx' }), '"Svc"', undefined, resolved);
        expect(issues).toHaveLength(1);
        expect(issues[0].message).toBe('Control "gw" on "Svc": property "gateway" must be one of: Kong, Envoy');
    });

    it('errors for pattern and type violations', () => {
        const issues = validateControlConfig(
            'gw',
            control({ gateway: 'Kong', path: 'Health', replicas: 1.5 }),
            '"Svc"',
            undefined,
            resolved
        );
        expect(issues.map((i) => i.severity)).toEqual(['error', 'error']);
        expect(issues[0].message).toContain('property "path" must match pattern');
        expect(issues[1].message).toContain('property "replicas" must be integer');
    });

    it('passes valid config', () => {
        expect(
            validateControlConfig('gw', control({ gateway: 'Kong', path: '/health', replicas: 2 }), '"Svc"', undefined, resolved)
        ).toEqual([]);
    });

    it('warns when the requirement is not resolved', () => {
        const issues = validateControlConfig('gw', control({ gateway: 'Nginx' }), '"Svc"', 'svc-1', {});
        expect(issues).toEqual([{
            severity: 'warning',
            message: 'Requirement for control "gw" on "Svc" could not be resolved; config was not validated',
            nodeId: 'svc-1',
            controlId: 'gw',
            path: '/controls/gw/requirements/0/config',
        }]);
    });

    it('warns when the resolved requirement has no schema', () => {
        const noSchema: ParsedRequirement = { ...requirement({}), schema: undefined };
        const issues = validateControlConfig('gw', control({}), '"Svc"', undefined, { [URL_A]: noSchema });
        expect(issues).toHaveLength(1);
        expect(issues[0].severity).toBe('warning');
    });

    it('warns instead of passing when the requirement schema does not compile', () => {
        const broken = requirement({ allOf: [{ $ref: 'https://example.com/unknown.json' }] });
        const issues = validateControlConfig('gw', control({}), '"Svc"', undefined, { [URL_A]: broken });
        expect(issues).toHaveLength(1);
        expect(issues[0].severity).toBe('warning');
        expect(issues[0].message).toContain('could not be compiled');
        expect(issues[0].message).toContain('config was not validated');
    });

    it('ignores a control with no requirement-url', () => {
        expect(validateControlConfig('custom', { requirements: [{ 'requirement-url': '' }] }, '"Svc"')).toEqual([]);
        expect(validateControlConfig('custom', {}, '"Svc"')).toEqual([]);
    });

    it('leaves a config-url control to calm validate', () => {
        const ctrl = { requirements: [{ 'requirement-url': URL_A, 'config-url': 'https://example.com/config.json' }] };
        expect(validateControlConfig('gw', ctrl, '"Svc"', undefined, {})).toEqual([]);
    });

    it('checks each requirement of a control', () => {
        const URL_B = 'https://example.com/controls/tls.requirement.json';
        const tls = requirement({ type: 'object', properties: { version: { enum: ['1.3'] } } });
        const ctrl = {
            requirements: [
                { 'requirement-url': URL_A, config: { gateway: 'Kong' } },
                { 'requirement-url': URL_B, config: { version: '1.0' } },
                { 'requirement-url': URL_A, 'config-url': 'https://example.com/config.json' },
                { 'requirement-url': 'https://example.com/unknown.json', config: {} },
            ],
        };

        const issues = validateControlConfig('gw', ctrl, '"Svc"', undefined, { ...resolved, [URL_B]: tls });

        expect(issues.map(({ severity, path }) => [severity, path])).toEqual([
            ['error', '/controls/gw/requirements/1/config'],
            ['warning', '/controls/gw/requirements/3/config'],
        ]);
        expect(issues[0].message).toBe('Control "gw" on "Svc": property "version" must be one of: 1.3');
    });

    it('does not read a metadata.validation copy', () => {
        const ctrl = { ...control({}), metadata: { validation: { 'allowed-values': ['Kong'] } } };
        const issues = validateControlConfig('gw', ctrl, '"Svc"', undefined, resolved);
        expect(issues.map((i) => i.message)).toEqual(['Control "gw" on "Svc": property "gateway" is required']);
    });
});

describe('validateControlConfig with a seeded CALM Hub requirement', () => {
    // sdlc-prev-016 extends release/1.2/meta/control-requirement.json through allOf/$ref, and
    // its $schema is a Hub standard URL rather than a JSON Schema dialect.
    const seed = JSON.parse(readFileSync(
        new URL('../../../../../calm-hub/mongo/controls/finos-sdlc-common-controls/034-sdlc-prev-016-test-execution.json', import.meta.url),
        'utf8'
    ));
    const schema = seed.requirement['1-0-0'] as Record<string, unknown>;
    const ref = 'finos:controls:sdlc-prev-016';
    const hub: ResolvedRequirements = { [ref]: requirement(schema) };
    const config = { 'control-id': 'SDLC-PREV-016', name: 'Test Execution and Sign-Off', description: 'CI gate' };

    it('accepts complete config', () => {
        expect(validateControlConfig('sdlc-prev-016', control(config, ref), '"Svc"', undefined, hub)).toEqual([]);
    });

    it('errors when description is cleared', () => {
        const { description: _description, ...rest } = config;
        const issues = validateControlConfig('sdlc-prev-016', control(rest, ref), '"Svc"', undefined, hub);
        expect(issues).toHaveLength(1);
        expect(issues[0].severity).toBe('error');
        expect(issues[0].message).toContain('property "description" is required');
    });

    it('errors when a const identity field is changed', () => {
        const issues = validateControlConfig('sdlc-prev-016', control({ ...config, 'control-id': 'X' }, ref), '"Svc"', undefined, hub);
        expect(issues).toHaveLength(1);
        expect(issues[0].message).toContain('property "control-id" must be equal to constant');
    });
});

describe('validateControls', () => {
    const arch = {
        nodes: [
            { 'unique-id': 'a', name: 'Alpha', controls: { gw: control({}) } },
            { 'unique-id': 'b', name: 'Beta', controls: { gw: control({ gateway: 'Envoy' }) } },
        ],
        controls: { 'doc-gw': control({ gateway: 'Nginx' }) },
    };

    it('validates controls on every node and at the architecture level', () => {
        const issues = validateControls(arch, resolved);
        expect(issues).toHaveLength(2);
        expect(issues[0].nodeId).toBe('a');
        expect(issues[0].message).toContain('on "Alpha"');
        expect(issues[1].nodeId).toBeUndefined();
        expect(issues[1].message).toContain('on the architecture');
    });

    it('warns for each control when nothing is resolved', () => {
        const issues = validateControls(arch);
        expect(issues).toHaveLength(3);
        expect(issues.every((i) => i.severity === 'warning')).toBe(true);
    });
});

describe('sample.calm.json', () => {
    const valueSchema = (values?: string[], pattern?: string) => ({
        type: 'object',
        properties: { value: { type: 'string', ...(values ? { enum: values } : {}), ...(pattern ? { pattern } : {}) } },
        required: ['value'],
    });
    const sampleResolved: ResolvedRequirements = {
        'https://example.com/controls/api-gateway.requirement.json': requirement(valueSchema(['Kong', 'Envoy', 'AWS API GW', 'Azure API GW'])),
        'https://example.com/controls/api-security.requirement.json': requirement(valueSchema(['OAuth2', 'mTLS'])),
        'https://example.com/controls/health-api.requirement.json': requirement(valueSchema(undefined, '^/[a-z][a-z0-9/-]*$')),
        'https://example.com/controls/observability.requirement.json': requirement(valueSchema(['OpenTelemetry'])),
    };

    it('passes full CALM architecture and control validation without errors or warnings', () => {
        const issues = validateArchitecture(sampleCalm as any, sampleResolved);
        expect(issues).toEqual([]);
    });

    it('warns, and does not pass silently, when its requirements are not resolved', () => {
        const issues = validateArchitecture(sampleCalm as any);
        expect(issues).toHaveLength(4);
        expect(issues.every((i) => i.severity === 'warning')).toBe(true);
    });
});

describe('validateControlConfig with tagged controls that share a CURIE', () => {
    const CURIE = 'finos:controls:api@abc1234';
    const identity = (path: string) => ({ domain: 'finos', controlName: 'api', hubId: 'api', path });
    const needs = (prop: string) => requirement({ type: 'object', required: [prop] });
    const byIdentity: ResolvedRequirements = {
        [requirementCacheKey(CURIE, identity('team-a'))]: needs('port'),
        [requirementCacheKey(CURIE, identity('team-b'))]: needs('region'),
    };
    const tagged = (path: string, config: Record<string, unknown>) => ({
        requirements: [{ 'requirement-url': CURIE, config }],
        hubIdentity: identity(path),
    });

    it('checks each control against its own requirement', () => {
        expect(validateControlConfig('a', tagged('team-a', {}), '"Svc"', undefined, byIdentity).map((i) => i.message))
            .toEqual(['Control "a" on "Svc": property "port" is required']);
        expect(validateControlConfig('a', tagged('team-a', { port: 443 }), '"Svc"', undefined, byIdentity)).toEqual([]);
        expect(validateControlConfig('b', tagged('team-b', { port: 443 }), '"Svc"', undefined, byIdentity).map((i) => i.message))
            .toEqual(['Control "b" on "Svc": property "region" is required']);
    });

    it('uses the identity for the first requirement only', () => {
        const OTHER = 'finos:controls:other@abc1234';
        const control = tagged('team-a', { port: 443 });
        control.requirements.push({ 'requirement-url': OTHER, config: {} });

        expect(validateControlConfig('a', control, '"Svc"', undefined, { ...byIdentity, [OTHER]: needs('owner') }).map((i) => i.message))
            .toEqual(['Control "a" on "Svc": property "owner" is required']);
    });
});

describe('validateControlConfig error messages', () => {
    it('names an extra property and describes a root enum', () => {
        const closed = { [URL_A]: requirement({ type: 'object', properties: { a: {} }, additionalProperties: false }) };
        expect(validateControlConfig('c', control({ a: 1, b: 2 }), '"Svc"', undefined, closed).map((i) => i.message))
            .toEqual(['Control "c" on "Svc": property "b" is not allowed']);
        const rootEnum = { [URL_A]: requirement({ enum: [{ a: 1 }] }) };
        expect(validateControlConfig('c', control({ a: 2 }), '"Svc"', undefined, rootEnum).map((i) => i.message))
            .toEqual(['Control "c" on "Svc": config must be one of: [object Object]']);
    });

    it('still validates after the same requirement is resolved again', () => {
        const first = { [URL_A]: requirement({ ...gatewaySchema }) };
        const second = { [URL_A]: requirement({ ...gatewaySchema }) };
        expect(validateControlConfig('gw', control({}), '"Svc"', undefined, first)).toHaveLength(1);
        expect(validateControlConfig('gw', control({}), '"Svc"', undefined, second)).toHaveLength(1);
        expect(validateControlConfig('gw', control({ gateway: 'Kong' }), '"Svc"', undefined, second)).toEqual([]);
    });
});
