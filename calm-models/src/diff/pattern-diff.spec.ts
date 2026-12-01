import { describe, it, expect } from 'vitest';
import { diffPatterns, normalisePatternToInstance } from './pattern-diff.js';
import testPatterns from './fixtures/diff-test-patterns.json' with { type: 'json' };

describe('normalisePatternToInstance', () => {
    it('reduces a pattern schema to instance-shaped nodes and relationships', () => {
        const { nodes, relationships } = normalisePatternToInstance(testPatterns.basePattern);
        expect(nodes).toHaveLength(3);
        expect(relationships).toHaveLength(2);

        const gateway = nodes.find((n) => n['unique-id'] === 'api-gateway');
        expect(gateway).toEqual({
            'unique-id': 'api-gateway',
            name: 'API Gateway',
            'node-type': 'service',
        });
    });

    it('collapses const-wrapped relationship-type objects', () => {
        const { relationships } = normalisePatternToInstance(testPatterns.basePattern);
        const rel = relationships.find((r) => r['unique-id'] === 'gateway-to-payment');
        expect(rel?.['relationship-type']).toEqual({
            connects: { source: { node: 'api-gateway' }, destination: { node: 'payment-service' } },
        });
    });

    it('reads nodes nested under allOf', () => {
        const { nodes } = normalisePatternToInstance(testPatterns.allOfPattern);
        expect(nodes.map((n) => n['unique-id'])).toEqual(['api-gateway']);
    });

    it('expands oneOf decision groups into individual nodes', () => {
        const { nodes } = normalisePatternToInstance(testPatterns.decisionPattern);
        expect(nodes.map((n) => n['unique-id'])).toEqual([
            'api-gateway',
            'postgres-store',
            'dynamo-store',
        ]);
    });

    it('returns empty arrays for a non-object input', () => {
        expect(normalisePatternToInstance(null)).toEqual({ nodes: [], relationships: [] });
        expect(normalisePatternToInstance('not a pattern')).toEqual({ nodes: [], relationships: [] });
    });

    it('includes id-less but constrained nodes in the instance', () => {
        const { nodes } = normalisePatternToInstance(testPatterns.contentBasePattern);
        expect(nodes).toHaveLength(2);
        expect(nodes).toContainEqual({ 'unique-id': 'api-gateway', name: 'API Gateway', 'node-type': 'service' });
        expect(nodes).toContainEqual({ name: 'Worker', 'node-type': 'service' });
    });

    it('omits items that pin nothing comparable from the instance', () => {
        // api-gateway is pinned; the unconstrained-id node and bare $ref are dropped.
        const { nodes } = normalisePatternToInstance(testPatterns.undiffablePattern);
        expect(nodes.map((n) => n['unique-id'])).toEqual(['api-gateway']);
    });
});

