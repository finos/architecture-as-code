// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Node, Edge, NodeChange, EdgeChange } from 'reactflow';
import { STANDARD_IDENTITY_METADATA_KEY } from '../extension/services/standard-identity';

// The canvas is drawn by ReactFlow, which needs a real layout. Capture its props instead,
// and play the callbacks in the order ReactFlow calls them.
type FlowProps = {
    nodes: Node[];
    edges: Edge[];
    onNodesDelete: (nodes: Node[]) => void;
    onNodesChange: (changes: NodeChange[]) => void;
    onEdgesChange: (changes: EdgeChange[]) => void;
    onNodeClick: (event: unknown, node: Node) => void;
    onDrop: (event: unknown) => void;
    onNodeDragStop: (event: unknown, node: Node, dragged: Node[]) => void;
    onNodeDrag: (event: unknown, node: Node, dragged: Node[]) => void;
    onNodeDragStart: (event: unknown, node: Node, dragged: Node[]) => void;
    onDrop: (event: unknown) => void;
    className?: string;
    onConnect: (connection: { source: string; target: string }) => void;
    onEdgeUpdate: (edge: Edge, connection: Record<string, unknown>) => void;
};
let flow: FlowProps;
// ReactFlow also gives the nodes that are dragged
const dragging = (callback: FlowProps['onNodeDragStop']) => (event: unknown, node: Node) => callback(event, node, [node]);
vi.mock('reactflow', async () => {
    const actual = await vi.importActual<typeof import('reactflow')>('reactflow');
    return {
        ...actual,
        __esModule: true,
        default: (props: FlowProps) => {
            flow = props;
            return null;
        },
        Background: () => null,
        Controls: () => null,
        MiniMap: () => null,
        useReactFlow: () => ({
            getNodes: () => flow?.nodes ?? [],
            getEdges: () => flow?.edges ?? [],
            screenToFlowPosition: (p: { x: number; y: number }) => p,
            fitView: () => undefined,
        }),
    };
});
vi.mock('html-to-image', () => ({ toSvg: vi.fn() }));
let applyPattern: (pattern: unknown, id: string) => void;
vi.mock('./panels/PatternPicker', () => ({
    PatternPicker: (props: { onApply: typeof applyPattern }) => {
        applyPattern = props.onApply;
        return null;
    },
}));
let attachControl: (ref: string, parsed: unknown) => void;
vi.mock('./panels/ControlPicker', () => ({
    ControlPicker: (props: { onAttach: typeof attachControl }) => {
        attachControl = props.onAttach;
        return null;
    },
}));

const posted: { type: string; json?: string; requestId?: string }[] = [];
const schemaRequests: { requestId: string }[] = [];
vi.stubGlobal('acquireVsCodeApi', () => ({
    postMessage: (m: { type: string; requestId?: string }) => {
        posted.push(m);
        if (m.type === 'requestSchemas') schemaRequests.push({ requestId: m.requestId! });
    },
    getState: () => undefined,
    setState: () => undefined,
}));

const { App } = await import('./App');
const { useStandardsControlsUi } = await import('./features/standards-controls/state');
const { openPatternPicker } = await import('./features/patterns/commands');

const node = (id: string) => ({ 'unique-id': id, 'node-type': 'system', name: id, description: id });
const deployedIn = (id: string, container: string, nodes: string[]) =>
    ({ 'unique-id': id, 'relationship-type': { 'deployed-in': { container, nodes } } });
const connects = (id: string, source: string, destination: string) =>
    ({ 'unique-id': id, 'relationship-type': { connects: { source: { node: source }, destination: { node: destination } } } });

let root: Root;
const open = (arch: object) => {
    (window as unknown as { __INITIAL_CALM_JSON__?: string }).__INITIAL_CALM_JSON__ = JSON.stringify(arch);
    const el = document.createElement('div');
    document.body.appendChild(el);
    act(() => {
        root = createRoot(el);
        root.render(<App />);
    });
    act(() => vi.runAllTimers());
    posted.length = 0;
};
// ReactFlow deletes the picked drawings and those nested in them. It calls onEdgesChange for the picked
// edges and the edges of those drawings, then onNodesDelete, then onNodesChange.
const deleteDrawings = (picked: string[], pickedEdges: string[] = []) => {
    const ids = new Set(picked);
    for (let grew = true; grew;) {
        grew = false;
        for (const n of flow.nodes) if (n.parentId && ids.has(n.parentId) && !ids.has(n.id)) { ids.add(n.id); grew = true; }
    }
    const deleted = flow.nodes.filter((n) => ids.has(n.id));
    const deletedEdges = flow.edges.filter((e) => pickedEdges.includes(e.id) || ids.has(e.source) || ids.has(e.target));
    act(() => {
        if (deletedEdges.length > 0) flow.onEdgesChange(deletedEdges.map((e) => ({ id: e.id, type: 'remove' })));
        flow.onNodesDelete(deleted);
        flow.onNodesChange(deleted.map((n) => ({ id: n.id, type: 'remove' })));
    });
    // Both queued saves run before React draws again
    act(() => vi.runAllTimers());
};
const saves = () => posted.filter((m) => m.type === 'canvasChanged').map((m) => JSON.parse(m.json!));
const lastSave = () => saves()[saves().length - 1];
const containment = (arch: { relationships: Record<string, any>[] }) =>
    arch.relationships.filter((r) => r['relationship-type']['deployed-in']).map((r) => [r['unique-id'], r['relationship-type']['deployed-in'].nodes]);

beforeEach(() => {
    vi.useFakeTimers();
    posted.length = 0;
});
afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
});

