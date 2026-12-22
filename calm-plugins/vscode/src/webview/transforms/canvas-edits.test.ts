import { describe, it, expect, beforeEach } from 'vitest';
import type { Node } from 'reactflow';
import { parseCALMData } from './calm-parser';
import { flowToCalm, setLastParsedArch, type CalmArchitecture } from './calm-editor-transformer';
import { deleteDrawings, unparentDrawing, withIssueCounts, pastedNode, originalsOf, usedIdsOf } from './canvas-edits';

const node = (id: string) => ({ 'unique-id': id, 'node-type': 'system', name: id, description: id });
const deployedIn = (id: string, container: string, nodes: string[]) =>
    ({ 'unique-id': id, 'relationship-type': { 'deployed-in': { container, nodes } } });
const connects = (id: string, source: string, destination: string) =>
    ({ 'unique-id': id, 'relationship-type': { connects: { source: { node: source }, destination: { node: destination } } } });

// The canvas as App loads it: parse the file and remember it for the save
const load = (arch: CalmArchitecture) => {
    setLastParsedArch(arch);
    return parseCALMData(arch);
};
const containment = (out: CalmArchitecture) =>
    out.relationships!
        .filter((r) => (r['relationship-type'] as Record<string, unknown>)['deployed-in'])
        .map((r) => [r['unique-id'], (r['relationship-type'] as any)['deployed-in'].nodes]);
const nodeIds = (out: CalmArchitecture) => out.nodes!.map((n) => n['unique-id']);
const relIds = (out: CalmArchitecture) => out.relationships!.map((r) => r['unique-id']);
const byId = (nodes: Node[], id: string) => nodes.find((n) => n.id === id)!;
// React Flow passes the picked drawings and every drawing nested in them
const withNested = (picked: Node[], nodes: Node[]) => {
    const ids = new Set(picked.map((n) => n.id));
    for (let grew = true; grew;) {
        grew = false;
        for (const n of nodes) if (n.parentId && ids.has(n.parentId) && !ids.has(n.id)) { ids.add(n.id); grew = true; }
    }
    return nodes.filter((n) => ids.has(n.id));
};

const sharedNamespace = (): CalmArchitecture => ({
    nodes: [node('cluster-a'), node('cluster-b'), node('ns'), node('svc'), node('client')],
    relationships: [
        deployedIn('r1', 'cluster-a', ['ns']),
        deployedIn('r2', 'cluster-b', ['ns']),
        deployedIn('r3', 'ns', ['svc']),
        connects('c1', 'client', 'svc'),
    ],
});

beforeEach(() => setLastParsedArch(null));

describe('deleteDrawings', () => {
    it('keeps the nodes inside the other drawings of a deleted container', () => {
        const { nodes, edges } = load(sharedNamespace());
        const copy = nodes.find((n) => n.id !== 'ns' && n.data.calmId === 'ns')!;
        const edit = deleteDrawings(nodes, edges, withNested([copy], nodes));
        const out = flowToCalm(edit.nodes, edit.edges);
        expect(nodeIds(out)).toEqual(['cluster-a', 'cluster-b', 'ns', 'svc', 'client']);
        expect(containment(out)).toContainEqual(['r3', ['svc']]);
        expect(relIds(out)).toContain('c1');
        expect(edit.reload).toBe(true);
    });

    it('removes a membership from every drawing of it', () => {
        const { nodes, edges } = load(sharedNamespace());
        const edit = deleteDrawings(nodes, edges, [byId(nodes, 'svc')]);
        const out = flowToCalm(edit.nodes, edit.edges);
        expect(nodeIds(out)).not.toContain('svc');
        expect(edit.nodes.some((n) => n.data.calmId === 'svc')).toBe(false);
    });

    it('moves the edges of a deleted drawing to a drawing that remains', () => {
        const arch: CalmArchitecture = {
            nodes: [node('a'), node('b'), node('n'), node('client')],
            relationships: [deployedIn('r1', 'a', ['n']), deployedIn('r2', 'b', ['n']), connects('c1', 'client', 'n')],
        };
        const { nodes, edges } = load(arch);
        // The edge is on the drawing that keeps the CALM id, in b
        const edit = deleteDrawings(nodes, edges, [byId(nodes, 'n')]);
        const out = flowToCalm(edit.nodes, edit.edges);
        // b has no member left, and a containment relationship needs one
        expect(containment(out)).toEqual([['r1', ['n']]]);
        expect(relIds(out)).toContain('c1');
    });

    it('keeps a nested node that is also in a container that stays', () => {
        // s is in Y and in X, and Y is in X, so s is drawn in Y only
        const arch: CalmArchitecture = {
            nodes: [node('X'), node('Y'), node('s')],
            relationships: [deployedIn('r1', 'Y', ['s']), deployedIn('r2', 'X', ['Y', 's'])],
        };
        const { nodes, edges } = load(arch);
        const edit = deleteDrawings(nodes, edges, withNested([byId(nodes, 'Y')], nodes));
        const out = flowToCalm(edit.nodes, edit.edges);
        expect(nodeIds(out)).toEqual(['X', 's']);
        expect(containment(out)).toEqual([['r2', ['s']]]);
        // At the top level until the reload, where it was on the canvas
        const [x, y, s] = ['X', 'Y', 's'].map((id) => byId(nodes, id).position);
        expect(byId(edit.nodes, 's').position).toEqual({ x: x.x + y.x + s.x, y: x.y + y.y + s.y });
    });

    it('does not ask for a reload when no node has several drawings', () => {
        const { nodes, edges } = load({ nodes: [node('a'), node('b')], relationships: [deployedIn('r1', 'a', ['b'])] });
        expect(deleteDrawings(nodes, edges, [byId(nodes, 'b')]).reload).toBe(false);
    });
});

