import { describe, it, expect, vi, beforeEach, Mock } from 'vitest';
import * as fs from 'fs';
import { instantiate } from './instantiate'; // replace with actual relative path
import { SchemaDirectory } from '../../../schema-directory';
import { DocumentLoader } from '../../../document-loader/document-loader';

interface TestInstantiatedPattern {
    $schema: string;
    nodes: Array<Record<string, unknown>>;
    relationships: Array<Record<string, unknown>>;
    [key: string]: unknown;
}


vi.mock('fs');

vi.mock('../../../logger', () => ({
    initLogger: vi.fn(function () { return {
        info: vi.fn(),
        debug: vi.fn(),
        error: vi.fn(),
    }; })
}));

const schemaDirMocks = vi.hoisted(() => ({
    loadSchemas: vi.fn(),
    loadCurrentPatternAsSchema: vi.fn(),
    getDefinition: vi.fn()
}));

vi.mock('../../../schema-directory', () => ({
    SchemaDirectory: vi.fn(function () { return {
        loadSchemas: schemaDirMocks.loadSchemas,
        loadCurrentPatternAsSchema: schemaDirMocks.loadCurrentPatternAsSchema,
        getDefinition: schemaDirMocks.getDefinition
    }; }),
}));

async function getDefinitionMock(ref: string): Promise<object> {
    if (ref === 'schema#/defs/node') { //intentionally not using main schema as this instantiate should be generic
        return {
            required: ['node-type', 'details'],
            properties: {
                'node-type': { type: 'string' },
                'description': { type: 'string' },
                'details': {
                    type: 'object',
                    properties: {
                        arch: { type: 'string' }
                    },
                    required: ['arch']
                }
            }
        };
    }
    if (ref === 'schema#/defs/controls') {
        return {
            type: 'object',
            patternProperties: {
                '^[a-zA-Z0-9-]+$': {
                    type: 'object',
                    properties: {
                        description: { type: 'string' },
                        requirements: {
                            type: 'array',
                            items: { $ref: 'schema#/defs/details' }
                        }
                    },
                    required: ['description', 'requirements']
                }
            }
        };
    }
    if (ref === 'schema#/defs/details') {
        return{
            type: 'object',
            properties: {
                requirement: { type: 'string' },
                configUrl: { type: 'string' }
            },
            required: ['requirement', 'configUrl']
        };
    }
    return {};

}

schemaDirMocks.loadSchemas.mockImplementation(async () => {});

schemaDirMocks.loadCurrentPatternAsSchema.mockImplementation(async () => {});

schemaDirMocks.getDefinition.mockImplementation(getDefinitionMock);