describe('diffPatterns', () => {
    it('detects added nodes and relationships', () => {
        const result = diffPatterns(testPatterns.basePattern, testPatterns.additionPattern);
        expect(result.nodesAdded).toHaveLength(1);
        expect(result.nodesAdded[0]['unique-id']).toBe('audit-service');
        expect(result.edgesAdded).toHaveLength(1);
        expect(result.edgesAdded[0]['unique-id']).toBe('payment-to-audit');
    });

    it('detects removed nodes and relationships', () => {
        const result = diffPatterns(testPatterns.basePattern, testPatterns.removalPattern);
        expect(result.nodesRemoved).toHaveLength(1);
        expect(result.nodesRemoved[0]['unique-id']).toBe('user-db');
        expect(result.edgesRemoved).toHaveLength(1);
        expect(result.edgesRemoved[0]['unique-id']).toBe('payment-to-db');
    });

    it('detects modified nodes', () => {
        const result = diffPatterns(testPatterns.basePattern, testPatterns.modificationPattern);
        expect(result.nodesModified).toHaveLength(1);
        expect(result.nodesModified[0].original['unique-id']).toBe('api-gateway');
        expect(result.nodesModified[0].updated.name).toBe('API Gateway v2');
    });

    it('detects renamed nodes and excludes them from added/removed', () => {
        const result = diffPatterns(testPatterns.basePattern, testPatterns.renamePattern);
        expect(result.nodesRenamed).toHaveLength(1);
        expect(result.nodesRenamed[0].oldId).toBe('payment-service');
        expect(result.nodesRenamed[0].newId).toBe('payment-processor');
        expect(result.nodesAdded).toHaveLength(0);
        expect(result.nodesRemoved).toHaveLength(0);
    });

    it('reports no changes for identical patterns', () => {
        const result = diffPatterns(testPatterns.basePattern, testPatterns.basePattern);
        expect(result.nodesModified).toHaveLength(0);
        expect(result.nodesRenamed).toHaveLength(0);
        expect(result.edgesModified).toHaveLength(0);
        expect(result.nodesSame).toHaveLength(3);
        expect(result.edgesSame).toHaveLength(2);
    });

    it('diffs nodes inside decision groups individually', () => {
        const result = diffPatterns(testPatterns.basePattern, testPatterns.decisionPattern);
        const addedIds = result.nodesAdded.map((n) => n['unique-id']);
        expect(addedIds).toContain('postgres-store');
        expect(addedIds).toContain('dynamo-store');
    });

    it('diffs id-less constrained nodes by content', () => {
        const result = diffPatterns(testPatterns.contentBasePattern, testPatterns.contentBasePattern);
        expect(result.nodesAdded).toHaveLength(0);
        expect(result.nodesRemoved).toHaveLength(0);
        // api-gateway (by id) + Worker (by content) both unchanged.
        expect(result.nodesSame).toHaveLength(2);
    });

    it('treats reordering of identical nodes as no change', () => {
        const result = diffPatterns(testPatterns.contentBasePattern, testPatterns.contentReorderedPattern);
        expect(result.nodesAdded).toHaveLength(0);
        expect(result.nodesRemoved).toHaveLength(0);
        expect(result.nodesSame).toHaveLength(2);
    });

    it('reports a changed id-less node as remove + add, not modified', () => {
        const result = diffPatterns(testPatterns.contentBasePattern, testPatterns.contentModifiedPattern);
        expect(result.nodesModified).toHaveLength(0);
        expect(result.nodesRemoved).toContainEqual({ name: 'Worker', 'node-type': 'service' });
        expect(result.nodesAdded).toContainEqual({ name: 'Worker v2', 'node-type': 'service' });
        // api-gateway is pinned and unchanged.
        expect(result.nodesSame).toHaveLength(1);
    });

    it('counts identical id-less nodes as a multiset', () => {
        const result = diffPatterns(testPatterns.contentBasePattern, testPatterns.contentDuplicatePattern);
        // Base has one Worker, duplicate has two: exactly one Worker added.
        expect(result.nodesAdded).toEqual([{ name: 'Worker', 'node-type': 'service' }]);
        expect(result.nodesRemoved).toHaveLength(0);
    });

    it('surfaces items that pin nothing comparable under undiffableItems', () => {
        const result = diffPatterns(testPatterns.undiffablePattern, testPatterns.undiffablePattern);
        // One unconstrained-id node per side; the bare $ref is skipped silently.
        expect(result.undiffableItems?.nodes).toHaveLength(2);
        expect(result.undiffableItems?.relationships ?? []).toHaveLength(0);
    });

    it('leaves undiffableItems unset for fully-constrained patterns', () => {
        const result = diffPatterns(testPatterns.basePattern, testPatterns.additionPattern);
        expect(result.undiffableItems).toBeUndefined();
    });
});
describe('items catalogues', () => {
    it('reduces a catalogue member to an instance-shaped node', () => {
        const { nodes } = normalisePatternToInstance(testPatterns.cataloguePattern);
        expect(nodes.map((n) => n['unique-id'])).toEqual(['api-gateway', 'cache']);
    });

    it('reports a member added to a catalogue', () => {
        const result = diffPatterns(testPatterns.cataloguePattern, testPatterns.catalogueGrownPattern);
        expect(result.nodesAdded.map((n) => n['unique-id'])).toEqual(['queue']);
        expect(result.nodesRemoved).toHaveLength(0);
    });

    it('reports a member removed from a catalogue', () => {
        const result = diffPatterns(testPatterns.catalogueGrownPattern, testPatterns.cataloguePattern);
        expect(result.nodesRemoved.map((n) => n['unique-id'])).toEqual(['queue']);
        expect(result.nodesAdded).toHaveLength(0);
    });

    it('reports a changed member as modified', () => {
        const result = diffPatterns(testPatterns.cataloguePattern, testPatterns.catalogueRenamedMemberPattern);
        expect(result.nodesModified).toHaveLength(1);
        expect(result.nodesModified[0].original['unique-id']).toBe('cache');
    });

    it('reports an unchanged member as same', () => {
        const result = diffPatterns(testPatterns.cataloguePattern, testPatterns.cataloguePattern);
        expect(result.nodesSame.map((n) => n['unique-id'])).toEqual(['api-gateway', 'cache']);
    });

    it('reports a pattern that gains a catalogue', () => {
        const result = diffPatterns(testPatterns.noCataloguePattern, testPatterns.cataloguePattern);
        expect(result.nodesAdded.map((n) => n['unique-id'])).toEqual(['cache']);
    });

    it('reports a pattern that loses its catalogue', () => {
        const result = diffPatterns(testPatterns.cataloguePattern, testPatterns.noCataloguePattern);
        expect(result.nodesRemoved.map((n) => n['unique-id'])).toEqual(['cache']);
    });

    it('reads a catalogue declared on relationships, not only on nodes', () => {
        const { relationships } = normalisePatternToInstance(testPatterns.relationshipCataloguePattern);
        expect(relationships.map((r) => r['unique-id'])).toEqual(['gateway-to-service', 'gateway-to-cache']);
    });

    it('reads a catalogue declared with anyOf as well as oneOf', () => {
        const { nodes } = normalisePatternToInstance(testPatterns.anyOfCataloguePattern);
        expect(nodes.map((n) => n['unique-id'])).toEqual(['api-gateway', 'cache', 'queue']);
    });

    it('reads a catalogue declared inside an allOf branch', () => {
        const { nodes } = normalisePatternToInstance(testPatterns.allOfCataloguePattern);
        expect(nodes.map((n) => n['unique-id'])).toEqual(['api-gateway', 'cache']);
    });

    it('diffs a relationships catalogue member like any other relationship', () => {
        const result = diffPatterns(testPatterns.cataloguePattern, testPatterns.relationshipCataloguePattern);
        expect(result.edgesAdded.map((r) => r['unique-id']))
            .toEqual(['gateway-to-service', 'gateway-to-cache']);
    });

    it('ignores an items schema that declares a node directly', () => {
        const plain = {
            properties: {
                nodes: {
                    type: 'array',
                    prefixItems: [],
                    items: { properties: { 'unique-id': { const: 'ghost' } } },
                },
                relationships: { type: 'array', prefixItems: [] },
            },
        };
        expect(normalisePatternToInstance(plain).nodes).toHaveLength(0);
    });
});

