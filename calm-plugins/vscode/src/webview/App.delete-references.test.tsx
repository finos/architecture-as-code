// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Edge, EdgeChange, Node, NodeChange } from 'reactflow';

type FlowProps = {
    nodes: Node[];
    edges: Edge[];
    onNodesChange: (changes: NodeChange[]) => void;
    onEdgesChange: (changes: EdgeChange[]) => void;
    onNodesDelete: (nodes: Node[]) => void;
    onNodeClick: (event: unknown, node: Node) => void;
};
let flow: FlowProps;
/** As React Flow deletes: the nested nodes and the connected lines go with the picked nodes. */
const deleteElements = ({ nodes, edges }: { nodes: Node[]; edges: Edge[] }) => {
    const ids = new Set(nodes.map((n) => n.id));
    for (const n of flow.nodes) if (n.parentId && ids.has(n.parentId)) ids.add(n.id);
    const lines = flow.edges.filter((e) => edges.some((x) => x.id === e.id) || ids.has(e.source) || ids.has(e.target));
    const removed = flow.nodes.filter((n) => ids.has(n.id));
    if (lines.length) flow.onEdgesChange(lines.map((e) => ({ id: e.id, type: 'remove' })));
    if (removed.length) {
        flow.onNodesDelete(removed);
        flow.onNodesChange(removed.map((n) => ({ id: n.id, type: 'remove' })));
    }
};
vi.mock('reactflow', async () => {
    const actual = await vi.importActual<typeof import('reactflow')>('reactflow');
    return {
        ...actual,
        __esModule: true,
        default: (props: FlowProps) => { flow = props; return null; },
        Background: () => null,
        Controls: () => null,
        MiniMap: () => null,
        useReactFlow: () => ({ getNodes: () => flow?.nodes ?? [], screenToFlowPosition: (p: unknown) => p, fitView: vi.fn(), deleteElements }),
    };
});
vi.mock('html-to-image', () => ({ toSvg: vi.fn() }));

const posted: { type: string; json?: string }[] = [];
vi.stubGlobal('acquireVsCodeApi', () => ({
    postMessage: (m: { type: string }) => posted.push(m),
    getState: () => undefined,
    setState: () => undefined,
}));

const { App } = await import('./App');
const { useCanvasStore } = await import('./stores/canvas-store');

const node = (id: string, extra: object = {}) => ({ 'unique-id': id, 'node-type': 'system', name: id, description: id, ...extra });
const connects = (id: string, source: string, destination: string, extra: object = {}) => ({
    'unique-id': id, 'relationship-type': { connects: { source: { node: source, ...extra }, destination: { node: destination } } },
});
const step = (relationship: string, n: number, extra: object = {}) => ({ 'relationship-unique-id': relationship, 'sequence-number': n, description: relationship, ...extra });
const arch = () => ({
    nodes: [node('a', { interfaces: [{ 'unique-id': 'if-a', port: 1 }] }), node('b'), node('c')],
    relationships: [connects('ab', 'a', 'b', { interfaces: ['if-a'] }), connects('bc', 'b', 'c')],
    flows: [
        { 'unique-id': 'both', name: 'Checkout', description: 'd', transitions: [step('ab', 1), step('bc', 2, { note: 'kept' })] },
        { 'unique-id': 'one', name: 'Sign in', description: 'd', transitions: [step('ab', 1)] },
    ],
});

let root: Root;
const settle = () => act(() => vi.runAllTimersAsync());
const saves = () => posted.filter((m) => m.type === 'canvasChanged');
const saved = () => JSON.parse(saves().pop()!.json!);
const open = async (file: object) => {
    (window as unknown as { __INITIAL_CALM_JSON__?: string }).__INITIAL_CALM_JSON__ = JSON.stringify(file, null, 2);
    const el = document.body.appendChild(document.createElement('div'));
    act(() => { root = createRoot(el); root.render(<App />); });
    await settle();
    posted.length = 0;
};
const key = async (name: string, target: Element = document.body) => {
    act(() => { target.dispatchEvent(new KeyboardEvent('keydown', { key: name, code: name, bubbles: true })); });
    act(() => { target.dispatchEvent(new KeyboardEvent('keyup', { key: name, code: name, bubbles: true })); });
    await settle();
};
const select = (...ids: string[]) => act(() => flow.onNodesChange(ids.map((id) => ({ id, type: 'select', selected: true }))));
const dialog = () => document.querySelector('[role="alertdialog"]');
const button = (label: string) => [...dialog()!.querySelectorAll('button')].find((b) => b.textContent === label)!;
const press = async (label: string) => {
    act(() => button(label).click());
    await settle();
};
const message = () => document.querySelector('[role="alert"]')?.textContent ?? '';

