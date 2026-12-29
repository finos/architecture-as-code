import { describe, expect, it } from 'vitest';
import type { Edge, Node } from 'reactflow';
import { changeType, combineCandidates, decisionNaming, labelOf, newRelationshipId, repointFlows } from './relationship-type';

const node = (id: string, data: Record<string, unknown> = {}): Node => ({ id, position: { x: 0, y: 0 }, data });
const edge = (id: string, source: string, target: string, data: Record<string, unknown>): Edge =>
    ({ id, source, target, data: { calmRelId: id, ...data } });

describe('newRelationshipId', () => {
    it('gives an id that no line and no part of the document has', () => {
        const first = newRelationshipId([], '');
        const next = newRelationshipId([edge(first, 'a', 'b', {})], '');
        expect(next).not.toBe(first);
        expect(next).toMatch(/^[0-9a-z-]+$/);
    });
});

describe('changeType', () => {
    it('gives a new id to a line that joins the id of an interacts with another actor', () => {
        const edges = [edge('a', 'x', 'y', { calmRelId: 'r', calmVariant: 'interacts' }), edge('b', 'z', 'y', { calmRelId: 'r', calmVariant: 'connects' })];
        expect(changeType(edges, 'b', 'interacts', { newId: 'n' })[1]!.data.calmRelId).toBe('n');
    });

    it('does nothing for a line that is gone', () => {
        const edges = [edge('a', 'x', 'y', {})];
        expect(changeType(edges, 'gone', 'interacts', { newId: 'n' })).toBe(edges);
    });
});

describe('values from a malformed file', () => {
    const bad = { toString: null };

    it('does not throw on a name or description that is not text', () => {
        const nodes = [node('u', { calmType: 'actor', label: bad })];
        const edges = [
            edge('r', 'u', 'w', { calmVariant: 'interacts', description: bad }),
            edge('c', 'u', 'x', { calmVariant: 'connects' }),
        ];
        expect(labelOf(nodes, 'u')).toBe('u');
        expect(combineCandidates(nodes, edges, 'c', 'u', 'x', 'not json')).toEqual([{ relId: 'r', label: 'r', lost: [] }]);
    });

    it('leaves flows with no list of transitions as they are', () => {
        const flows = [null, { transitions: 'x' }, { transitions: [null] }] as never;
        expect(repointFlows(flows, 'a', 'b')).toEqual(flows);
    });

    it('finds a decision that names a relationship, and nothing in other text', () => {
        const options = { relationships: [{ 'unique-id': 'o', 'relationship-type': { options: [null, { relationships: ['r'] }] } }] };
        expect(decisionNaming(JSON.stringify(options), 'r')).toBe('o');
        expect(decisionNaming(JSON.stringify(options), 'other')).toBeUndefined();
        expect(decisionNaming('not json', 'r')).toBeUndefined();
    });
});