describe('App: edits on a canvas with copies', () => {
    const sharedNamespace = {
        nodes: [node('cluster-a'), node('cluster-b'), node('ns'), node('svc'), node('client')],
        relationships: [
            deployedIn('r1', 'cluster-a', ['ns']),
            deployedIn('r2', 'cluster-b', ['ns']),
            deployedIn('r3', 'ns', ['svc']),
            connects('c1', 'client', 'svc'),
        ],
    };

    it('saves once, keeps the nodes in the other drawings, and rebuilds the canvas', () => {
        open(sharedNamespace);
        const copy = flow.nodes.find((n) => n.id !== 'ns' && n.data.calmId === 'ns')!;
        deleteDrawings([copy.id]);

        expect(saves()).toHaveLength(1);
        const [saved] = saves();
        expect(saved.nodes.map((n: { 'unique-id': string }) => n['unique-id'])).toEqual(['cluster-a', 'cluster-b', 'ns', 'svc', 'client']);
        expect(containment(saved)).toContainEqual(['r3', ['svc']]);
        expect(saved.relationships.map((r: { 'unique-id': string }) => r['unique-id'])).toContain('c1');
        // The canvas is rebuilt from the saved file: ns is now drawn once
        expect(flow.nodes.filter((n) => n.data.calmId === 'ns')).toHaveLength(1);
        expect(Object.keys(saved.metadata._layout).every((id) => flow.nodes.some((n) => n.id === id))).toBe(true);
    });

    describe('App: clear canvas after feature extraction', () => {
        const clearButton = () => {
            const button = document.querySelector<HTMLButtonElement>('button[title="Clear the whole document"]');
            if (!button) throw new Error('Clear canvas button is missing');
            return button;
        };

        it('can cancel clearing without writing the document', () => {
            open({ nodes: [node('a')], relationships: [] });
            act(() => clearButton().click());
            const dialog = document.querySelector('[aria-label="Clear architecture"]');
            expect(dialog).not.toBeNull();
            const cancel = [...dialog!.querySelectorAll('button')].find((button) => button.textContent === 'Cancel')!;
            act(() => cancel.click());
            expect(document.querySelector('[aria-label="Clear architecture"]')).toBeNull();
            expect(flow.nodes).toHaveLength(1);
            expect(saves()).toHaveLength(0);
            act(() => clearButton().click());
            act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
            expect(document.querySelector('[aria-label="Clear architecture"]')).toBeNull();
            expect(saves()).toHaveLength(0);
        });

        it.each([
            { architecture: { nodes: [node('a')], relationships: [], metadata: { owner: 'team' }, name: 'Example' }, count: 1 },
            { architecture: { metadata: { owner: 'team' }, flows: [{ 'unique-id': 'flow', name: 'Example', description: '', transitions: [] }] }, count: 0 },
        ])('clears and restores the whole document with $count node(s) when optional features are disabled', ({ architecture, count }) => {
            const featureWindow: Window & { __CALM_ENABLED_FEATURES__?: string[] } = window;
            featureWindow.__CALM_ENABLED_FEATURES__ = [];
            try {
                open(architecture);
                act(() => clearButton().click());
                const dialog = document.querySelector('[aria-label="Clear architecture"]');
                const confirm = [...dialog!.querySelectorAll('button')].find((button) => button.textContent === 'Clear')!;
                act(() => confirm.click());
                act(() => vi.runAllTimers());
                expect(lastSave()).toEqual({});
                expect(flow.nodes).toHaveLength(0);

                act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true })));
                act(() => vi.runAllTimers());
                expect(lastSave()).toEqual(architecture);
                expect(flow.nodes).toHaveLength(count);
            } finally {
                delete featureWindow.__CALM_ENABLED_FEATURES__;
            }
        });
    });

    it('keeps a nested node that is also in a container that stays', () => {
        open({
            nodes: [node('X'), node('Y'), node('s')],
            relationships: [deployedIn('r1', 'Y', ['s']), deployedIn('r2', 'X', ['Y', 's'])],
        });
        deleteDrawings(['Y']);

        const [saved] = saves();
        expect(saved.nodes.map((n: { 'unique-id': string }) => n['unique-id'])).toEqual(['X', 's']);
        expect(containment(saved)).toEqual([['r2', ['s']]]);
        expect(flow.nodes.find((n) => n.id === 's')?.parentId).toBe('X');
    });

    it('saves once when a deleted drawing has edges', () => {
        open(sharedNamespace);
        // svc and its edge c1 go with the ns drawing that keeps the CALM id
        deleteDrawings(['ns']);

        expect(saves()).toHaveLength(1);
        expect(saves()[0].relationships.map((r: { 'unique-id': string }) => r['unique-id'])).toContain('c1');
    });

    it('removes a membership from every drawing when a copy leaves its container', () => {
        open(sharedNamespace);
        const copy = flow.nodes.find((n) => n.id !== 'svc' && n.data.calmId === 'svc')!;
        act(() => flow.onNodeClick({}, copy));
        const button = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Remove from Container')!;
        act(() => button.click());
        act(() => vi.runAllTimers());

        const saved = lastSave();
        expect(saved.nodes.map((n: { 'unique-id': string }) => n['unique-id'])).toContain('svc');
        // r3 had no other member, and a containment relationship needs one.
        expect(containment(saved).map(([id]: [string]) => id)).not.toContain('r3');
        expect(flow.nodes.filter((n) => n.data.calmId === 'svc')).toHaveLength(1);
    });

    it('keeps an edge deleted with a node deleted', () => {
        const withEdge = (arch: typeof sharedNamespace) => ({ nodes: [...arch.nodes, node('x'), node('y')], relationships: [...arch.relationships, connects('c2', 'x', 'y')] });
        // Without copies the delete saves at once; with copies it rebuilds the canvas
        const cases: [typeof sharedNamespace, string][] = [
            [{ nodes: [node('a'), node('b')], relationships: [connects('c1', 'a', 'b')] }, 'a'],
            [sharedNamespace, 'ns__in__cluster-a'],
        ];
        cases.forEach(([arch, picked], i) => {
            if (i > 0) act(() => root.unmount());
            open(withEdge(arch));
            deleteDrawings([picked], ['c2']);

            expect(flow.edges.map((e) => e.id), picked).not.toContain('c2');
            expect(lastSave().relationships.map((r: { 'unique-id': string }) => r['unique-id']), picked).not.toContain('c2');
        });
    });

    it('moves a selected edge of a deleted drawing to another drawing, as a box selection selects it', () => {
        open({
            nodes: [node('A'), node('B'), node('X'), node('client')],
            relationships: [deployedIn('r1', 'A', ['X']), deployedIn('r2', 'B', ['X']), connects('c1', 'client', 'X')],
        });
        act(() => flow.onEdgesChange([{ id: 'c1', type: 'select', selected: true }]));
        deleteDrawings(['X'], ['c1']);

        expect(lastSave().relationships.map((r: { 'unique-id': string }) => r['unique-id'])).toContain('c1');
        expect(flow.edges.map((e) => [e.source, e.target])).toEqual([['client', 'X']]);
    });

    it('keeps the edges of a nested node that the delete keeps in another container', () => {
        open({
            nodes: [node('X'), node('Y'), node('s'), node('z')],
            relationships: [deployedIn('r1', 'Y', ['s']), deployedIn('r2', 'X', ['Y', 's']), connects('c1', 's', 'z')],
        });
        // A box around Y also selects s and its edge
        act(() => flow.onEdgesChange([{ id: 'c1', type: 'select', selected: true }]));
        deleteDrawings(['Y'], ['c1']);

        expect(lastSave().relationships.map((r: { 'unique-id': string }) => r['unique-id'])).toContain('c1');
        expect(flow.edges.map((e) => [e.source, e.target])).toEqual([['s', 'z']]);
    });

    it('clears the selection when the selected drawing is deleted', () => {
        open(sharedNamespace);
        const copy = flow.nodes.find((n) => n.id !== 'ns' && n.data.calmId === 'ns')!;
        act(() => flow.onNodeClick({}, copy));
        deleteDrawings([copy.id]);
        const saved = saves().length;

        expect([...document.querySelectorAll('button')].some((b) => b.textContent === 'Remove from Container')).toBe(false);
        act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'u', ctrlKey: true, shiftKey: true })));
        act(() => vi.runAllTimers());
        expect(saves()).toHaveLength(saved);
    });

    it('keeps the selection when the delete keeps the selected node in another container', () => {
        open({
            nodes: [node('X'), node('Y'), node('s'), node('z')],
            relationships: [deployedIn('r1', 'Y', ['s']), deployedIn('r2', 'X', ['Y', 's']), connects('c1', 's', 'z')],
        });
        act(() => flow.onNodeClick({}, flow.nodes.find((n) => n.id === 's')!));
        deleteDrawings(['Y']);

        expect([...document.querySelectorAll('input')].some((i) => i.value === 's')).toBe(true);
    });

    it('clears the selection when the delete removes the selected drawing with another one', () => {
        // N is drawn in both drawings of C. Deleting one removes N from C, so both go.
        open({
            nodes: [node('P1'), node('P2'), node('C'), node('D'), node('N')],
            relationships: [deployedIn('r1', 'P1', ['C']), deployedIn('r2', 'P2', ['C']), deployedIn('r3', 'C', ['N']), deployedIn('r4', 'D', ['N'])],
        });
        const inC = flow.nodes.filter((n) => n.data.calmId === 'N' && flow.nodes.find((m) => m.id === n.parentId)?.data.calmId === 'C');
        act(() => flow.onNodeClick({}, inC[1]));
        deleteDrawings([inC[0].id]);

        expect([...document.querySelectorAll('input')].some((i) => i.value === 'N')).toBe(false);
    });

    it('keeps the selection on the same drawing when a rebuild renames it', () => {
        const removeFromContainer = () => {
            act(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Remove from Container')!.click());
            act(() => vi.runAllTimers());
        };
        const r = (id: string) => lastSave().relationships.find((x: { 'unique-id': string }) => x['unique-id'] === id)?.['relationship-type']['deployed-in'].nodes ?? [];
        open({
            nodes: [node('P1'), node('P2'), node('C'), node('D'), node('N'), node('z')],
            relationships: [deployedIn('r1', 'P1', ['C']), deployedIn('r2', 'P2', ['C']), deployedIn('r3', 'C', ['N']), deployedIn('r4', 'D', ['N'])],
        });
        // N in C in P1. The rebuild after P2 goes draws C only in P1, and renames this drawing.
        act(() => flow.onNodeClick({}, flow.nodes.find((n) => n.data.calmId === 'N' && n.parentId === 'C__in__P1')!));
        deleteDrawings(['P2']);
        deleteDrawings(['z']);

        removeFromContainer();
        expect([r('r3'), r('r4')]).toEqual([[], ['N']]);
    });

    it('keeps the selection on the same drawing when an undo brings the old drawings back', () => {
        open({ nodes: [node('C'), node('D'), node('N')], relationships: [deployedIn('r1', 'C', ['N']), deployedIn('r2', 'D', ['N'])] });
        act(() => flow.onNodeClick({}, flow.nodes.find((n) => n.data.calmId === 'N' && n.parentId === 'C')!));
        deleteDrawings(['D']);
        act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true })));
        act(() => vi.runAllTimers());

        act(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Remove from Container')!.click());
        act(() => vi.runAllTimers());
        const r = (id: string) => lastSave().relationships.find((x: { 'unique-id': string }) => x['unique-id'] === id)?.['relationship-type']['deployed-in'].nodes ?? [];
        expect([r('r1'), r('r2')]).toEqual([[], ['N']]);
    });

    it('removes the shown drawing from its container with the shortcut after a rebuild', () => {
        open({
            nodes: [node('cluster-a'), node('cluster-b'), node('cluster-c'), node('ns')],
            relationships: [deployedIn('r1', 'cluster-a', ['ns']), deployedIn('r2', 'cluster-b', ['ns']), deployedIn('r3', 'cluster-c', ['ns'])],
        });
        const copy = flow.nodes.find((n) => n.id !== 'ns' && n.data.calmId === 'ns')!;
        act(() => flow.onNodeClick({}, copy));
        const unparent = () => {
            act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'u', ctrlKey: true, shiftKey: true })));
            act(() => vi.runAllTimers());
        };
        unparent();
        expect(flow.nodes.filter((n) => n.data.calmId === 'ns')).toHaveLength(2);

        unparent();
        expect(flow.nodes.filter((n) => n.data.calmId === 'ns')).toHaveLength(1);
    });

    it('puts a node dropped in a nested container into the innermost one', () => {
        open({ nodes: [node('C'), node('N'), node('S'), node('Y')], relationships: [deployedIn('r1', 'C', ['N']), deployedIn('r2', 'N', ['S'])] });
        const byId = new Map(flow.nodes.map((n) => [n.id, n]));
        const n = byId.get('N')!;
        const at = { x: byId.get('C')!.position.x + n.position.x + 5, y: byId.get('C')!.position.y + n.position.y + 5 };

        act(() => dragging(flow.onNodeDragStop)({}, { ...byId.get('Y')!, position: at }));
        act(() => vi.runAllTimers());

        expect(flow.nodes.find((m) => m.id === 'Y')!.parentId).toBe('N');
        expect(lastSave().relationships.find((r: Record<string, any>) => r['relationship-type']['deployed-in']?.nodes.includes('Y'))['relationship-type']['deployed-in'].container).toBe('N');
    });

    it('edits the node that stays after a copy leaves its container', () => {
        open(sharedNamespace);
        const copy = flow.nodes.find((n) => n.id !== 'ns' && n.data.calmId === 'ns')!;
        act(() => flow.onNodeClick({}, copy));
        const button = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Remove from Container')!;
        act(() => button.click());
        act(() => vi.runAllTimers());
        expect(flow.nodes.some((n) => n.id === copy.id)).toBe(false);

        const input = [...document.querySelectorAll<HTMLInputElement>('input:not([aria-label])')].find((i) => i.value === 'ns')!;
        act(() => {
            input.value = 'renamed';
            input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
        });
        act(() => vi.runAllTimers());

        expect(lastSave().nodes.find((n: { 'unique-id': string }) => n['unique-id'] === 'ns').name).toBe('renamed');
    });

    it('renames every drawing when a copy is renamed', () => {
        open(sharedNamespace);
        const copy = flow.nodes.find((n) => n.id !== 'svc' && n.data.calmId === 'svc')!;
        act(() => flow.onNodeClick({}, copy));
        const input = [...document.querySelectorAll<HTMLInputElement>('input:not([aria-label])')].find((i) => i.value === 'svc')!;
        act(() => {
            input.value = 'renamed';
            input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
        });
        act(() => vi.runAllTimers());

        expect(flow.nodes.filter((n) => n.data.calmId === 'svc').map((n) => n.data.label)).toEqual(['renamed', 'renamed']);
        expect(lastSave().nodes.find((n: { 'unique-id': string }) => n['unique-id'] === 'svc').name).toBe('renamed');
    });

    it('adds the controls of a standard dropped on a copy or the original to every drawing and saves them once', () => {
        open(sharedNamespace);
        act(() => window.dispatchEvent(new MessageEvent('message', {
            data: { type: 'standardNodesLoaded', nodes: [{ id: 'std', name: 'Standard', controls: { 'rate-limit': { description: 'Limit', requirements: [] } } }] },
        })));
        const copy = flow.nodes.find((n) => n.id !== 'svc' && n.data.calmId === 'svc')!;
        document.elementsFromPoint = () => [{ closest: () => ({ getAttribute: () => copy.id }) } as unknown as Element];
        const data: Record<string, string> = {
            'application/standard-node-id': 'std',
            'application/standard-node-behaviour': 'apply-controls-on-drop',
        };
        const drop = { preventDefault: () => undefined, stopPropagation: () => undefined, clientX: 0, clientY: 0, dataTransfer: { getData: (k: string) => data[k] ?? '' } };
        act(() => flow.onDrop(drop));
        act(() => vi.runAllTimers());
        document.elementsFromPoint = () => [{ closest: () => ({ getAttribute: () => 'svc' }) } as unknown as Element];
        act(() => flow.onDrop(drop));
        act(() => vi.runAllTimers());

        expect(flow.nodes.filter((n) => n.data.calmId === 'svc').map((n) => Object.keys(n.data.controls ?? {}))).toEqual([['rate-limit'], ['rate-limit']]);
        const saved = lastSave();
        expect(saved.nodes.filter((n: { 'unique-id': string }) => n['unique-id'] === 'svc')).toHaveLength(1);
        expect(Object.keys(saved.nodes.find((n: { 'unique-id': string }) => n['unique-id'] === 'svc').controls)).toEqual(['rate-limit']);
    });

    it('adds a control attached to the second drawing to every drawing and saves it', () => {
        open(sharedNamespace);
        const copy = flow.nodes.find((n) => n.id !== 'svc' && n.data.calmId === 'svc')!;
        act(() => useStandardsControlsUi.getState().openControlPicker({ type: 'node', nodeId: copy.id }));
        act(() => attachControl('./controls/rate-limit.json', { identity: { controlId: 'rate-limit', name: 'Rate Limit', description: 'Limit' }, properties: {} }));
        act(() => vi.runAllTimers());

        const key = '---controls--rate-limit';
        expect(flow.nodes.filter((n) => n.data.calmId === 'svc').map((n) => Object.keys(n.data.controls ?? {}))).toEqual([[key], [key]]);
        expect(Object.keys(lastSave().nodes.find((n: { 'unique-id': string }) => n['unique-id'] === 'svc').controls)).toEqual([key]);
    });

    it('adds the controls to every drawing after one drop on a copy, and adds no node or relationship', () => {
        open(sharedNamespace);
        act(() => window.dispatchEvent(new MessageEvent('message', {
            data: { type: 'standardNodesLoaded', nodes: [{ id: 'std', name: 'Standard', controls: { 'rate-limit': { description: 'Limit', requirements: [] } } }] },
        })));
        const copy = flow.nodes.find((n) => n.id !== 'svc' && n.data.calmId === 'svc')!;
        document.elementsFromPoint = () => [{ closest: () => ({ getAttribute: () => copy.id }) } as unknown as Element];
        const data: Record<string, string> = { 'application/standard-node-id': 'std', 'application/standard-node-behaviour': 'apply-controls-on-drop' };
        act(() => flow.onDrop({ preventDefault: () => undefined, stopPropagation: () => undefined, clientX: 0, clientY: 0, dataTransfer: { getData: (k: string) => data[k] ?? '' } }));
        act(() => vi.runAllTimers());

        expect(flow.nodes.filter((n) => n.data.calmId === 'svc').map((n) => Object.keys(n.data.controls ?? {}))).toEqual([['rate-limit'], ['rate-limit']]);
        const saved = lastSave();
        expect(saved.nodes.map((n: { 'unique-id': string }) => n['unique-id'])).toEqual(sharedNamespace.nodes.map((n) => n['unique-id']));
        expect(saved.relationships.map((r: { 'unique-id': string }) => r['unique-id'])).toEqual(sharedNamespace.relationships.map((r) => r['unique-id']));
    });

    it('shows an attached control in the properties panel without a new selection', () => {
        open(sharedNamespace);
        const svc = flow.nodes.find((n) => n.id === 'svc')!;
        act(() => flow.onNodeClick({}, svc));
        act(() => useStandardsControlsUi.getState().openControlPicker({ type: 'node', nodeId: svc.id }));
        act(() => attachControl('./controls/rate-limit.json', { identity: { controlId: 'rate-limit', name: 'Rate Limit', description: 'Limit' }, properties: {} }));
        act(() => vi.runAllTimers());

        const section = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Controls'))!;
        expect(section.querySelector('span span')?.textContent).toBe('1');
    });

    it('drops the exact same-stem Hub standard named by the drag payload', () => {
        open({ nodes: [node('svc')], relationships: [] });
        act(() => window.dispatchEvent(new MessageEvent('message', {
            data: { type: 'standardNodesLoaded', nodes: [
                { id: 'api', name: 'Api', behaviour: 'create-node', nodeType: 'service', namespace: 'finos', sha: 'sha1', hubId: 'standards/api', tags: { path: 'standards' }, controls: { one: { description: 'one', requirements: [] } } },
                { id: 'api', name: 'Api', behaviour: 'create-node', nodeType: 'service', namespace: 'finos', sha: 'sha2', hubId: 'standards/team/api', tags: { path: 'standards/team' }, controls: { two: { description: 'two', requirements: [] } } },
            ] },
        })));
        const data: Record<string, string> = {
            'application/standard-node-id': 'api',
            'application/standard-node-identity': JSON.stringify({ hubId: 'standards/team/api', path: 'standards/team' }),
            'application/standard-node-behaviour': 'create-node',
        };
        act(() => flow.onDrop({ preventDefault: () => undefined, stopPropagation: () => undefined, clientX: 0, clientY: 0, dataTransfer: { getData: (k: string) => data[k] ?? '' } }));
        act(() => vi.runAllTimers());

        const created = flow.nodes[flow.nodes.length - 1];
        expect(created.data['definition-id']).toBe('finos:standards:api@sha2');
        expect(Object.keys(created.data.controls ?? {})).toEqual(['two']);
        expect(created.data.metadata[STANDARD_IDENTITY_METADATA_KEY]).toEqual({ hubId: 'standards/team/api', path: 'standards/team' });
        const savedNode = lastSave().nodes.find((n: { 'unique-id': string }) => n['unique-id'] === created.data.calmId);
        expect(savedNode.metadata[STANDARD_IDENTITY_METADATA_KEY]).toEqual({ hubId: 'standards/team/api', path: 'standards/team' });
        const resolve = posted.find((m) => m.type === 'resolveDefinitionId') as Record<string, string>;
        expect(resolve.hubId).toBe('standards/team/api');
        expect(resolve.path).toBe('standards/team');
    });

    it('drops the untagged standard when the drag carries no identity', () => {
        open({ nodes: [node('svc')], relationships: [] });
        act(() => window.dispatchEvent(new MessageEvent('message', {
            data: { type: 'standardNodesLoaded', nodes: [
                { id: 'api', name: 'Api Dev', behaviour: 'create-node', nodeType: 'service', namespace: 'finos', sha: 'dev-sha', hubId: 'api.dev', tags: { variant: 'dev' }, controls: { dev: { description: 'dev', requirements: [] } } },
                { id: 'api', name: 'Api', behaviour: 'create-node', nodeType: 'service', namespace: 'finos', sha: 'plain-sha', hubId: 'api', controls: { plain: { description: 'plain', requirements: [] } } },
            ] },
        })));
        const data: Record<string, string> = {
            'application/standard-node-id': 'api',
            'application/standard-node-behaviour': 'create-node',
        };
        act(() => flow.onDrop({ preventDefault: () => undefined, stopPropagation: () => undefined, clientX: 0, clientY: 0, dataTransfer: { getData: (k: string) => data[k] ?? '' } }));
        act(() => vi.runAllTimers());

        const created = flow.nodes[flow.nodes.length - 1];
        expect(created.data['definition-id']).toBe('finos:standards:api@plain-sha');
        expect(Object.keys(created.data.controls ?? {})).toEqual(['plain']);
        const resolve = posted.find((m) => m.type === 'resolveDefinitionId') as Record<string, string>;
        expect(resolve.hubId).toBeUndefined();
        expect(resolve.variant).toBeUndefined();
    });

    it('opens the standard of a node whose metadata is a list on a double-click', () => {
        open({ nodes: [{ ...node('svc'), metadata: [{ cost: 'x' }, { 'source-standard-node': 'std' }] }], relationships: [] });

        act(() => flow.onNodeDoubleClick({}, flow.nodes[0]!));
        act(() => vi.runAllTimers());

        expect(posted).toContainEqual(expect.objectContaining({ type: 'drillInto', path: 'standard-nodes/std.calm.json' }));
    });

    it('resolves a definition once per node and applies it to every drawing', () => {
        const withDefinition = {
            ...sharedNamespace,
            nodes: sharedNamespace.nodes.map((n) => (n['unique-id'] === 'svc' ? {
                ...n,
                'definition-id': 'finos:standard-nodes:svc@1',
                metadata: { [STANDARD_IDENTITY_METADATA_KEY]: { hubId: 'svc', path: 'standards/team' } },
            } : n)),
        };
        open(withDefinition);
        expect(posted.filter((m) => m.type === 'resolveDefinitionId')).toHaveLength(0);
        // open() clears what the load posted, so load again
        act(() => root.unmount());
        posted.length = 0;
        (window as unknown as { __INITIAL_CALM_JSON__?: string }).__INITIAL_CALM_JSON__ = JSON.stringify(withDefinition);
        const el = document.createElement('div');
        document.body.appendChild(el);
        act(() => {
            root = createRoot(el);
            root.render(<App />);
        });
        expect(posted.filter((m) => m.type === 'resolveDefinitionId')).toHaveLength(1);
        const resolve = posted.find((m) => m.type === 'resolveDefinitionId') as Record<string, string>;
        expect(resolve.hubId).toBe('svc');
        expect(resolve.path).toBe('standards/team');

        const controls = { 'rate-limit': { description: 'Limit', requirements: [{ 'requirement-url': 'x' }] } };
        act(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'definitionResolved', nodeId: 'svc', controls } })));
        expect(flow.nodes.filter((n) => n.data.calmId === 'svc').map((n) => n.data.controls)).toEqual([controls, controls]);
    });

    it('says so when the diagram is too large to draw a node in each of its containers', () => {
        const notice = () => document.querySelector('[role="status"]')?.textContent;
        open(sharedNamespace);
        expect(notice()).toBeUndefined();
        act(() => root.unmount());

        // Each level has two containers that are both in both containers of the level above
        const ids = Array.from({ length: 12 }, (_, k) => [`l${k}a`, `l${k}b`]);
        open({
            nodes: ids.flat().map(node),
            relationships: ids.slice(1).flatMap(([a, b], k) => [deployedIn(`r${k}a`, ids[k][0], [a, b]), deployedIn(`r${k}b`, ids[k][1], [a, b])]),
        });
        expect(notice()).toBe('This diagram is too large to draw a node in each of its containers. Each node is drawn in one container only.');

        act(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'modelUpdated', json: '', source: 'text-editor' } })));
        expect(notice()).toBeUndefined();
    });

    it('rebuilds the canvas, with the notice, when a drag into a container passes the copy limit', () => {
        // C is drawn in each of 20 containers, with 51 children: 988 copies, under the limit
        const P = Array.from({ length: 20 }, (_, i) => `P${i}`);
        const leaves = Array.from({ length: 51 }, (_, i) => `leaf${i}`);
        open({
            nodes: [...P, 'C', ...leaves, 'Y'].map(node),
            relationships: [...P.map((p, i) => deployedIn(`rp${i}`, p, ['C'])), deployedIn('rc', 'C', leaves)],
        });
        expect(document.querySelector('[role="status"]')).toBeNull();
        const byId = new Map(flow.nodes.map((n) => [n.id, n]));
        const abs = (n: Node): { x: number; y: number } => {
            const p = n.parentId ? abs(byId.get(n.parentId)!) : { x: 0, y: 0 };
            return { x: p.x + n.position.x, y: p.y + n.position.y };
        };
        // A point in C that is in none of its members, so the drop picks C
        const c = byId.get('C')!;
        const at = { x: abs(c).x + 5, y: abs(c).y + 5 };

        act(() => dragging(flow.onNodeDragStop)({}, { ...byId.get('Y')!, position: at }));
        act(() => vi.runAllTimers());

        // Y makes 20 more copies: past the limit, each node is drawn once
        expect(flow.nodes.filter((n) => n.data.calmId === 'C')).toHaveLength(1);
        expect(document.querySelector('[role="status"]')).not.toBeNull();
    });

    it('saves without a rebuild when no node has several drawings', () => {
        open({ nodes: [node('a'), node('b'), node('c')], relationships: [deployedIn('r1', 'a', ['b', 'c'])] });
        deleteDrawings(['b']);

        // The second queued save finds nothing more to write
        expect(saves()).toHaveLength(1);
    });
});