beforeEach(() => {
    vi.useFakeTimers();
});
afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
    useCanvasStore.setState({ rejectedEdit: null });
    vi.useRealTimers();
});

describe('App: a delete that a flow step uses (#4299)', () => {
    it.each(['Delete', 'Backspace'])('warns first, with Cancel focused, and %s on it changes nothing', async (name) => {
        await open(arch());
        select('a');

        await key(name);

        expect(dialog()!.textContent).toContain('Checkout');
        expect(dialog()!.textContent).toContain('Sign in');
        expect(document.activeElement).toBe(button('Cancel'));
        await key(name, button('Cancel'));
        await press('Cancel');
        expect(dialog()).toBeNull();
        expect(flow.nodes).toHaveLength(3);
        expect(saves()).toEqual([]);
    });

    it('removes the steps and an emptied flow in one undo step', async () => {
        await open(arch());
        select('a');
        await key('Delete');

        await press('Delete');

        expect(saved().relationships.map((r: any) => r['unique-id'])).toEqual(['bc']);
        expect(saved().flows).toEqual([{ 'unique-id': 'both', name: 'Checkout', description: 'd', transitions: [step('bc', 2, { note: 'kept' })] }]);
        act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true })); });
        await settle();
        expect(saved()).toEqual(arch());
    });

    it('warns for a picked line, and keeps the other steps after a later edit', async () => {
        await open(arch());
        act(() => flow.onEdgesChange([{ id: 'ab', type: 'select', selected: true }]));
        await key('Delete');
        await press('Delete');

        select('c');
        await key('Delete');
        expect(dialog()!.textContent).toContain('Checkout');
        await press('Delete');

        expect(saved()).not.toHaveProperty('flows');
        expect(saved().nodes.map((n: any) => n['unique-id'])).toEqual(['a', 'b']);
    });

    it('closes the warning when the file changes outside the canvas', async () => {
        await open(arch());
        select('a');
        await key('Delete');

        act(() => { window.dispatchEvent(new MessageEvent('message', { data: { type: 'modelUpdated', json: JSON.stringify(arch()), source: 'text-editor' } })); });
        await settle();

        expect(dialog()).toBeNull();
        expect(saves()).toEqual([]);
    });

    it('deletes at once what no flow uses', async () => {
        await open({ ...arch(), flows: [] });
        select('a');

        await key('Delete');

        expect(dialog()).toBeNull();
        expect(saved().nodes).toHaveLength(2);
    });
});

describe('App: a delete of what a decision names', () => {
    it('is refused, with a message', async () => {
        const file = arch();
        file.relationships.push({ 'unique-id': 'pick', 'relationship-type': { options: [{ description: 'd', nodes: [], relationships: ['bc'] }] } } as never);
        await open(file);
        select('c');

        await key('Delete');

        expect(message()).toContain('the decision "pick" names "bc"');
        expect(flow.nodes).toHaveLength(3);
        expect(saves()).toEqual([]);
    });
});

describe('App: a delete of an element with a control that a decision names', () => {
    const controls = { sec: { description: 'd', requirements: [] } };
    const decision = { 'unique-id': 'pick', 'relationship-type': { options: [{ description: 'd', nodes: [], relationships: [], controls: ['sec'] }] } };

    it.each([
        ['a node', (file: any) => { file.nodes[2].controls = controls; }, 'c'],
        ['a line of a node', (file: any) => { file.relationships[1].controls = controls; }, 'bc'],
        ['a flow that would be left with no step', (file: any) => { file.flows[1].controls = controls; }, 'one'],
    ])('is refused for %s', async (_, give, holder) => {
        const file = arch();
        give(file);
        file.relationships.push(decision as never);
        await open(file);
        select(holder === 'one' ? 'a' : 'c');

        await key('Delete');

        expect(message()).toContain(`the decision "pick" names the control "sec" of "${holder}"`);
        expect(dialog()).toBeNull();
        expect(flow.nodes).toHaveLength(3);
        expect(saves()).toEqual([]);
    });
});

