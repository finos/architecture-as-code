// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Edge, Node, NodeChange } from 'reactflow';

type FlowProps = {
    nodes: Node[];
    edges: Edge[];
    onNodesChange: (changes: NodeChange[]) => void;
    onNodesDelete: (nodes: Node[]) => void;
    onNodeClick: (event: unknown, node: Node) => void;
    onNodeDragStop: (event: unknown, node: Node) => void;
};
let flow: FlowProps;
vi.mock('reactflow', async () => {
    const actual = await vi.importActual<typeof import('reactflow')>('reactflow');
    return {
        ...actual,
        __esModule: true,
        default: (props: FlowProps) => { flow = props; return null; },
        Background: () => null,
        Controls: () => null,
        MiniMap: () => null,
        useReactFlow: () => ({ getNodes: () => flow?.nodes ?? [], screenToFlowPosition: (p: unknown) => p, fitView: vi.fn() }),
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
const { openPatternPicker } = await import('./features/patterns/commands');

const node = (id: string) => ({ 'unique-id': id, 'node-type': 'system', name: id, description: id });
const deployedIn = (members: string[]) => ({
    'unique-id': 'r1', description: 'old', 'relationship-type': { 'deployed-in': { container: 'cluster', nodes: members } },
});
const at = (x: number) => ({ x, y: 0 });
const cluster = (members: string[], others: string[] = []) => ({
    nodes: ['cluster', ...members, ...others].map(node),
    relationships: [deployedIn(members)],
    metadata: { _layout: Object.fromEntries([['cluster', at(0)], ...members.map((id, i) => [id, at(20 + i * 150)]), ...others.map((id) => [id, at(900)])]) },
});
const pattern = {
    id: 'web', name: 'Web pattern', description: '', category: '',
    schema: { properties: { nodes: { prefixItems: [{ properties: { 'unique-id': { const: 'web' }, 'node-type': { const: 'system' }, name: { const: 'Web' }, description: { const: 'Web' } } }] } } },
};

let root: Root;
const send = (data: unknown) => act(() => { window.dispatchEvent(new MessageEvent('message', { data })); });
const settle = () => act(() => vi.runAllTimersAsync());
const saves = () => posted.filter((m) => m.type === 'canvasChanged');
const saved = () => JSON.parse(saves().pop()!.json!);
const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes(label))!;
const drawing = (id: string) => flow.nodes.find((n) => n.id === id)!;
const undo = async () => {
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true })); });
    await settle();
};
const open = async (arch: object) => {
    (window as unknown as { __INITIAL_CALM_JSON__?: string }).__INITIAL_CALM_JSON__ = JSON.stringify(arch, null, 2);
    const el = document.body.appendChild(document.createElement('div'));
    act(() => { root = createRoot(el); root.render(<App />); });
    await settle();
    posted.length = 0;
};
const changeMembership = async (id: string) => {
    act(() => flow.onNodeClick({}, drawing(id)));
    const select = [...document.querySelectorAll('select')].find((s) => s.value === 'deployed-in')!;
    act(() => {
        select.value = 'composed-of';
        select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await settle();
};
const layout = async () => {
    act(() => button('→ Layout').click());
    await settle();
};
const rename = async (id: string, name: string) => {
    act(() => flow.onNodeClick({}, drawing(id)));
    const field = document.querySelector<HTMLInputElement>('input[type="text"]:not([placeholder])')!;
    act(() => {
        field.focus();
        field.value = name;
        field.blur();
    });
    await settle();
};
const members = (type: 'deployed-in' | 'composed-of') => saved().relationships
    .filter((r: any) => r['relationship-type'][type])
    .map((r: any) => r['relationship-type'][type].nodes);

beforeEach(() => {
    vi.useFakeTimers();
});
afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
    useCanvasStore.setState({ loadedPatterns: [] });
    vi.useRealTimers();
});

describe('App: a write is what the next one builds on (#4277)', () => {
    it('keeps a changed membership through Layout', async () => {
        await open(cluster(['service']));

        await changeMembership('service');
        await layout();

        expect(members('composed-of')).toEqual([['service']]);
        expect(members('deployed-in')).toEqual([]);
    });

    it('keeps a changed membership through a later edit', async () => {
        await open(cluster(['service', 'database']));

        await changeMembership('service');
        await rename('database', 'Renamed');

        expect(members('composed-of')).toEqual([['service']]);
        expect(members('deployed-in')).toEqual([['database']]);
    });

    it('does not give a new relationship the fields of a deleted one', async () => {
        await open(cluster(['service'], ['database']));
        const deleted = drawing('service');
        act(() => {
            flow.onNodesDelete([deleted]);
            flow.onNodesChange([{ id: 'service', type: 'remove' }]);
        });
        await settle();

        act(() => flow.onNodeDragStop({ clientX: 50, clientY: 50 }, drawing('database')));
        await settle();

        const [relationship] = saved().relationships;
        expect(relationship['relationship-type']['deployed-in'].nodes).toEqual(['database']);
        expect(relationship.description).not.toBe('old');
    });
});