const { useCanvasStore } = await import('./stores/canvas-store');

describe('App: the node under the pointer is the drop target', () => {
    const flat = { nodes: [node('a'), node('b'), node('c')], relationships: [] as object[] };
    const centre = (id: string) => {
        const n = flow.nodes.find((m) => m.id === id)!;
        return { x: n.position.x + 20, y: n.position.y + 10 };
    };
    // `corner` is where the dragged node ends. The event has the pointer.
    const release = (id: string, corner: { x: number; y: number }, pointer: { x: number; y: number }) => {
        act(() => dragging(flow.onNodeDragStop)({ clientX: pointer.x, clientY: pointer.y }, { ...flow.nodes.find((n) => n.id === id)!, position: corner }));
        act(() => vi.runAllTimers());
    };
    const parents = () => flow.nodes.filter((n) => n.parentId).map((n) => `${n.id}<${n.parentId}`);

    it('makes a container of the node under the pointer, when the corner of the dragged node is elsewhere', () => {
        open(flat);

        release('a', { x: 3000, y: 3000 }, centre('b'));

        expect(parents()).toEqual(['a<b']);
        expect(lastSave().relationships.map((r: Record<string, any>) => r['relationship-type']['deployed-in'].container)).toEqual(['b']);
    });

    it('makes no membership when the corner of the dragged node is over a node and the pointer is not', () => {
        open(flat);
        const over = flow.nodes.find((n) => n.id === 'b')!.position;

        release('a', { x: over.x + 5, y: over.y + 5 }, { x: 3000, y: 3000 });

        expect(parents()).toEqual([]);
        expect(lastSave().relationships).toEqual([]);
    });
});

