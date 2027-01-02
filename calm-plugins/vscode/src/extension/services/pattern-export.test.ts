import Ajv2020 from 'ajv/dist/2020';
import { describe, it, expect } from 'vitest';
import { buildArchitecturePattern } from './pattern-export';
import { CALM_META_SCHEMA_BASE_URL } from '../../core/calm-schema-release';

const NODE_REF = `${CALM_META_SCHEMA_BASE_URL}/core.json#/defs/node`;
const RELATIONSHIP_REF = `${CALM_META_SCHEMA_BASE_URL}/core.json#/defs/relationship`;

describe('buildArchitecturePattern', () => {
    it('builds a pattern for a small canvas', () => {
        const doc = {
            $schema: 'https://calm.finos.org/release/1.2/meta/calm.json',
            nodes: [
                {
                    'unique-id': 'web-app',
                    'node-type': 'webclient',
                    name: 'Web App',
                    description: 'Frontend',
                    interfaces: [{ 'unique-id': 'web-port', port: 443 }],
                    metadata: { owner: 'team-a', retired: null },
                    notes: undefined,
                },
                { 'unique-id': 'api-svc', 'node-type': 'service', name: 'API Service' },
            ],
            relationships: [
                {
                    'unique-id': 'web-to-api',
                    'relationship-type': {
                        connects: { source: { node: 'web-app' }, destination: { node: 'api-svc' } },
                    },
                },
            ],
        };

        const { fileName, json } = buildArchitecturePattern(doc, '  My App Pattern! ');

        expect(fileName).toBe('my-app-pattern.pattern.json');
        expect(JSON.parse(json)).toEqual({
            $schema: `${CALM_META_SCHEMA_BASE_URL}/calm.json`,
            $id: 'patterns/my-app-pattern.pattern.json',
            type: 'object',
            title: 'My App Pattern!',
            description: 'Pattern derived from architecture: My App Pattern!',
            properties: {
                nodes: {
                    type: 'array',
                    minItems: 2,
                    prefixItems: [
                        {
                            $ref: NODE_REF,
                            type: 'object',
                            properties: {
                                'unique-id': { const: 'web-app' },
                                'node-type': { const: 'webclient' },
                                name: { const: 'Web App' },
                                description: { const: 'Frontend' },
                                interfaces: {
                                    type: 'array',
                                    prefixItems: [
                                        {
                                            type: 'object',
                                            properties: {
                                                'unique-id': { const: 'web-port' },
                                                port: { const: 443 },
                                            },
                                        },
                                    ],
                                },
                                metadata: {
                                    type: 'object',
                                    properties: { owner: { const: 'team-a' } },
                                },
                            },
                        },
                        {
                            $ref: NODE_REF,
                            type: 'object',
                            properties: {
                                'unique-id': { const: 'api-svc' },
                                'node-type': { const: 'service' },
                                name: { const: 'API Service' },
                            },
                        },
                    ],
                },
                relationships: {
                    type: 'array',
                    minItems: 1,
                    prefixItems: [
                        {
                            $ref: RELATIONSHIP_REF,
                            type: 'object',
                            properties: {
                                'unique-id': { const: 'web-to-api' },
                                'relationship-type': {
                                    type: 'object',
                                    properties: {
                                        connects: {
                                            type: 'object',
                                            properties: {
                                                source: {
                                                    type: 'object',
                                                    properties: { node: { const: 'web-app' } },
                                                },
                                                destination: {
                                                    type: 'object',
                                                    properties: { node: { const: 'api-svc' } },
                                                },
                                            },
                                        },
                                    },
                                },
                            },
                        },
                    ],
                },
            },
            required: ['nodes', 'relationships'],
        });
    });

    it('leaves out $schema, $id and type keys of nodes and nested objects', () => {
        const doc = {
            nodes: [
                {
                    'unique-id': 'n1',
                    $schema: 'x',
                    $id: 'y',
                    type: 'z',
                    metadata: { type: 'nested', keep: true },
                },
            ],
        };

        const pattern = JSON.parse(buildArchitecturePattern(doc, 'Keys').json);

        expect(pattern.properties.nodes.prefixItems[0].properties).toEqual({
            'unique-id': { const: 'n1' },
            metadata: { type: 'object', properties: { keep: { const: true } } },
        });
    });

    it('keeps the control requirements of a node', () => {
        const doc = {
            nodes: [
                {
                    'unique-id': 'svc',
                    controls: {
                        'platform--resiliency-tier': {
                            requirements: [{ 'requirement-url': 'platform:controls:resiliency-tier' }],
                        },
                    },
                },
            ],
        };

        const pattern = JSON.parse(buildArchitecturePattern(doc, 'Controls').json);

        expect(pattern.properties.nodes.prefixItems[0].properties.controls).toEqual({
            type: 'object',
            properties: {
                'platform--resiliency-tier': {
                    type: 'object',
                    properties: {
                        requirements: {
                            type: 'array',
                            prefixItems: [
                                {
                                    type: 'object',
                                    properties: {
                                        'requirement-url': { const: 'platform:controls:resiliency-tier' },
                                    },
                                },
                            ],
                        },
                    },
                },
            },
        });
    });

    it('builds an empty pattern for an empty canvas', () => {
        const { fileName, json } = buildArchitecturePattern({}, 'Empty');
        const pattern = JSON.parse(json);

        expect(fileName).toBe('empty.pattern.json');
        expect(pattern.$schema).toBe(`${CALM_META_SCHEMA_BASE_URL}/calm.json`);
        expect(pattern.properties).toEqual({
            nodes: { type: 'array' },
            relationships: { type: 'array' },
        });
        expect(pattern.required).toEqual(['nodes', 'relationships']);
    });

    it.each([
        ['no relationships', { nodes: [{ 'unique-id': 'n' }], relationships: [] }],
        ['an empty list in a node', { nodes: [{ 'unique-id': 'n', interfaces: [] }], relationships: [] }],
        ['a null in a list', { nodes: [{ 'unique-id': 'n', metadata: [null, { tags: ['a', null] }] }], relationships: [] }],
    ])('writes a valid JSON Schema for an architecture with %s', (_name, doc) => {
        const { $schema: _schema, $id: _id, ...pattern } = JSON.parse(buildArchitecturePattern(doc, 'p').json);
        const ajv = new Ajv2020({ strict: false });
        ajv.addSchema({ $id: `${CALM_META_SCHEMA_BASE_URL}/core.json`, defs: { node: {}, relationship: {} } });

        expect(ajv.validateSchema(pattern), ajv.errorsText()).toBe(true);
        expect(ajv.validate(pattern, doc), ajv.errorsText()).toBe(true);
    });

    it('keeps the position of the items after a null in a list', () => {
        const doc = { nodes: [{ 'unique-id': 'n', metadata: [null, { owner: 'x' }] }] };

        const { properties } = JSON.parse(buildArchitecturePattern(doc, 'p').json);

        expect(properties.nodes.prefixItems[0].properties.metadata.prefixItems).toEqual([
            {},
            { type: 'object', properties: { owner: { const: 'x' } } },
        ]);
    });

    it('writes the pattern as JSON indented by two spaces', () => {
        const { json } = buildArchitecturePattern({ nodes: [], relationships: [] }, 'Format');

        expect(json).toBe(JSON.stringify(JSON.parse(json), null, 2));
    });

    it('leaves styles out, so that they can change under the pattern', () => {
        const doc = {
            nodes: [
                { 'unique-id': 'n', metadata: { owner: 'x', _style: { background: '#111111' } } },
                { 'unique-id': 'm', metadata: { 'standard-node-style': { text: '#222222' } } },
            ],
            relationships: [
                { 'unique-id': 'a', metadata: [{ 'line-style': 'dashed' }, { direction: 'none', _style: { routing: 'straight' } }] },
                { 'unique-id': 'b', metadata: { _style: { 'line-style': 'dotted' } } },
            ],
        };

        const { properties } = JSON.parse(buildArchitecturePattern(doc, 'p').json);
        const [n, m] = properties.nodes.prefixItems;
        const [a, b] = properties.relationships.prefixItems;

        expect(n.properties.metadata).toEqual({ type: 'object', properties: { owner: { const: 'x' } } });
        expect(m.properties).not.toHaveProperty('metadata');

        expect(a.properties.metadata.prefixItems).toEqual([
            { type: 'object', properties: {} },
            { type: 'object', properties: { direction: { const: 'none' } } },
        ]);
        expect(b.properties).not.toHaveProperty('metadata');
    });

    it('keeps an older style key that is data of the user, and metadata with no style', () => {
        const doc = {
            nodes: [{ 'unique-id': 'n', metadata: [{}] }, { 'unique-id': 'm', metadata: {} }],
            relationships: [
                { 'unique-id': 'a', metadata: [{ owner: 'x', routing: 'north' }, { routing: 'straight' }] },
                { 'unique-id': 'b', metadata: [] },
            ],
        };

        const { properties } = JSON.parse(buildArchitecturePattern(doc, 'p').json);
        const [n, m] = properties.nodes.prefixItems;
        const [a, b] = properties.relationships.prefixItems;

        expect(n.properties.metadata.prefixItems).toEqual([{ type: 'object', properties: {} }]);
        expect(m.properties.metadata).toEqual({ type: 'object', properties: {} });
        expect(a.properties.metadata.prefixItems).toEqual([
            { type: 'object', properties: { owner: { const: 'x' }, routing: { const: 'north' } } },
            { type: 'object', properties: {} },
        ]);
        expect(b.properties.metadata).toEqual({ type: 'array' });
    });
});

