import { schemaErrors } from '../../core/validation';
import { describe, it, expect } from 'vitest';
import {
    buildStandardNodeDoc,
    generateId,
    type AttachedControl,
} from './standard-node-doc';
import type { ParsedRequirement } from '../../extension/services/requirement-parser';
import { CALM_META_SCHEMA_BASE_URL, CALM_SCHEMA_RELEASE } from '../../core/calm-schema-release';
import { CALM_SCHEMAS } from '../../core/calm-schemas';
import { buildControlEntry } from './control-metadata';
import Ajv2020 from 'ajv/dist/2020';

const parsed: ParsedRequirement = {
    identity: {
        controlId: 'security-001',
        name: 'Micro-segmentation',
        description: 'Prevent lateral movement',
    },
    properties: {
        'permit-ingress': { type: 'boolean', required: true },
    },
};

describe('generateId', () => {
    it('slugifies names to lowercase kebab-case', () => {
        expect(generateId('API Gateway')).toBe('api-gateway');
        expect(generateId('  Payments  Service ')).toBe('payments-service');
        expect(generateId('TLS1.3 Policy!')).toBe('tls1-3-policy');
    });
});

/** The errors of `value` against a Standard, with the CALM schemas that it refers to. */
function errorsOf(standard: Record<string, unknown>, value: unknown) {
    const ajv = new Ajv2020({ strict: false, validateFormats: false });
    for (const schema of CALM_SCHEMAS.get(CALM_SCHEMA_RELEASE)!) ajv.addSchema(schema);
    ajv.validate(standard, value);
    return ajv.errors ?? [];
}

const build = (controls: AttachedControl[] = [], name = 'API Gateway') => {
    const { json, fileName } = buildStandardNodeDoc({ name, nodeType: 'service', description: 'Edge gateway', controls });
    return { doc: JSON.parse(json), fileName };
};

describe('buildStandardNodeDoc', () => {
    it('builds a node Standard with no $id, whose default is the node', () => {
        const { doc, fileName } = build();

        expect(fileName).toBe('api-gateway.json');
        expect(doc).not.toHaveProperty('$id');
        expect(doc.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
        expect(doc.title).toBe('API Gateway');
        expect(doc.allOf[0].$ref).toBe(`${CALM_META_SCHEMA_BASE_URL}/core.json#/defs/node`);
        expect(doc.default).toEqual({
            'unique-id': 'api-gateway',
            'node-type': 'service',
            name: 'API Gateway',
            description: 'Edge gateway',
        });
        expect(errorsOf(doc, doc.default)).toEqual([]);
    });

    it('enforces the node type', () => {
        const { doc } = build();
        expect(errorsOf(doc, { ...doc.default, 'node-type': 'database' })).not.toEqual([]);
    });

    it.each([
        ['東京', 'untitled.json'],
        ['3scale Gateway', 'node-3scale-gateway.json'],
    ])('gives %s a file name that starts with a letter', (name, expected) => {
        expect(build([], name).fileName).toBe(expected);
    });

    it('saves a control as the Properties panel does, and enforces it', () => {
        const ref = 'security:controls:micro-segmentation@1.0.0';
        const { doc } = build([{ ref, parsed }]);

        expect(doc.default.controls['security--micro-segmentation']).toEqual(buildControlEntry(ref, parsed));
        expect(errorsOf(doc, doc.default)).toEqual([]);
        expect(errorsOf(doc, { ...doc.default, controls: undefined })).not.toEqual([]);
        const other = { description: 'x', requirements: [{ 'requirement-url': 'other', config: {} }] };
        expect(errorsOf(doc, { ...doc.default, controls: { 'security--micro-segmentation': other } })).not.toEqual([]);
    });

    it.each(['security:controls:auth', 'security:controls:auth@1.0.0', 'security:controls:auth@4c017ee'])(
        'accepts %s on a node from a Standard that names no version', (pinned) => {
            const { doc } = build([{ ref: 'security:controls:auth', parsed }]);
            const control = doc.default.controls['security--auth'];
            const node = { ...doc.default, controls: { 'security--auth': { ...control, requirements: [{ 'requirement-url': pinned, config: {} }] } } };
            expect(errorsOf(doc, node)).toEqual([]);
        });

    it.each([
        ['security:controls:auth', 'security:controls:authz'],
        ['security:controls:auth', 'security:controls:auth@'],
        ['security:controls:auth@1.0.0', 'security:controls:auth@2.0.0'],
        ['./a.json', './aXjson'],
    ])('does not accept, for %s, the requirement %s', (ref, other) => {
        const { doc } = build([{ ref, parsed }]);
        const [key, control] = Object.entries(doc.default.controls)[0]!;
        const node = { ...doc.default, controls: { [key]: { ...(control as object), requirements: [{ 'requirement-url': other, config: {} }] } } };
        expect(errorsOf(doc, node)).not.toEqual([]);
    });

    it('requires each control, and a requirement in each', () => {
        const { doc } = build([{ ref: './a.json', parsed }, { ref: './b.json', parsed }]);
        const [[key, first], [other, second]] = Object.entries(doc.default.controls) as [[string, object], [string, object]];
        const withControls = (controls: object) => errorsOf(doc, { ...doc.default, controls });

        expect(withControls({ [key]: first, [other]: second })).toEqual([]);
        expect(withControls({})).not.toEqual([]);
        expect(withControls({ [key]: first })).not.toEqual([]);
        expect(withControls({ [key]: first, [other]: { description: 'x' } })).not.toEqual([]);
        expect(withControls({ [key]: first, [other]: { description: 'x', requirements: [{ config: {} }] } })).not.toEqual([]);
    });

    it.each(['API Gateway', '東京', '3scale', '--x--', 'A_b.c'])('gives %s a file name that the host accepts', (input) => {
        const { doc, fileName } = build([], input);
        expect(fileName).toMatch(/^[a-z][a-z0-9-]*\.json$/);
        expect(fileName).toBe(`${doc.default['unique-id']}.json`);
    });

    it('records which Hub control was chosen when two have the same name', () => {
        const identity = (path: string) => ({ domain: 'security', controlName: 'auth', hubId: 'auth', path });
        const { doc } = build([
            { ref: 'security:controls:auth', parsed, identity: identity('security') },
            { ref: 'security:controls:auth', parsed, identity: identity('security/legacy') },
        ]);

        const saved = Object.values(doc.default.controls as Record<string, { hubIdentity: { path: string } }>);
        expect(saved.map((control) => control.hubIdentity.path)).toEqual(['security', 'security/legacy']);
        expect(errorsOf(doc, doc.default)).toEqual([]);
    });

    it('is a node that a document accepts', () => {
        const { doc } = build([{ ref: './gw.json', parsed }]);
        expect(schemaErrors({ nodes: [doc.default], relationships: [] })).toEqual([]);
    });
});