describe('App: an interface is deleted (#4344)', () => {
    it('leaves no line that names it, in one undo step', async () => {
        await open(arch());
        act(() => flow.onNodeClick({}, flow.nodes.find((n) => n.id === 'a')!));
        const remove = [...document.querySelectorAll('span')].find((s) => s.textContent === 'if-a')!
            .closest('div')!.querySelector('button')!;

        act(() => remove.click());
        await settle();

        expect(saved().nodes[0].interfaces ?? []).toEqual([]);
        expect(saved().relationships[0]['relationship-type'].connects.source).toEqual({ node: 'a' });
        expect(saved().flows).toEqual(arch().flows);
    });
});

describe('App: the delete keys in the properties panel (#4341)', () => {
    it.each(['Delete', 'Backspace'])('does nothing for %s on a button of the panel', async (name) => {
        await open(arch());
        select('a');
        act(() => flow.onNodeClick({}, flow.nodes.find((n) => n.id === 'a')!));
        const inPanel = document.querySelector('input[aria-label="unique-id"]')!.closest('.nokey')!.querySelector('button')!;

        await key(name, inPanel);

        expect(flow.nodes).toHaveLength(3);
        expect(dialog()).toBeNull();
        expect(saves()).toEqual([]);
    });
});

describe('App: the canvas keys while a dialog is open', () => {
    const clear = async () => {
        act(() => document.querySelector<HTMLButtonElement>('button[title="Clear the whole document"]')!.click());
        await settle();
    };

    it.each(['Delete', 'Backspace'])('%s deletes nothing behind it', async (name) => {
        await open({ ...arch(), flows: [] });
        select('c');
        await clear();
        expect(document.querySelector('[role="dialog"]')).not.toBeNull();

        await key(name);

        expect(flow.nodes).toHaveLength(3);
        expect(saves()).toEqual([]);
    });

    it('an undo does not change the file behind the warning', async () => {
        await open(arch());
        act(() => flow.onEdgesChange([{ id: 'bc', type: 'select', selected: true }]));
        await key('Delete');
        await press('Delete');
        select('a');
        await key('Delete');
        posted.length = 0;

        act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true })); });
        await settle();

        expect(dialog()).not.toBeNull();
        expect(saves()).toEqual([]);
    });
});

describe('App: a delete takes what was picked when the key was pressed', () => {
    const pickInstead = (from: string, to: string) => act(() => flow.onNodesChange([
        { id: from, type: 'select', selected: false }, { id: to, type: 'select', selected: true },
    ]));
    const nodeIds = () => saved().nodes.map((n: any) => n['unique-id']);

    it('when the selection moves while the warning is open', async () => {
        await open(arch());
        select('a');
        await key('Delete');

        pickInstead('a', 'c');
        await press('Delete');

        expect(nodeIds()).toEqual(['b', 'c']);
    });

    it('when the selection moves while the delete waits for a write', async () => {
        await open({ ...arch(), flows: [] });
        select('a');
        act(() => flow.onNodesChange([{ id: 'b', type: 'position', position: { x: 1, y: 1 }, dragging: true }]));
        act(() => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true })); });
        expect(flow.nodes).toHaveLength(3);

        pickInstead('a', 'c');
        await settle();

        expect(nodeIds()).toEqual(['b', 'c']);
    });
});

describe('App: a delete key with a modifier', () => {
    it.each(['ctrlKey', 'metaKey', 'altKey', 'shiftKey'])('does nothing with %s', async (modifier) => {
        await open({ ...arch(), flows: [] });
        select('a');

        act(() => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, [modifier]: true })); });
        await settle();

        expect(flow.nodes).toHaveLength(3);
        expect(saves()).toEqual([]);
    });
});