describe('obligation changes', () => {
    const node = (id: string) => ({
        type: 'object',
        properties: { 'unique-id': { const: id }, 'node-type': { const: 'service' } },
    });
    const relationship = (id: string) => ({
        type: 'object',
        properties: { 'unique-id': { const: id } },
    });
    type ArraySchema = { prefixItems: unknown[]; items?: unknown; minItems?: number };
    const array = (field: ArraySchema) => ({ type: 'array', minItems: field.prefixItems.length, ...field });
    const pattern = (nodes: ArraySchema, relationships: ArraySchema = { prefixItems: [] }) => ({
        properties: {
            nodes: array(nodes),
            relationships: array(relationships),
        },
    });

    const required = pattern({ prefixItems: [node('webapp'), node('cache')] });
    const alternative = pattern({ prefixItems: [node('webapp'), { oneOf: [node('cache'), node('queue')] }] });
    const anyOfSlot = pattern({ prefixItems: [node('webapp'), { anyOf: [node('cache'), node('queue')] }] });
    const catalogue = pattern({ prefixItems: [node('webapp')], items: { anyOf: [node('cache')] } });

    it.each([
        ['required', 'catalogue', required, catalogue],
        ['catalogue', 'required', catalogue, required],
        ['required', 'alternative', required, alternative],
        ['alternative', 'required', alternative, required],
        ['alternative', 'catalogue', anyOfSlot, catalogue],
        ['catalogue', 'alternative', catalogue, anyOfSlot],
    ])('reports a node that moves from %s to %s', (from, to, a, b) => {
        const result = diffPatterns(a, b);
        expect(result.obligationChanged?.nodes).toEqual([
            { item: { 'unique-id': 'cache', 'node-type': 'service' }, from, to },
        ]);
        expect(result.nodesSame.map((n) => n['unique-id'])).toEqual(['webapp']);
    });

    it('reports a relationship that moves into a catalogue', () => {
        const a = pattern({ prefixItems: [] }, { prefixItems: [relationship('r1')] });
        const b = pattern({ prefixItems: [] }, { prefixItems: [], items: { oneOf: [relationship('r1')] } });
        const result = diffPatterns(a, b);
        expect(result.obligationChanged?.relationships).toEqual([
            { item: { 'unique-id': 'r1' }, from: 'required', to: 'catalogue' },
        ]);
        expect(result.edgesSame).toHaveLength(0);
    });

    it('reports both the obligation change and the content change of a node', () => {
        const changed = pattern({
            prefixItems: [node('webapp')],
            items: { anyOf: [{ properties: { 'unique-id': { const: 'cache' }, 'node-type': { const: 'database' } } }] },
        });
        const result = diffPatterns(required, changed);
        expect(result.nodesModified.map((m) => m.updated['unique-id'])).toEqual(['cache']);
        expect(result.obligationChanged?.nodes.map((c) => c.item['unique-id'])).toEqual(['cache']);
    });

    it('reports the strongest obligation of a node that a pattern declares twice', () => {
        const both = pattern({ prefixItems: [node('webapp'), node('cache')], items: { anyOf: [node('cache')] } });
        expect(diffPatterns(both, catalogue).obligationChanged?.nodes.map((c) => [c.from, c.to]))
            .toEqual([['required', 'catalogue']]);
        expect(diffPatterns(required, both).obligationChanged).toBeUndefined();
    });

    it('reports the obligation change of a renamed node', () => {
        const renamed = pattern({ prefixItems: [node('webapp')], items: { anyOf: [node('cache-v2')] } });
        const result = diffPatterns(required, renamed);
        expect(result.nodesRenamed.map((r) => [r.oldId, r.newId])).toEqual([['cache', 'cache-v2']]);
        expect(result.obligationChanged?.nodes).toEqual([
            { item: { 'unique-id': 'cache-v2', 'node-type': 'service' }, from: 'required', to: 'catalogue' },
        ]);
    });

    it('reports an entry that minItems no longer counts', () => {
        const fewer = pattern({ prefixItems: [node('webapp'), node('cache')], minItems: 1 });
        const result = diffPatterns(required, fewer);
        expect(result.obligationChanged?.nodes).toEqual([
            { item: { 'unique-id': 'cache', 'node-type': 'service' }, from: 'required', to: 'optional-beyond-minimum' },
        ]);
        expect(result.minItemsChanged).toEqual({ nodes: { from: 2, to: 1 } });
    });

    it('reports an entry beyond minItems that moves into a catalogue', () => {
        const beyond = pattern({ prefixItems: [node('webapp'), node('cache')], minItems: 1 });
        const result = diffPatterns(beyond, { ...catalogue, properties: { ...catalogue.properties, nodes: { ...catalogue.properties.nodes, minItems: 1 } } });
        expect(result.obligationChanged?.nodes.map((c) => [c.item['unique-id'], c.from, c.to]))
            .toEqual([['cache', 'optional-beyond-minimum', 'catalogue']]);
        expect(result.minItemsChanged).toBeUndefined();
    });

    it('treats each entry as beyond the minimum when the pattern has no minItems', () => {
        const noMin = { properties: { nodes: { type: 'array', prefixItems: [node('webapp')] } } };
        const inCatalogue = { properties: { nodes: { type: 'array', prefixItems: [], items: { anyOf: [node('webapp')] } } } };
        expect(diffPatterns(noMin, inCatalogue).obligationChanged?.nodes.map((c) => [c.from, c.to]))
            .toEqual([['optional-beyond-minimum', 'catalogue']]);
    });

    it.each(['oneOf', 'anyOf'])('treats a %s entry with one alternative as a plain entry', (keyword) => {
        const wrapped = pattern({ prefixItems: [node('webapp'), { [keyword]: [node('cache')] }] });
        const result = diffPatterns(wrapped, required);
        expect(result.obligationChanged).toBeUndefined();
        expect(result.nodesSame.map((n) => n['unique-id'])).toEqual(['webapp', 'cache']);
    });

    it('does not report a node that stays at the same obligation', () => {
        const oneOfSlot = pattern({ prefixItems: [node('webapp'), { oneOf: [node('cache'), node('queue')] }] });
        expect(diffPatterns(anyOfSlot, oneOfSlot).obligationChanged).toBeUndefined();
        expect(diffPatterns(catalogue, catalogue).obligationChanged).toBeUndefined();
    });
});