describe('App: the cursor while a node is dragged', () => {
    const composedOf = (id: string, container: string, nodes: string[]) =>
        ({ 'unique-id': id, 'relationship-type': { 'composed-of': { container, nodes } } });
    const arch = {
        nodes: [node('K'), node('a'), node('P'), node('p'), node('b'), node('c'), { ...node('who'), 'node-type': 'actor' }],
        relationships: [deployedIn('r1', 'K', ['a']), composedOf('r2', 'P', ['p'])],
    };
    const at = (id: string, extra: object = {}) => {
        const n = flow.nodes.find((m) => m.id === id)!;
        const parent = n.parentId ? flow.nodes.find((m) => m.id === n.parentId)! : undefined;
        return { clientX: (parent?.position.x ?? 0) + n.position.x + 10, clientY: (parent?.position.y ?? 0) + n.position.y + 10, ...extra };
    };
    const drag = (id: string, pointer: object) => act(() => dragging(flow.onNodeDrag)(pointer, { ...flow.nodes.find((n) => n.id === id)! }));
    const shift = (type: 'keydown' | 'keyup') => act(() => { window.dispatchEvent(new KeyboardEvent(type, { key: 'Shift', shiftKey: type === 'keydown' })); });

    it('shows the type of the membership that the drop would make, and nothing elsewhere', () => {
        open(arch);

        drag('c', at('K'));
        expect(flow.className).toBe('calm-drop-deployed-in');
        drag('c', at('P'));
        expect(flow.className).toBe('calm-drop-composed-of');
        drag('c', at('b'));
        expect(flow.className).toBe('calm-drop-deployed-in');
        drag('c', { clientX: 4000, clientY: 4000 });
        expect(flow.className).toBeUndefined();
    });

    it('shows the other type while Shift is held, also when only the key changes', () => {
        open(arch);

        shift('keydown');
        drag('c', at('K'));
        expect(flow.className).toBe('calm-drop-composed-of');
        shift('keyup');
        expect(flow.className).toBe('calm-drop-deployed-in');
        shift('keydown');
        expect(flow.className).toBe('calm-drop-composed-of');
        shift('keyup');
    });

    it('keeps the type while the canvas pans, when the mouse event that is sent again has an old Shift state', () => {
        open(arch);

        drag('c', at('K'));
        shift('keydown');
        drag('c', at('K', { shiftKey: false }));
        expect(flow.className).toBe('calm-drop-composed-of');
        act(() => dragging(flow.onNodeDragStop)(at('K', { shiftKey: false }), { ...flow.nodes.find((n) => n.id === 'c')! }));
        act(() => vi.runAllTimers());
        shift('keyup');

        const types = lastSave().relationships.map((r: Record<string, any>) => Object.keys(r['relationship-type'])[0] + ':' + Object.values<any>(r['relationship-type'])[0].nodes.join(','));
        expect(types).toContain('composed-of:c');
    });

    it('forgets Shift when the window loses focus, because the key release is not seen', () => {
        open(arch);

        shift('keydown');
        drag('c', at('K'));
        expect(flow.className).toBe('calm-drop-composed-of');
        act(() => { window.dispatchEvent(new Event('blur')); });
        expect(flow.className).toBe('calm-drop-deployed-in');
    });

    it('outlines the node that would take the dragged node, with its type, and only that node', () => {
        open(arch);
        const marked = () => flow.nodes.filter((n) => n.className?.includes('calm-drop-target')).map((n) => `${n.id}:${n.className!.match(/calm-drop-target-[a-z-]+/)![0]}`);

        drag('c', at('K'));
        expect(marked()).toEqual(['K:calm-drop-target-deployed-in']);
        shift('keydown');
        expect(marked()).toEqual(['K:calm-drop-target-composed-of']);
        shift('keyup');
        drag('c', at('b'));
        expect(marked()).toEqual(['b:calm-drop-target-deployed-in']);
        drag('c', { clientX: 4000, clientY: 4000 });
        expect(marked()).toEqual([]);
    });

    it('is not shown over an actor or over a node that is dragged', () => {
        open(arch);

        drag('c', at('who'));
        expect(flow.className).toBeUndefined();
        drag('c', at('c'));
        expect(flow.className).toBeUndefined();
    });

    it('goes when the node is dropped, and the drop makes the type that was shown', () => {
        open(arch);
        drag('c', at('K'));
        const drop = (id: string, extra: object = {}) => {
            act(() => dragging(flow.onNodeDragStop)(at('K', extra), { ...flow.nodes.find((n) => n.id === id)! }));
            act(() => vi.runAllTimers());
        };

        drop('c');

        expect(flow.className).toBeUndefined();
        expect(containment(lastSave()).find(([id]: [string]) => id === 'r1')![1]).toEqual(['a', 'c']);
    });

    it('makes the other type when Shift is held at the drop', () => {
        open(arch);

        shift('keydown');
        act(() => dragging(flow.onNodeDragStop)(at('K', { shiftKey: true }), { ...flow.nodes.find((n) => n.id === 'c')! }));
        act(() => vi.runAllTimers());
        shift('keyup');

        const types = lastSave().relationships.map((r: Record<string, any>) => Object.keys(r['relationship-type'])[0] + ':' + Object.values<any>(r['relationship-type'])[0].nodes.join(','));
        expect(types).toContain('composed-of:c');
        expect(types).toContain('deployed-in:a');
    });
});