describe('buildArchitecturePattern: the file name from the title (#4274)', () => {
    it.each([
        ['Web Tier', 'web-tier'],
        ['Café', 'café'],
        ['Cafe\u0301', 'café'],
        ['服務', '服務'],
        ['支付 API', '支付-api'],
        ['हिन्दी', 'हिन्दी'],
        ['../../etc', 'etc'],
        ['!!!', 'untitled'],
        // An emoji ends in a mark that is not seen, which must not be left as the name
        ['❤️', 'untitled'],
        ['Web ❤️ Tier', 'web-tier'],
    ])('names "%s" as %s.pattern.json', (title, stem) => {
        expect(buildArchitecturePattern({}, title).fileName).toBe(`${stem}.pattern.json`);
    });
});

describe('buildArchitecturePattern with a long name (#4337)', () => {
    const fileNameOf = (name: string) => buildArchitecturePattern({}, name).fileName;

    it.each([
        ['letters', 'a'.repeat(300), `${'a'.repeat(242)}.pattern.json`],
        ['characters of three bytes', '漢'.repeat(100), `${'漢'.repeat(80)}.pattern.json`],
        // Each letter with its mark is three bytes, and is not split
        ['letters with marks', 'q\u0301'.repeat(100), `${'q\u0301'.repeat(80)}.pattern.json`],
        ['words', `${'a'.repeat(241)} b`, `${'a'.repeat(241)}.pattern.json`],
    ])('cuts a file name of %s to 255 bytes', (_, name, expected) => {
        expect(fileNameOf(name)).toBe(expected);
    });

    it('keeps the whole name as the title', () => {
        const name = 'a'.repeat(300);

        expect(JSON.parse(buildArchitecturePattern({}, name).json).title).toBe(name);
    });
});

describe('buildArchitecturePattern, links to a node definition', () => {
    const nodeOf = (node: Record<string, unknown>) =>
        JSON.parse(buildArchitecturePattern({ nodes: [node] }, 'x').json).properties.nodes.prefixItems[0].properties;

    it('leaves out the names of local files', () => {
        const node = nodeOf({ 'unique-id': 'a', 'definition-id': 'api', metadata: { 'source-standard-node': 'api' } });

        expect(Object.keys(node)).toEqual(['unique-id']);
    });

    it('keeps a CALM Reference and other metadata', () => {
        const node = nodeOf({ 'definition-id': 'acme:standards:api@1', metadata: [{ 'source-standard-node': 'api', cost: 1 }] });

        expect(node['definition-id']).toEqual({ const: 'acme:standards:api@1' });
        expect(JSON.stringify(node.metadata)).not.toContain('source-standard-node');
        expect(JSON.stringify(node.metadata)).toContain('cost');
    });
});
