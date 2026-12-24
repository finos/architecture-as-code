import { describe, expect, it } from 'vitest';
import { buildModelTree, filterModelTree } from './model-tree';

const json = JSON.stringify({
    nodes: [
        { 'unique-id': 'web', name: 'Web App', 'node-type': 'webclient' },
        { 'unique-id': 'db', name: 'Ledger', 'node-type': 'database' },
        { name: 'No Id' },
    ],
    relationships: [
        { 'unique-id': 'web-db', description: 'reads', 'relationship-type': { connects: { source: { node: 'web' }, destination: { node: 'db' } } } },
        { 'unique-id': 'zone', 'relationship-type': { 'deployed-in': { container: 'db', nodes: ['web'] } } },
    ],
    flows: [{ 'unique-id': 'pay', name: 'Payment' }],
});

const ids = (groups: ReturnType<typeof buildModelTree>) =>
    Object.fromEntries(groups.map((group) => [group.id, group.items.map((item) => item.id)]));

describe('buildModelTree', () => {
    it('lists nodes, relationships and flows in file order', () => {
        expect(ids(buildModelTree(json))).toEqual({
            nodes: ['web', 'db', 'node-2'],
            relationships: ['web-db', 'zone'],
            flows: ['pay'],
        });
    });

    it('describes the ends of a relationship by node name', () => {
        const [, relationships] = buildModelTree(json);
        expect(relationships.items[0].title).toBe('web-db\nconnects\nWeb App → Ledger\nreads');
        expect(relationships.items[1].title).toBe('zone\ndeployed-in\nLedger → Web App');
    });

    it.each(['', 'not json', 'null', '[]', '{"nodes":{}}'])('has no items for %j', (input) => {
        expect(buildModelTree(input).flatMap((group) => group.items)).toEqual([]);
    });

    it('accepts fields of the wrong type', () => {
        const groups = buildModelTree(JSON.stringify({
            nodes: [null, 3, { 'unique-id': 7, name: {}, 'node-type': [] }],
            relationships: [{ 'relationship-type': { connects: 'x' } }, { 'relationship-type': 'y' }],
        }));
        expect(ids(groups)).toEqual({ nodes: ['node-0'], relationships: ['edge-0', 'edge-1'], flows: [] });
    });
});

describe('filterModelTree', () => {
    it('matches names, ids, types and relationship ends, and drops empty groups', () => {
        expect(ids(filterModelTree(buildModelTree(json), '  LEDGER '))).toEqual({
            nodes: ['db'],
            relationships: ['web-db', 'zone'],
        });
        expect(ids(filterModelTree(buildModelTree(json), 'webclient'))).toEqual({ nodes: ['web'] });
    });

    it('returns nothing when nothing matches', () => {
        expect(filterModelTree(buildModelTree(json), 'zzz')).toEqual([]);
    });
});