describe('App: keyboard shortcuts', () => {
    const nested = { nodes: [node('ns'), node('svc')], relationships: [deployedIn('r1', 'ns', ['svc'])] };
    const selectSvc = () => act(() => flow.onNodeClick({}, flow.nodes.find((n) => n.id === 'svc')!));
    const svcParent = () => flow.nodes.find((n) => n.id === 'svc')?.parentId;
    const press = (key: string, shiftKey = false, target: EventTarget = window) => {
        const event = new KeyboardEvent('keydown', { key, ctrlKey: true, shiftKey, bubbles: true, cancelable: true });
        act(() => target.dispatchEvent(event));
        act(() => vi.runAllTimers());
        return event;
    };
    // svc is selected and nested, with an unparent waiting to be redone
    const openWithHistory = () => {
        open(nested);
        selectSvc();
        press('U', true);
        press('z');
        selectSvc();
        posted.length = 0;
    };
    const expectIgnored = (target?: EventTarget) => {
        for (const [key, shift] of [['z', false], ['y', false], ['Z', true], ['U', true]] as const) {
            expect(press(key, shift, target).defaultPrevented).toBe(false);
        }
        expect(saves()).toHaveLength(0);
        expect(svcParent()).toBe('ns');
    };

    afterEach(() => useCanvasStore.getState().setReadonlyMode(false));

    it('unparents the selected node on Ctrl+Shift+U with uppercase U', () => {
        open(nested);
        selectSvc();

        expect(press('U', true).defaultPrevented).toBe(true);
        expect(saves()).toHaveLength(1);
        expect(svcParent()).toBeUndefined();
    });

    it('ignores undo, redo and unparent in readonly mode', () => {
        openWithHistory();
        act(() => useCanvasStore.getState().setReadonlyMode(true));

        expectIgnored();
    });

    it('leaves undo, redo and unparent to a focused input or textarea', () => {
        openWithHistory();
        for (const tag of ['input', 'textarea']) {
            const el = document.body.appendChild(document.createElement(tag));
            expectIgnored(el);
            el.remove();
        }
    });
});