describe('instantiate', () => {
    const patternPath = 'test-pattern.json';

    const patternDocument = {
        $schema: 'schema#',
        $id: 'test-pattern',
        properties: {
            nodes: {
                type: 'array',
                prefixItems: [
                    {
                        $ref: 'schema#/defs/node',
                        properties: {
                            'unique-id': { const: 'my-node' },
                            'description': { const: 'a test node' },
                            'details': {
                                type: 'object',
                                properties: {
                                    arch: { type: 'string' }
                                }
                            }
                        },
                        required: ['unique-id', 'details']
                    }
                ]
            },
            relationships: {
                type: 'array',
                prefixItems: [
                    {
                        properties: {
                            'unique-id': { const: 'rel-1' },
                            'controls': {
                                $ref: 'schema#/defs/controls',
                                properties: {
                                    security: {
                                        type: 'object',
                                        properties: {
                                            description: { const: 'security control' },
                                            requirements: {
                                                type: 'array',
                                                prefixItems: [
                                                    {
                                                        type: 'object',
                                                        $ref: 'schema#/defs/details',
                                                        properties: {
                                                            requirement: { const: 'requirement-1' }
                                                        },
                                                        required: ['configUrl']
                                                    }
                                                ]
                                            }
                                        }
                                    }
                                }
                            }
                        },
                        required: ['unique-id', 'controls']
                    }
                ]
            }
        }
    };

    beforeEach(() => {
        vi.resetModules();
        (fs.readFileSync as Mock).mockImplementation(function () { return JSON.stringify(patternDocument); });
    });

    it('instantiates architecture with correct schema', async () => {
        const pattern = JSON.parse(fs.readFileSync(patternPath, { encoding: 'utf-8' }));
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const result = await instantiate(pattern, true,  new SchemaDirectory({} as any)) as TestInstantiatedPattern;

        expect(result.$schema).toEqual('test-pattern');
    });

    it('does not reload the schema directory, which generate() has already loaded', async () => {
        schemaDirMocks.loadSchemas.mockClear();
        const pattern = JSON.parse(fs.readFileSync(patternPath, { encoding: 'utf-8' }));
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await instantiate(pattern, true, new SchemaDirectory({} as any));

        expect(schemaDirMocks.loadSchemas).not.toHaveBeenCalled();
    });

    it('instantiates nodes with schema-required and const fields', async () => {
        const pattern = JSON.parse(fs.readFileSync(patternPath, { encoding: 'utf-8' }));
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const result = await instantiate(pattern, true,  new SchemaDirectory({} as any)) as TestInstantiatedPattern;

        expect(result.nodes[0]).toEqual({
            'unique-id': 'my-node',
            'description': 'a test node',
            'node-type': '[[ NODE_TYPE ]]',
            'details': {
                arch: '[[ ARCH ]]'
            }
        });
    });

    it('instantiates nested controls with patternProperties and consts', async () => {
        const pattern = JSON.parse(fs.readFileSync(patternPath, { encoding: 'utf-8' }));
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const result = await instantiate(pattern, true,  new SchemaDirectory({} as any)) as TestInstantiatedPattern;

        expect(result.relationships[0]).toEqual({
            'unique-id': 'rel-1',
            'controls': {
                security: {
                    description: 'security control',
                    requirements: [
                        {
                            requirement: 'requirement-1',
                            'configUrl': '[[ CONFIGURL ]]',
                        }
                    ]
                }
            }
        });
    });

    it('does not hang on a slow patternProperties expression, and applies the expressions that match part of a key', async () => {
        // With RegExp, this length takes some seconds, so the test fails at its time limit and does not hang.
        const key = 'a'.repeat(28) + '!';
        const pattern = {
            properties: {
                metadata: {
                    type: 'object',
                    properties: { [key]: { type: 'object' } },
                    patternProperties: {
                        'a!': { type: 'object', properties: { part: { const: 'match' } } },
                        // Last, so that a match would replace the value above.
                        '^(a+)+$': { type: 'object', properties: { slow: { const: 'no match' } } }
                    }
                }
            }
        };

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const result = await instantiate(pattern, false, new SchemaDirectory({} as any));

        expect(result).toEqual({ metadata: { [key]: { part: 'match' } } });
    });

    it('stops when the expressions of all objects together need too much work', async () => {
        // Each match is 10% of the limit, so one object is below it and two objects are above it.
        const object = (end: string) => ({
            type: 'object',
            properties: Object.fromEntries(['b', 'c', 'd', 'e', 'f', 'g'].map((last) => ['a'.repeat(1000) + last, { type: 'object' }])),
            patternProperties: { ['(a{0,1000})'.repeat(4) + `(a{0,990})${end}`]: { type: 'object' } }
        });
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const generate = (properties: object) => instantiate({ properties }, false, new SchemaDirectory({} as any));

        await expect(generate({ first: object('x') })).resolves.toBeDefined();
        await expect(generate({ first: object('x'), second: object('y') })).rejects.toThrow('need too much work');
        await expect(generate({ second: object('y') })).resolves.toBeDefined();
    });

    it.each(['^(?!x)', '(a)\\1', '('])('names the patternProperties expression %s that it cannot use', async (expression) => {
        const pattern = {
            properties: {
                metadata: { type: 'object', properties: { a: { type: 'object' } }, patternProperties: { [expression]: { type: 'object' } } }
            }
        };

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await expect(instantiate(pattern, false, new SchemaDirectory({} as any)))
            .rejects.toThrow(`Cannot use the regular expression ${JSON.stringify(expression)}`);
    });

    it('handles missing required schema fields by generating placeholders', async () => {
        const pattern = JSON.parse(fs.readFileSync(patternPath, { encoding: 'utf-8' }));
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const result = await instantiate(pattern, true, new SchemaDirectory({} as any)) as TestInstantiatedPattern;

        expect(result.nodes[0]['node-type']).toBe('[[ NODE_TYPE ]]');
        expect((result.nodes[0]['details'] as Record<string, unknown>)['arch']).toBe('[[ ARCH ]]');
    });

    it('uses const values directly for array items', async () => {
        // Define a pattern document with an array that contains items with const values
        const patternWithConstArrayItems = {
            $schema: 'schema#',
            $id: 'test-pattern-const-array',
            properties: {
                simpleArray: {
                    type: 'array',
                    prefixItems: [
                        { const: 'string-value' },
                        { const: 42 },
                        { const: true },
                        { const: null },
                        { const: { nestedKey: 'nested-value' } },
                        {
                            type: 'object',
                            properties: {
                                key: { type: 'string' }
                            },
                            required: ['key']
                        },
                        { const: [ 'nested-array' ] },
                    ]
                }
            }
        };

        (fs.readFileSync as Mock).mockImplementation(function () { return JSON.stringify(patternWithConstArrayItems); });

        const pattern = JSON.parse(fs.readFileSync(patternPath, { encoding: 'utf-8' }));
        const result = await instantiate(pattern, true, new SchemaDirectory(null as unknown as DocumentLoader)) as TestInstantiatedPattern;

        expect(result['simpleArray']).toEqual([
            'string-value',
            42,
            true,
            null,
            { nestedKey: 'nested-value' },
            { key: '[[ KEY ]]' }, // Non-const item should be instantiated with placeholder
            ['nested-array' ]
        ]);
    });

    it('handles const values at top level properties', async () => {
        // Test pattern with top-level const properties
        const patternWithTopLevelConst = {
            $schema: 'schema#',
            $id: 'test-pattern-top-level-const',
            properties: {
                'simple-const': { const: 'simple-value' },
                'object-const': { const: { nested: 'object-value' } },
                'array-const': { const: ['array', 'value'] },
                'number-const': { const: 42 },
                'boolean-const': { const: true },
                'null-const': { const: null },
                'mixed-property': {
                    type: 'object',
                    properties: {
                        'nested-const': { const: 'nested-value' },
                        'nested-placeholder': { type: 'string' }
                    }
                }
            }
        };

        (fs.readFileSync as Mock).mockImplementation(function () { return JSON.stringify(patternWithTopLevelConst); });

        const pattern = JSON.parse(fs.readFileSync(patternPath, { encoding: 'utf-8' }));
        const result = await instantiate(pattern, true, new SchemaDirectory(null as unknown as DocumentLoader)) as TestInstantiatedPattern;

        expect(result['simple-const']).toBe('simple-value');
        expect(result['object-const']).toEqual({ nested: 'object-value' });
        expect(result['array-const']).toEqual(['array', 'value']);
        expect(result['number-const']).toBe(42);
        expect(result['boolean-const']).toBe(true);
        expect(result['null-const']).toBeNull();
        expect(result['mixed-property']).toEqual({
            'nested-const': 'nested-value',
            'nested-placeholder': '[[ NESTED_PLACEHOLDER ]]'
        });
    });
    it('emits an empty array for an array with no prefixItems', async () => {
        const patternWithUnselectedItems = {
            $schema: 'schema#',
            $id: 'test-pattern-items-only',
            properties: {
                nodes: { type: 'array', items: { oneOf: [{ properties: { 'unique-id': { const: 'cache' } } }] } },
                relationships: { type: 'array', prefixItems: [] }
            }
        };

        (fs.readFileSync as Mock).mockImplementation(function () { return JSON.stringify(patternWithUnselectedItems); });

        const pattern = JSON.parse(fs.readFileSync(patternPath, { encoding: 'utf-8' }));
        const result = await instantiate(pattern, true, new SchemaDirectory(null as unknown as DocumentLoader)) as TestInstantiatedPattern;

        expect(result.nodes).toEqual([]);
        expect(result.relationships).toEqual([]);
    });
});
