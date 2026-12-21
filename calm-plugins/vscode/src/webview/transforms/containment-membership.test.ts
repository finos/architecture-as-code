import { beforeEach, describe, expect, it } from 'vitest';
import type { Node } from 'reactflow';
import { flowToCalm, setLastParsedArch, type CalmArchitecture, type ContainmentType } from './calm-editor-transformer';
import { parseCALMData } from './calm-parser';
import { markComposed, membershipOf } from './containment-membership';
import { makeContainment } from '../utils/containment';

const node = (id: string) => ({ 'unique-id': id, 'node-type': 'system', name: id, description: id });
const rel = (id: string, type: ContainmentType, nodes: string[], extra: Record<string, unknown> = {}) =>
    ({ 'unique-id': id, ...extra, 'relationship-type': { [type]: { container: 'c', nodes } } });
const doc = (...relationships: object[]) =>
    ({ nodes: ['c', 'a', 'b'].map(node), relationships }) as CalmArchitecture;

const open = (arch: CalmArchitecture) => {
    setLastParsedArch(arch);
    return parseCALMData(arch);
};
const choose = (nodes: Node[], id: string, type: ContainmentType) =>
    nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, membershipChoice: { c: type } } } : n));
const written = (arch: CalmArchitecture) => (arch.relationships ?? []).map((r) => {
    const [[type, body]] = Object.entries(r['relationship-type'] as Record<string, { nodes: string[] }>);
    return [r['unique-id'], type, body.nodes];
});
const shown = (nodes: Node[], id: string) =>
    membershipOf(nodes.find((n) => n.id === id)!, nodes.find((n) => n.id === 'c')!, nodes.filter((n) => n.parentId === 'c'));