describe('App: an edit that would fail the schema', () => {
    const $schema = 'https://calm.finos.org/release/1.4/meta/calm.json';
    // A local schema that allows no relationship, so that connecting two nodes breaks a valid document
    const noRelationships = { $id: $schema, type: 'object', properties: { relationships: { maxItems: 0 } } };
    const connect = () => {
        act(() => flow.onConnect({ source: 'a', target: 'b' }));
        act(() => vi.runAllTimers());
    };
    const openWithLocalSchema = (arch: object) => {
        open(arch);
        act(() => useCanvasStore.setState({ schemaOptions: { ref: $schema, localSchemas: [noRelationships] } }));
    };

    afterEach(() => useCanvasStore.setState({ schemaOptions: { localSchemas: [] }, rejectedEdit: null, layoutNotSaved: false }));

    it('is not written, is removed from the canvas, and says why', () => {
        openWithLocalSchema({ $schema, nodes: [node('a'), node('b')], relationships: [] });
        connect();

        expect(saves()).toHaveLength(0);
        expect(flow.edges).toHaveLength(0);
        expect(document.querySelector('[role="alert"]')?.textContent).toContain('Change not made');
    });

    it('is written without the layout when only the layout breaks the schema, and says so', () => {
        const noLayout = { $id: $schema, type: 'object', properties: { metadata: { not: { required: ['_layout'] } } } };
        open({ $schema, nodes: [node('a'), node('b')], relationships: [] });
        act(() => useCanvasStore.setState({ schemaOptions: { ref: $schema, localSchemas: [noLayout] } }));
        connect();

        expect(saves()).toHaveLength(1);
        expect(saves()[0].relationships).toHaveLength(1);
        expect(saves()[0].metadata?._layout).toBeUndefined();
        act(() => flow.onNodesChange([{ id: 'a', type: 'position', position: { x: 400, y: 400 }, dragging: false }]));
        act(() => dragging(flow.onNodeDragStop)({}, flow.nodes.find((n) => n.id === 'a')!));
        act(() => vi.runAllTimers());
        expect(saves()).toHaveLength(1);
        expect(document.querySelector('[role="alert"]')?.textContent).toContain('Layout not saved');
    });

    // The host has not answered the request for the schemas of the document
    const openAwaitingSchemas = (arch: object) => {
        (window as unknown as { __INITIAL_CALM_JSON__?: string }).__INITIAL_CALM_JSON__ = JSON.stringify(arch);
        schemaRequests.length = 0;
        const el = document.body.appendChild(document.createElement('div'));
        act(() => { root = createRoot(el); root.render(<App />); });
        // Not all timers: the host has a time limit, and the reply is still to come
        act(() => vi.advanceTimersByTime(100));
        posted.length = 0;
    };
    const reply = async (request: number, schemas: object = { localSchemas: [noRelationships] }) => {
        await act(async () => {
            window.dispatchEvent(new MessageEvent('message', { data: {
                type: 'schemasResult', requestId: schemaRequests[request]!.requestId, patternSchema: $schema, ...schemas,
            } }));
        });
        act(() => vi.advanceTimersByTime(400));
    };

    it('waits for the schemas of the document, then is checked against them', async () => {
        openAwaitingSchemas({ $schema: './p.pattern.json', nodes: [node('a'), node('b')], relationships: [] });

        act(() => flow.onConnect({ source: 'a', target: 'b' }));
        act(() => vi.advanceTimersByTime(400));
        expect(saves()).toHaveLength(0);

        // The pattern is a CALM 1.4 document and a local schema of 1.4 allows no relationship
        await reply(0);

        expect(saves()).toHaveLength(0);
        expect(document.querySelector('[role="alert"]')?.textContent).toContain('Change not made');
    });

    it('draws the canvas again after a write that waited for the schemas', async () => {
        const shared = {
            $schema: './p.pattern.json',
            nodes: [node('cluster-a'), node('cluster-b'), node('ns'), node('svc'), node('client')],
            relationships: [deployedIn('r1', 'cluster-a', ['ns']), deployedIn('r2', 'cluster-b', ['ns']), deployedIn('r3', 'ns', ['svc'])],
        };
        openAwaitingSchemas(shared);
        const byId = new Map(flow.nodes.map((n) => [n.id, n]));
        const ns = flow.nodes.find((n) => n.data.calmId === 'ns')!;
        const parent = byId.get(ns.parentId!)!;
        const at = { x: parent.position.x + ns.position.x + 5, y: parent.position.y + ns.position.y + 5 };

        act(() => dragging(flow.onNodeDragStop)({}, { ...flow.nodes.find((n) => n.id === 'client')!, position: at }));
        act(() => vi.advanceTimersByTime(400));
        expect(saves()).toHaveLength(0);

        await reply(0, { localSchemas: [] });

        expect(saves()).toHaveLength(1);
        // Rebuilt from the saved file: client is drawn in each copy of ns
        expect(flow.nodes.filter((n) => n.data.calmId === 'client').map((n) => n.parentId).sort()).toEqual(['ns', 'ns__in__cluster-a']);
    });

    it('drops a pattern applied before the schemas arrived when the document reloads', async () => {
        const pattern = { nodes: [node('from-pattern')], relationships: [] };
        openAwaitingSchemas({ $schema: './p.pattern.json', nodes: [node('a')], relationships: [] });

        act(() => openPatternPicker.emit('apply'));
        act(() => applyPattern(pattern, 'p1'));
        // The user edits the file in the text editor
        act(() => window.dispatchEvent(new MessageEvent('message', { data: {
            type: 'modelUpdated', source: 'file', json: JSON.stringify({ $schema: './p.pattern.json', nodes: [node('a'), node('typed')], relationships: [] }),
        } })));
        await reply(0, { localSchemas: [] });
        await reply(1, { localSchemas: [] });

        expect(saves()).toHaveLength(0);
        expect(flow.nodes.map((n) => n.id).sort()).toEqual(['a', 'typed']);
    });

    it('applies a pattern to the canvas as it is when the schemas arrive', async () => {
        const pattern = { nodes: [node('from-pattern')], relationships: [] };
        openAwaitingSchemas({ $schema: './p.pattern.json', nodes: [node('a'), node('b')], relationships: [] });

        act(() => openPatternPicker.emit('apply'));
        act(() => applyPattern(pattern, 'p1'));
        // The user draws a connection while the host reads the schemas
        act(() => flow.onConnect({ source: 'a', target: 'b' }));
        await reply(0, { localSchemas: [] });

        const last = lastSave();
        expect(last.nodes.map((n: { 'unique-id': string }) => n['unique-id'])).toEqual(['a', 'b', 'from-pattern']);
        expect(last.relationships).toHaveLength(1);
    });

    it('is written when the document already fails the schema', () => {
        openWithLocalSchema({ $schema, nodes: [node('a'), node('b')], relationships: [connects('c', 'b', 'a')] });
        connect();

        expect(saves()).toHaveLength(1);
        expect(document.querySelector('[role="alert"]')).toBeNull();
    });

    // The canvas draws the document with `_layout`, which the file does not have and this schema rejects
    it('refuses a pattern that the file cannot record, although the drawing already fails the schema', () => {
        const ownerOnly = { $id: $schema, type: 'object', properties: { metadata: { type: 'array', items: { type: 'object', additionalProperties: false, properties: { owner: {} } } } } };
        open({ $schema, nodes: [node('a')], relationships: [], metadata: [{ owner: 'team' }] });
        act(() => useCanvasStore.setState({ schemaOptions: { ref: $schema, localSchemas: [ownerOnly] } }));

        act(() => openPatternPicker.emit('apply'));
        act(() => applyPattern({ nodes: [node('from-pattern')], relationships: [] }, 'p1'));
        act(() => vi.runAllTimers());

        expect(saves()).toHaveLength(0);
        expect(document.querySelector('[role="alert"]')?.textContent).toContain('Change not made');
    });
});