describe('minItems changes', () => {
    const node = (id: string) => ({
        type: 'object',
        properties: { 'unique-id': { const: id }, 'node-type': { const: 'service' } },
    });
    const pattern = (nodes: Record<string, unknown>, relationships: Record<string, unknown> = { prefixItems: [] }) => ({
        properties: {
            nodes: { type: 'array', ...nodes },
            relationships: { type: 'array', ...relationships },
        },
    });

    it('reports a minItems change on plain entries, and each entry it now counts', () => {
        const nodes = { prefixItems: [node('webapp'), node('cache')] };
        const result = diffPatterns(pattern({ ...nodes, minItems: 1 }), pattern({ ...nodes, minItems: 2 }));
        expect(result.minItemsChanged).toEqual({ nodes: { from: 1, to: 2 } });
        expect(result.obligationChanged?.nodes.map((c) => [c.item['unique-id'], c.from, c.to]))
            .toEqual([['cache', 'optional-beyond-minimum', 'required']]);
    });

    it.each([
        ['an alternative entry', { prefixItems: [node('webapp'), { oneOf: [node('cache'), node('queue')] }] }],
        ['a catalogue', { prefixItems: [node('webapp')], items: { anyOf: [node('cache')] } }],
    ])('reports a minItems change on %s, and no item change', (_, nodes) => {
        const result = diffPatterns(pattern({ ...nodes, minItems: 1 }), pattern({ ...nodes, minItems: 2 }));
        expect(result.minItemsChanged).toEqual({ nodes: { from: 1, to: 2 } });
        expect(result.obligationChanged).toBeUndefined();
        expect(result.nodesAdded.length + result.nodesRemoved.length + result.nodesModified.length).toBe(0);
    });

    it('reports a minItems change on relationships', () => {
        const result = diffPatterns(pattern({ prefixItems: [] }), pattern({ prefixItems: [] }, { prefixItems: [], minItems: 1 }));
        expect(result.minItemsChanged).toEqual({ relationships: { from: 0, to: 1 } });
    });

    it('reports a minItems larger than the number of prefixItems entries', () => {
        const catalogue = { prefixItems: [node('webapp')], items: { anyOf: [node('cache')] } };
        expect(diffPatterns(pattern({ ...catalogue, minItems: 1 }), pattern({ ...catalogue, minItems: 3 })).minItemsChanged)
            .toEqual({ nodes: { from: 1, to: 3 } });
    });

    it('treats a missing minItems as 0', () => {
        expect(diffPatterns(pattern({ prefixItems: [] }), pattern({ prefixItems: [], minItems: 0 })).minItemsChanged)
            .toBeUndefined();
    });

    it('uses the largest minItems when the pattern sets it in more than one place', () => {
        const split = {
            properties: { nodes: { type: 'array', prefixItems: [node('webapp')], minItems: 1 } },
            allOf: [{ properties: { nodes: { minItems: 2 } } }],
        };
        expect(diffPatterns(split, pattern({ prefixItems: [node('webapp')], minItems: 2 })).minItemsChanged).toBeUndefined();
    });
});