describe('unparentDrawing', () => {
    it('removes the membership from every drawing of it and keeps the node', () => {
        const { nodes, edges } = load(sharedNamespace());
        const copy = nodes.find((n) => n.id !== 'svc' && n.data.calmId === 'svc')!;
        const edit = unparentDrawing(nodes, edges, copy.id);
        const out = flowToCalm(edit.nodes, edit.edges);
        expect(nodeIds(out)).toContain('svc');
        expect(containment(out)).toEqual([['r1', ['ns']], ['r2', ['ns']]]);
        expect(relIds(out)).toContain('c1');
        expect(edit.reload).toBe(true);
    });

    it('moves a node out of its only container', () => {
        const { nodes, edges } = load({ nodes: [node('a'), node('b')], relationships: [deployedIn('r1', 'a', ['b'])] });
        const edit = unparentDrawing(nodes, edges, 'b');
        expect(byId(edit.nodes, 'b').parentId).toBeUndefined();
        expect(edit.reload).toBe(false);
    });
});

describe('a container that an edit empties', () => {
    const layoutOf = (out: CalmArchitecture) => (out.metadata as { _layout: Record<string, { container?: string }> })._layout;

    it('is an ordinary node again after its last member leaves, with no record of the containment', () => {
        const { nodes, edges } = load({ nodes: [node('a'), node('b')], relationships: [deployedIn('r1', 'a', ['b'])] });

        const edit = unparentDrawing(nodes, edges, 'b');
        const out = flowToCalm(edit.nodes, edit.edges);

        expect(byId(edit.nodes, 'a').type).toBe('system');
        expect(containment(out)).toEqual([]);
        expect(layoutOf(out)['a']!.container).toBeUndefined();
        expect(nodeIds(out)).toEqual(['a', 'b']);
    });

    it('is an ordinary node again after its last member is deleted', () => {
        const { nodes, edges } = load({ nodes: [node('a'), node('b')], relationships: [deployedIn('r1', 'a', ['b'])] });

        const edit = deleteDrawings(nodes, edges, [byId(nodes, 'b')]);
        const out = flowToCalm(edit.nodes, edit.edges);

        expect(byId(edit.nodes, 'a').type).toBe('system');
        expect(layoutOf(out)['a']!.container).toBeUndefined();
    });

    it('stays a container while it has another member', () => {
        const { nodes, edges } = load({ nodes: [node('a'), node('b'), node('c')], relationships: [deployedIn('r1', 'a', ['b', 'c'])] });

        const edit = unparentDrawing(nodes, edges, 'b');

        expect(byId(edit.nodes, 'a').type).toBe('container');
        expect(containment(flowToCalm(edit.nodes, edit.edges))).toEqual([['r1', ['c']]]);
    });

    it('stays a container when it was empty before the edit', () => {
        const { nodes, edges } = load({
            nodes: [node('a'), node('b')],
            metadata: { _layout: { a: { x: 0, y: 0, container: 'deployed-in' } } },
        } as CalmArchitecture);

        const edit = deleteDrawings(nodes, edges, [byId(nodes, 'b')]);

        expect(byId(edit.nodes, 'a').type).toBe('container');
        expect(layoutOf(flowToCalm(edit.nodes, edit.edges))['a']!.container).toBe('deployed-in');
    });
});