describe('App: list metadata in a document that names a pattern', () => {
    const $schema = 'https://example.com/pattern.json';
    const file = (metadata: unknown) => ({ $schema, nodes: [node('a'), node('b')], relationships: [], metadata });
    const move = () => {
        act(() => flow.onNodesChange([{ id: 'a', type: 'position', position: { x: 400, y: 400 }, dragging: false }]));
        act(() => dragging(flow.onNodeDragStop)({}, flow.nodes.find((n) => n.id === 'a')!));
        act(() => vi.runAllTimers());
    };
    const notice = () => document.querySelector('[role="alert"]')?.textContent ?? '';

    afterEach(() => useCanvasStore.setState({ rejectedEdit: null, layoutNotSaved: false }));

    it('gets no layout when a node moves, and says so', () => {
        open(file([{ owner: 'team' }]));
        move();

        expect(saves()).toHaveLength(0);
        expect(notice()).toContain('Layout not saved');
    });

    it('gets the model edit without a layout when a node is deleted', () => {
        open(file([{ owner: 'team' }]));
        deleteDrawings(['a']);

        expect(saves().at(-1).nodes).toEqual([node('b')]);
        expect(saves().at(-1).metadata).toEqual([{ owner: 'team' }]);
        expect(notice()).toContain('Layout not saved');
    });

    it.each([
        ['a list', [{ owner: 'team' }], [{ owner: 'team', patterns: ['p1'] }], false],
        ['an empty list', [], [{ patterns: ['p1'] }], true],
    ])('records an applied pattern without a layout in %s', (_form, metadata, written, told) => {
        open(file(metadata));
        act(() => openPatternPicker.emit('apply'));
        act(() => applyPattern({ nodes: [node('from-pattern')], relationships: [] }, 'p1'));
        act(() => vi.runAllTimers());

        expect(saves()[0].nodes).toHaveLength(3);
        for (const saved of saves()) expect(saved.metadata).toEqual(written);
        // A list with items gets no layout from a pattern, so there is nothing to tell
        if (told) expect(notice()).toContain('Layout not saved');
    });

    it('updates a layout that the file has', () => {
        open(file([{ _layout: { a: { x: 0, y: 0 }, b: { x: 200, y: 0 } } }]));
        move();

        expect(saves().at(-1).metadata[0]._layout.a).toEqual({ x: 400, y: 400 });
    });
});

describe('App: a save right after an edit', () => {
    // Each App that this file mounted listens for messages, so each message can come more than once
    const sent = () => [...new Set(posted.map((m) => m.type))];
    const save = () => {
        posted.length = 0;
        act(() => { window.dispatchEvent(new MessageEvent('message', { data: { type: 'saveRequested', requestId: 7 } })); });
        // Far less than the delay of any edit
        act(() => vi.advanceTimersByTime(1));
    };
    const positionOf = (json: string) => JSON.parse(json).metadata._layout.a;

    it.each([
        ['a move by the keyboard', { type: 'position', position: { x: 400, y: 400 }, dragging: false }, { x: 400, y: 400 }],
        ['a resize', { type: 'dimensions', resizing: true, updateStyle: true, dimensions: { width: 90, height: 90 } }, { w: 90, h: 90 }],
    ])('writes %s before it asks for the save', (_edit, change, expected) => {
        open({ nodes: [node('a'), node('b')], relationships: [], metadata: { _layout: { a: { x: 0, y: 0 }, b: { x: 200, y: 0 } } } });
        act(() => flow.onNodesChange([{ id: 'a', ...change } as any]));
        save();

        expect(sent()).toEqual(['canvasChanged', 'saveDocument']);
        expect(positionOf(posted[0]!.json!)).toMatchObject(expected);
    });

    it('asks for the save at once when no edit waits', () => {
        open({ nodes: [node('a')], relationships: [] });
        save();

        expect(sent()).toEqual(['saveDocument']);
    });
});

describe('App: edits of older styles and shared lines', () => {
    const run = () => act(() => vi.runAllTimers());

    it.each(['targetHandle', 'sourceHandle'])('saves a new %s of any line of an interacts relationship, and keeps the targets', (end) => {
        const interacts = { 'unique-id': 'i', 'relationship-type': { interacts: { actor: 'a', nodes: ['b', 'c'] } } };
        const handle = end === 'targetHandle' ? 'left' : 'right';
        const key = end === 'targetHandle' ? 'target-handle' : 'source-handle';
        for (const line of [0, 1]) {
            open({ nodes: [node('a'), node('b'), node('c')], relationships: [interacts] });
            const edge = flow.edges[line]!;
            const { source, target, sourceHandle = null, targetHandle = null } = edge;
            act(() => flow.onEdgeUpdate(edge, { source, target, sourceHandle, targetHandle, [end]: handle }));
            run();

            const saved = saves().at(-1).relationships[0];
            expect(saved.metadata._style).toEqual({ [key]: handle });
            expect(saved['relationship-type'].interacts.nodes).toEqual(['b', 'c']);
            act(() => root.unmount());
        }
    });

    // `a` is above `b`
    const stacked = (relationships: unknown[]) => ({
        nodes: [node('a'), node('b')], relationships, metadata: { _layout: { a: { x: 0, y: 0 }, b: { x: 0, y: 300 } } },
    });
    const joins = (metadata?: unknown) => ({
        'unique-id': 'r', 'relationship-type': { connects: { source: { node: 'a' }, destination: { node: 'b' } } },
        ...(metadata ? { metadata } : {}),
    });
    const draw = (source: string, sourceHandle: string, target: string, targetHandle: string) => {
        act(() => flow.onConnect({ source, sourceHandle, target, targetHandle } as never));
        run();
    };

    it('saves no connection points for a new line between those that it would get with none', () => {
        open(stacked([]));
        draw('a', 'bottom', 'b', 'top');

        expect(saves().at(-1).relationships[0]).not.toHaveProperty('metadata');
        expect(flow.edges[0]).toMatchObject({ sourceHandle: 'bottom', targetHandle: 'top' });
    });

    it('saves both connection points of a new line between others, in the direction it was drawn', () => {
        open(stacked([]));
        draw('b', 'top', 'a', 'left');

        const [saved] = saves().at(-1).relationships;
        expect(saved['relationship-type'].connects).toEqual({ source: { node: 'b' }, destination: { node: 'a' } });
        expect(saved.metadata._style).toEqual({ 'source-handle': 'top', 'target-handle': 'left' });
    });

    it('does not add a second line between the points of one on the canvas', () => {
        open(stacked([joins()]));
        draw('a', 'bottom', 'b', 'top');

        expect(flow.edges).toHaveLength(1);
        expect(saves()).toHaveLength(0);
    });

    it('saves both connection points when one end of a line moves, and none when it moves back', () => {
        open(stacked([joins()]));
        const move = (targetHandle: string) => {
            const edge = flow.edges[0]!;
            const { source, target, sourceHandle } = edge;
            act(() => flow.onEdgeUpdate(edge, { source, target, sourceHandle, targetHandle }));
            run();
        };
        move('left');
        expect(saves().at(-1).relationships[0].metadata._style).toEqual({ 'source-handle': 'bottom', 'target-handle': 'left' });
        move('top');
        expect(saves().at(-1).relationships[0]).not.toHaveProperty('metadata');
    });

    it.each([
        ['saves the point where an interacts line is dropped on another node, when it would not get it', 'top', { 'target-handle': 'top' }],
        ['saves no point for an interacts line dropped where it would go anyway', 'left', undefined],
    ])('%s', (_name, targetHandle, style) => {
        const interacts = { 'unique-id': 'i', 'relationship-type': { interacts: { actor: 'a', nodes: ['b'] } } };
        // `b` is below the actor, and `c` is to its right
        open({
            nodes: [node('a'), node('b'), node('c')], relationships: [interacts],
            metadata: { _layout: { a: { x: 0, y: 0 }, b: { x: 0, y: 300 }, c: { x: 600, y: 0 } } },
        });
        const edge = flow.edges[0]!;
        expect(edge.targetHandle).toBe('top');
        const { source, sourceHandle } = edge;
        act(() => flow.onEdgeUpdate(edge, { source, sourceHandle, target: 'c', targetHandle }));
        run();

        const saved = saves().at(-1).relationships[0];
        expect(saved['relationship-type'].interacts.nodes).toEqual(['c']);
        expect(saved.metadata?._style).toEqual(style);
        expect(flow.edges[0]).toMatchObject({ target: 'c', targetHandle });
    });

    it('moves the older node colours to _style on a metadata edit', () => {
        open({ nodes: [{ ...node('a'), metadata: { owner: 'x', 'standard-node-style': { background: '#111111' } } }], relationships: [] });
        act(() => flow.onNodeClick({}, flow.nodes[0]!));
        const add = Array.from(document.querySelectorAll('button')).find((b) => b.textContent === '+ Add Field')!;
        act(() => add.click());
        run();

        const { metadata } = saves().at(-1).nodes[0];
        expect(metadata).toMatchObject({ owner: 'x', _style: { background: '#111111' } });
        expect(metadata).not.toHaveProperty('standard-node-style');
    });
});