describe('the type of each member of a container', () => {
    beforeEach(() => setLastParsedArch(null));

    it('is read per member from a container with both types, and written back unchanged', () => {
        const arch = doc(rel('r1', 'deployed-in', ['a']), rel('r2', 'composed-of', ['b']));
        const { nodes, edges } = open(arch);

        expect([shown(nodes, 'a'), shown(nodes, 'b')]).toEqual(['deployed-in', 'composed-of']);
        expect(written(flowToCalm(nodes, edges))).toEqual([['r1', 'deployed-in', ['a']], ['r2', 'composed-of', ['b']]]);
    });

    it('moves a member to the relationship of the chosen type', () => {
        const { nodes, edges } = open(doc(rel('r1', 'deployed-in', ['a']), rel('r2', 'composed-of', ['b'])));

        const out = flowToCalm(choose(nodes, 'a', 'composed-of'), edges);

        expect(written(out)).toEqual([['r2', 'composed-of', ['b', 'a']]]);
    });

    it('adds a relationship of the chosen type when the container has none', () => {
        const { nodes, edges } = open(doc(rel('r1', 'deployed-in', ['a', 'b'])));

        const out = flowToCalm(choose(nodes, 'b', 'composed-of'), edges);

        expect(written(out)).toEqual([['r1', 'deployed-in', ['a']], ['containment-c', 'composed-of', ['b']]]);
    });

    it('changes the type of a relationship when all its members change, and keeps its fields', () => {
        const { nodes, edges } = open(doc(rel('r1', 'deployed-in', ['a'], { description: 'runs here' })));

        const out = flowToCalm(choose(nodes, 'a', 'composed-of'), edges);

        expect(written(out)).toEqual([['r1', 'composed-of', ['a']]]);
        expect(out.relationships![0]!.description).toBe('runs here');
    });

    it('does not reuse the id of a relationship that exists', () => {
        const { nodes, edges } = open(doc(rel('containment-c', 'deployed-in', ['a', 'b'])));

        const out = flowToCalm(choose(nodes, 'b', 'composed-of'), edges);

        expect(written(out).map(([id]) => id)).toEqual(['containment-c', 'containment-c-composed-of']);
    });

    it('can end the membership of one type for a member of both', () => {
        const { nodes, edges } = open(doc(rel('r1', 'deployed-in', ['a', 'b']), rel('r2', 'composed-of', ['a'])));
        expect(shown(nodes, 'a')).toBe('both');

        const out = flowToCalm(choose(nodes, 'a', 'deployed-in'), edges);

        expect(written(out)).toEqual([['r1', 'deployed-in', ['a', 'b']]]);
    });

    it('marks only the members that are part of their container', () => {
        const { nodes } = open(doc(rel('r1', 'deployed-in', ['a']), rel('r2', 'composed-of', ['b'])));

        expect(markComposed(nodes).filter((n) => n.className === 'calm-composed-member').map((n) => n.id)).toEqual(['b']);
    });

    it('gives a new member the type of the first relationship of the container', () => {
        const { nodes } = open(doc(rel('r1', 'composed-of', ['a']), rel('r2', 'deployed-in', ['b'])));
        const added: Node = { id: 'd', parentId: 'c', position: { x: 0, y: 0 }, data: { calmId: 'd' } };

        expect(membershipOf(added, nodes.find((n) => n.id === 'c')!)).toBe('composed-of');
    });

    describe('after an edit, before the file is read again', () => {
        const drop = (nodes: Node[], id: string): Node[] =>
            [...nodes, { id, type: 'system', parentId: 'c', position: { x: 0, y: 0 }, data: { calmId: id, calmType: 'system', label: id } }];

        it('gives a new member the type that the container members have now', () => {
            const { nodes, edges } = open(doc(rel('r1', 'deployed-in', ['a'], { description: 'runs here' })));
            const changed = drop(choose(nodes, 'a', 'composed-of'), 'b');

            const out = flowToCalm(changed, edges);

            expect(written(out)).toEqual([['r1', 'composed-of', ['a', 'b']]]);
            expect(out.relationships![0]!.description).toBe('runs here');
            expect(shown(changed, 'b')).toBe('composed-of');
        });

        it('does not depend on the order of the nodes', () => {
            const { nodes, edges } = open(doc(rel('r1', 'deployed-in', ['a'])));
            const [container, ...rest] = choose(nodes, 'a', 'composed-of');
            const changed = [container!, ...drop([], 'b'), ...rest];

            const [[id, type, members]] = written(flowToCalm(changed, edges)) as [[string, string, string[]]];
            expect([id, type, [...members].sort()]).toEqual(['r1', 'composed-of', ['a', 'b']]);
        });

        it('still follows the file for a container whose members have no type yet', () => {
            const { nodes, edges } = open(doc(rel('r1', 'composed-of', [])));

            expect(written(flowToCalm(drop(nodes, 'b'), edges))).toEqual([['r1', 'composed-of', ['b']]]);
        });
    });

    describe('a member that joined later', () => {
        it('keeps the type it had when it joined, when another member changes', () => {
            const { nodes, edges } = open(doc(rel('r1', 'deployed-in', ['a'], { description: 'runs here' })));
            const joined = makeContainment('c', 'b', nodes);

            const out = flowToCalm(choose(joined, 'a', 'composed-of'), edges);

            expect(written(out)).toEqual([['r1', 'composed-of', ['a']], ['containment-c', 'deployed-in', ['b']]]);
            expect(out.relationships![0]!.description).toBe('runs here');
            expect(shown(choose(joined, 'a', 'composed-of'), 'b')).toBe('deployed-in');
        });

        it('takes the type of the members when it joins a container that has changed', () => {
            const { nodes, edges } = open(doc(rel('r1', 'deployed-in', ['a'])));
            const joined = makeContainment('c', 'b', choose(nodes, 'a', 'composed-of'));

            expect(written(flowToCalm(joined, edges))).toEqual([['r1', 'composed-of', ['a', 'b']]]);
        });

        it('lets the user change its type afterwards', () => {
            const { nodes, edges } = open(doc(rel('r1', 'deployed-in', ['a'])));
            const joined = makeContainment('c', 'b', nodes);

            expect(written(flowToCalm(choose(joined, 'b', 'composed-of'), edges))).toEqual([['r1', 'deployed-in', ['a']], ['containment-c', 'composed-of', ['b']]]);
        });

        it('keeps the relationship of the former members when each moves, and gives the new member its own', () => {
            const { nodes, edges } = open(doc(rel('r1', 'deployed-in', ['a', 'b'], { description: 'runs here' })));
            const both = choose(choose(nodes, 'a', 'composed-of'), 'b', 'composed-of');

            expect(written(flowToCalm(both, edges))).toEqual([['r1', 'composed-of', ['a', 'b']]]);
        });
    });

    describe('the id of a new relationship', () => {
        it('is not the id of a relationship that the file has under either name', () => {
            const { nodes, edges } = open(doc(rel('containment-c', 'deployed-in', ['a', 'b']), { 'unique-id': 'containment-c-composed-of', 'relationship-type': { connects: { source: { node: 'a' }, destination: { node: 'b' } } } }));

            const out = flowToCalm(choose(nodes, 'b', 'composed-of'), edges);
            const ids = written(out).map(([id]) => id);

            expect(new Set(ids).size).toBe(ids.length);
            expect(ids).toContain('containment-c-composed-of-2');
        });

        it('is not the id of an edge that the canvas added', () => {
            const { nodes, edges } = open(doc(rel('r1', 'deployed-in', ['a', 'b'])));
            const added = { id: 'containment-c', source: 'a', target: 'b', data: { calmVariant: 'connects', calmRelId: 'containment-c' } };

            const out = flowToCalm(choose(nodes, 'b', 'composed-of'), [...edges, added]);
            const ids = (out.relationships ?? []).map((r) => r['unique-id']);

            expect(new Set(ids).size).toBe(ids.length);
        });
    });
});