describe('withIssueCounts', () => {
    it('shows the counts of a node on every drawing of it', () => {
        const { nodes } = load(sharedNamespace());
        const counted = withIssueCounts(nodes, [
            { severity: 'error', message: 'x', nodeId: 'svc' },
            { severity: 'warning', message: 'y', nodeId: 'svc' },
            { severity: 'info', message: 'z' },
        ]);
        const svc = counted.filter((n) => n.data.calmId === 'svc');
        expect(svc).toHaveLength(2);
        expect(svc.map((n) => [n.data.validationErrors, n.data.validationWarnings])).toEqual([[1, 1], [1, 1]]);
        expect(byId(counted, 'client').data.validationErrors).toBe(0);
    });
});

describe('pastedNode', () => {
    it('makes an independent node with no memberships', () => {
        const { nodes } = load(sharedNamespace());
        const src = { ...byId(nodes, 'svc'), data: { ...byId(nodes, 'svc').data, otherParents: ['x'], 'definition-id': 'd' } };
        const pasted = pastedNode(src, 'svc-2');
        expect(pasted.id).toBe('svc-2');
        expect(pasted.parentId).toBeUndefined();
        expect(pasted.data).toEqual(expect.objectContaining({ calmId: 'svc-2', label: 'svc (copy)' }));
        expect(pasted.data.otherParents).toBeUndefined();
        expect(pasted.data['definition-id']).toBeUndefined();
    });

    it('gives pasted interfaces readable unique-ids and increments on a second paste', () => {
        const { nodes, edges } = load({
            nodes: [{
                'unique-id': 'svc',
                'node-type': 'service',
                name: 'Service',
                description: 'Service',
                interfaces: [
                    { 'unique-id': 'svc-https', protocol: 'HTTPS', port: 443 },
                    { 'unique-id': 'svc-grpc', protocol: 'gRPC' },
                ],
            } as Record<string, unknown>],
        });
        const src = byId(nodes, 'svc');

        const firstPaste = pastedNode(src, 'svc-2', usedIdsOf(nodes, edges));
        expect(firstPaste.data.interfaces).toEqual([
            { 'unique-id': 'svc-https-1', protocol: 'HTTPS', port: 443 },
            { 'unique-id': 'svc-grpc-1', protocol: 'gRPC' },
        ]);

        const secondPaste = pastedNode(src, 'svc-3', usedIdsOf([...nodes, firstPaste], edges));
        expect(secondPaste.data.interfaces).toEqual([
            { 'unique-id': 'svc-https-2', protocol: 'HTTPS', port: 443 },
            { 'unique-id': 'svc-grpc-2', protocol: 'gRPC' },
        ]);

        // Original node interfaces stay unchanged
        expect((src.data.interfaces as Array<Record<string, unknown>>).map((i) => i['unique-id'])).toEqual(['svc-https', 'svc-grpc']);
    });

    it('skips interface IDs that are already used in the architecture', () => {
        const { nodes, edges } = load({
            nodes: [
                {
                    'unique-id': 'svc',
                    'node-type': 'service',
                    name: 'Service',
                    description: 'Service',
                    interfaces: [{ 'unique-id': 'svc-https', protocol: 'HTTPS' }],
                } as Record<string, unknown>,
                {
                    'unique-id': 'other',
                    'node-type': 'service',
                    name: 'Other',
                    description: 'Other',
                    interfaces: [{ 'unique-id': 'svc-https-1', protocol: 'HTTPS' }],
                } as Record<string, unknown>,
                {
                    'unique-id': 'svc-https-2',
                    'node-type': 'service',
                    name: 'Existing Node',
                    description: 'Existing Node',
                },
            ],
        });
        const src = byId(nodes, 'svc');

        const pasted = pastedNode(src, 'svc-2', usedIdsOf(nodes, edges));
        expect(pasted.data.interfaces).toEqual([
            { 'unique-id': 'svc-https-3', protocol: 'HTTPS' },
        ]);
    });
});

describe('originalsOf', () => {
    it('gives each CALM node once, by the drawing that keeps its id', () => {
        const { nodes } = load(sharedNamespace());
        expect(originalsOf(nodes).map((n) => n.id).sort()).toEqual(['client', 'cluster-a', 'cluster-b', 'ns', 'svc']);
    });
});