describe('App: a drag out of a container', () => {
    const decided = {
        nodes: [node('K'), node('a'), node('b')],
        relationships: [
            deployedIn('r1', 'K', ['a']),
            { 'unique-id': 'd', 'relationship-type': { options: [{ description: 'x', nodes: [], relationships: ['r1'] }] } },
        ],
    };
    const release = (id: string, pointer: { x: number; y: number }) => {
        const node = flow.nodes.find((n) => n.id === id)!;
        act(() => dragging(flow.onNodeDragStart)({}, node));
        act(() => dragging(flow.onNodeDragStop)({ clientX: pointer.x, clientY: pointer.y }, { ...node, position: { x: 2000, y: 2000 } }));
        act(() => vi.runAllTimers());
    };

    it('removes the membership and keeps the container', () => {
        open({ nodes: decided.nodes, relationships: [deployedIn('r1', 'K', ['a'])] });

        release('a', { x: 4000, y: 4000 });

        expect(lastSave().relationships).toEqual([]);
        expect(lastSave().metadata._layout.K.container).toBe('deployed-in');
    });

    it('is refused when a decision names the relationship that would go, and the node goes back', () => {
        open(decided);
        const before = flow.nodes.find((n) => n.id === 'a')!.position;

        release('a', { x: 4000, y: 4000 });

        expect(useCanvasStore.getState().rejectedEdit).toEqual([expect.stringContaining('names "r1", so it cannot be removed here')]);
        expect(flow.nodes.find((n) => n.id === 'a')!).toMatchObject({ parentId: 'K', position: before });
        expect(saves()).toHaveLength(0);
    });

    it('is refused for Remove from Container too', () => {
        open(decided);
        act(() => flow.onNodeClick({}, flow.nodes.find((n) => n.id === 'a')!));

        act(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Remove from Container')!.click());
        act(() => vi.runAllTimers());

        expect(flow.nodes.find((n) => n.id === 'a')!.parentId).toBe('K');
        expect(saves()).toHaveLength(0);
    });
});

describe('App: a click', () => {
    it.each([['one node', ['x']], ['a selection', ['a', 'b']]])('on %s changes no membership', (_what, ids) => {
        open({
            nodes: [node('K'), node('a'), node('L'), node('b'), node('x')],
            relationships: [deployedIn('r1', 'K', ['a']), deployedIn('r2', 'L', ['b'])],
        });
        const dragged = ids.map((id) => flow.nodes.find((n) => n.id === id)!);
        // The pointer is over another container than that of a dragged node
        const { x, y } = flow.nodes.find((n) => n.id === 'L')!.position;

        act(() => flow.onNodeDragStart({}, dragged[0]!, dragged));
        act(() => flow.onNodeDragStop({ clientX: x + 5, clientY: y + 5 }, dragged[0]!, dragged));
        act(() => vi.runAllTimers());

        expect(saves()).toHaveLength(0);
    });
});

describe('App: a move with no drop, as by the arrow keys', () => {
    it('keeps a member in its container', () => {
        open({ nodes: [node('K'), node('a')], relationships: [deployedIn('r1', 'K', ['a'])] });

        // As ReactFlow measures a node
        act(() => flow.onNodesChange([{ type: 'dimensions', id: 'a', dimensions: { width: 200, height: 80 } }]));
        act(() => flow.onNodesChange([{ type: 'position', id: 'a', position: { x: -500, y: 5000 }, dragging: false }]));
        act(() => vi.runAllTimers());

        const [k, a] = ['K', 'a'].map((id) => flow.nodes.find((n) => n.id === id)!);
        expect(a!.position).toEqual({ x: 0, y: k!.height! - a!.height! });
    });
});

describe('App: the Container checkbox', () => {
    const box = () => [...document.querySelectorAll('label')].find((l) => l.textContent === 'Container')!.querySelector('input')!;
    const select = (id: string) => act(() => flow.onNodeClick({}, flow.nodes.find((n) => n.id === id)!));
    const toggle = () => { act(() => box().click()); act(() => vi.runAllTimers()); };

    it('makes a plain node an empty container, and a plain node again', () => {
        open({ nodes: [node('a')], relationships: [] });
        select('a');

        toggle();
        expect(box().checked).toBe(true);
        expect(flow.nodes[0]).toMatchObject({ type: 'container', width: 400 });
        expect(lastSave().metadata._layout.a).toMatchObject({ container: 'deployed-in', w: 400 });

        toggle();
        expect(flow.nodes[0]!.type).not.toBe('container');
        expect(lastSave().metadata._layout.a).not.toHaveProperty('container');
        expect(lastSave().metadata._layout.a).not.toHaveProperty('w');
    });

    it('grows the container that holds a node that becomes one', () => {
        open({ nodes: [node('K'), node('a')], relationships: [deployedIn('r1', 'K', ['a'])] });
        select('a');

        toggle();

        const [k, a] = ['K', 'a'].map((id) => flow.nodes.find((n) => n.id === id)!);
        expect(k!.width!).toBeGreaterThanOrEqual(a!.position.x + 400);
        expect(k!.height!).toBeGreaterThanOrEqual(a!.position.y + 300);
    });

    it.each([
        ['a container with members', 'K', 'Remove its members first'],
        ['an actor', 'who', 'An actor cannot be a container'],
    ])('is disabled for %s', (_what, id, reason) => {
        open({ nodes: [node('K'), node('a'), { ...node('who'), 'node-type': 'actor' }], relationships: [deployedIn('r1', 'K', ['a'])] });

        select(id);

        expect(box().disabled).toBe(true);
        expect(box().closest('label')!.title).toBe(reason);
    });
});

describe('App: a drop from the palette', () => {
    const arch = { nodes: [node('K'), node('a')], relationships: [deployedIn('r1', 'K', ['a'])] };
    const dropOnK = (data: Record<string, string>, extra: object = {}) => {
        const { x, y } = flow.nodes.find((n) => n.id === 'K')!.position;
        const event = {
            clientX: x + 5, clientY: y + 5, preventDefault: () => {}, stopPropagation: () => {}, ...extra,
            dataTransfer: { types: Object.keys(data), getData: (type: string) => data[type] ?? '' },
        };
        act(() => flow.onDrop(event));
        act(() => vi.runAllTimers());
    };
    const membersOfK = () => lastSave().relationships.flatMap((r: Record<string, any>) =>
        Object.entries<any>(r['relationship-type']).map(([type, body]) => `${type}:${body.nodes.length}`));

    it.each([['deployed-in', false, ['deployed-in:2']], ['composed-of with Shift', true, ['deployed-in:1', 'composed-of:1']]])(
        'makes a new node a member of the container: %s', (_type, shiftKey, expected) => {
            open(arch);

            dropOnK({ 'application/calm-node-type': 'service' }, { shiftKey });

            expect(membersOfK()).toEqual(expected);
        });

    it('does the same for a standard node', () => {
        open(arch);
        act(() => useCanvasStore.setState({ standardNodes: [{ id: 'std', name: 'Std', nodeType: 'service', controls: {} }] as never }));

        dropOnK({
            'application/calm-node-type': 'service', 'application/standard-node-id': 'std',
            'application/standard-node-behaviour': 'create-node',
        });

        expect(membersOfK()).toEqual(['deployed-in:2']);
    });
});