describe('App: undo of a change to the whole document (#4278)', () => {
    const start = { nodes: [node('a')], relationships: [] };
    const applyPattern = async (mode: 'new' | 'apply') => {
        act(() => useCanvasStore.setState({ loadedPatterns: [pattern] }));
        act(() => openPatternPicker.emit(mode));
        act(() => button('Web pattern').click());
        await settle();
    };
    const imported = JSON.stringify({ nodes: [node('svg')], relationships: [] });

    it.each([
        ['New from Pattern', () => applyPattern('new')],
        ['Apply Pattern', () => applyPattern('apply')],
        ['Import SVG', async () => { send({ type: 'modelUpdated', json: imported, source: 'import' }); await settle(); }],
    ])('goes back one step from %s, to the last edit', async (_, change) => {
        await open(start);
        await rename('a', 'Renamed');

        await change();
        expect(flow.nodes.map((n) => n.id)).not.toEqual(['a']);
        await undo();

        expect(saved().nodes).toEqual([{ ...node('a'), name: 'Renamed' }]);
    });

    it('has no step for a change from outside', async () => {
        await open(start);
        await rename('a', 'Renamed');
        posted.length = 0;

        send({ type: 'modelUpdated', json: imported, source: 'text-editor' });
        await settle();
        await undo();

        expect(saves()).toEqual([]);
    });
});

describe('App: a protocol that is not text (#4282)', () => {
    it('labels the line with text, and keeps the value', async () => {
        const protocol = { name: 'HTTPS' };
        await open({
            nodes: [node('a'), node('b')],
            relationships: [{ 'unique-id': 'ab', protocol, 'relationship-type': { connects: { source: { node: 'a' }, destination: { node: 'b' } } } }],
        });

        expect(flow.edges[0]!.label).toBe(JSON.stringify(protocol));
        await rename('a', 'Renamed');

        expect(saved().relationships[0].protocol).toEqual(protocol);
    });
});

describe('App: a name, type or description that is not text', () => {
    // `String()` throws for this one, and React cannot draw an object
    const odd = { toString: 1 };
    const text = JSON.stringify(odd);
    const start = {
        nodes: [node('a'), { 'unique-id': 'b', name: odd, 'node-type': odd, description: odd }],
        relationships: [{ 'unique-id': 'r', 'relationship-type': { connects: { source: { node: 'a' }, destination: { node: 'b' } } }, description: odd }],
    };

    it('draws them as text, and keeps the values through an edit of another item', async () => {
        await open(start);

        expect(drawing('b').data).toMatchObject({ label: text, calmType: text, description: text });
        expect(flow.edges[0]).toMatchObject({ label: text, data: { description: text } });

        await rename('a', 'A1');

        expect(saved().nodes[1]).toEqual(start.nodes[1]);
        expect(saved().relationships).toEqual(start.relationships);
    });

    it.each([odd, [odd]])('shows an interface value and a metadata value of %j in the panel', async (value) => {
        const b = { ...node('b'), interfaces: [{ 'unique-id': 'i', value, extra: value }], metadata: { note: value } };
        await open({ nodes: [node('a'), b] });

        act(() => flow.onNodeClick({}, drawing('b')));
        act(() => [...document.querySelectorAll('span')].find((s) => s.textContent === 'i')!.click());

        const fields = [...document.querySelectorAll('input')].map((i) => i.value);
        expect(fields).toContain(JSON.stringify(value));
        expect(posted.filter((m) => m.type === 'canvasChanged')).toEqual([]);
    });
});

describe('App: several writes in a row', () => {
    const link = (from: string, to: string) => ({ 'unique-id': `${from}-${to}`, 'relationship-type': { connects: { source: { node: from }, destination: { node: to } } } });
    const start = { nodes: [node('a'), node('b'), node('first'), node('second')], relationships: [link('a', 'b')] };
    const nameOf = (id: string) => (drawing(id).data as { label: string }).label;
    const idOf = (name: string) => flow.nodes.find((n) => nameOf(n.id) === name)!.id;

    it('changes each item once, and adds none', async () => {
        await open(start);

        await rename('a', 'A1');
        await rename(idOf('second'), 'Second 1');
        await rename(idOf('Second 1'), 'Second 2');
        await rename('b', 'B1');

        expect(saved().nodes.map((n: any) => n.name)).toEqual(['A1', 'B1', 'first', 'Second 2']);
        expect(saved().relationships).toHaveLength(1);
    });

    it('keeps the right items after one of them is deleted', async () => {
        await open(start);
        const gone = drawing(idOf('first'));
        act(() => {
            flow.onNodesDelete([gone]);
            flow.onNodesChange([{ id: gone.id, type: 'remove' }]);
        });
        await settle();

        await rename(idOf('second'), 'Second 1');
        await rename('a', 'A1');

        expect(saved().nodes.map((n: any) => n.name)).toEqual(['A1', 'b', 'Second 1']);
        expect(saved().relationships).toHaveLength(1);
    });
});
