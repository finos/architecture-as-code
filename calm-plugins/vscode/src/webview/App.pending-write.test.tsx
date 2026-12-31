// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Edge, Node, NodeChange } from 'reactflow';

type FlowProps = {
    nodes: Node[];
    edges: Edge[];
    onNodesChange: (changes: NodeChange[]) => void;
    onNodeClick: (event: unknown, node: Node) => void;
    onNodeDoubleClick: (event: unknown, node: Node) => void;
    onNodeDragStop: (event: unknown, node: Node, dragged: Node[]) => void;
};
let flow: FlowProps;
// ReactFlow also gives the nodes that are dragged
const dragging = (callback: FlowProps['onNodeDragStop']) => (event: unknown, node: Node) => callback(event, node, [node]);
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

const control = (value: string, extra: string) => ({
    data: { description: value, requirements: [{ 'requirement-url': '', config: { value } }] },
    [extra]: { description: extra, requirements: [{ 'requirement-url': '' }] },
});
const node = (id: string, owner: string) => ({
    'unique-id': id,
    'node-type': 'system',
    name: id,
    description: id,
    interfaces: [{ 'unique-id': `${id}-public`, region: 'West', owner: 'Finance' }],
    controls: control(owner, `only-${owner}`),
    details: { 'detailed-architecture': 'child.calm.json' },
});
const text = JSON.stringify({ nodes: [node('a', 'Alice'), node('b', 'Bob')] }, null, 2);

let root: Root;
const send = (data: unknown) => act(() => { window.dispatchEvent(new MessageEvent('message', { data })); });
const settle = () => act(() => vi.runAllTimers());
const saves = () => posted.filter((m) => m.type === 'canvasChanged');
const saved = () => JSON.parse(saves().pop()!.json!);
const types = () => posted.map((m) => m.type).filter((t) => ['canvasChanged', 'requestExportBundle', 'drillUp', 'drillInto', 'saveDocument'].includes(t));
const select = (id: string) => act(() => flow.onNodeClick({}, flow.nodes.find((n) => n.id === id)!));
const click = (label: string) => {
    const match = [...document.querySelectorAll<HTMLElement>('button, span')].find((el) => el.textContent?.trim() === label);
    if (!match) throw new Error(`No "${label}"`);
    act(() => match.click());
};
const inputWith = (value: string) => [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input:not([aria-label="unique-id"]), textarea')]
    .find((el) => el.value === value)!;
const idWith = (value: string) => [...document.querySelectorAll<HTMLInputElement>('input[aria-label="unique-id"]')]
    .find((el) => el.value === value)!;
/** Types without waiting, so that the write is still to come. */
const type = (field: HTMLInputElement | HTMLTextAreaElement, value: string) => act(() => {
    field.focus();
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
});
const blur = (field: HTMLElement) => act(() => { field.blur(); });
const openControl = (name: string) => {
    act(() => { [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Controls'))!.click(); });
    act(() => { (inputWith(name).previousElementSibling as HTMLButtonElement).click(); });
};

beforeEach(() => {
    vi.useFakeTimers();
    posted.length = 0;
    (window as unknown as { __INITIAL_CALM_JSON__?: string }).__INITIAL_CALM_JSON__ = text;
    const el = document.body.appendChild(document.createElement('div'));
    act(() => { root = createRoot(el); root.render(<App />); });
    settle();
});
afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
    useCanvasStore.getState().resetDrill();
    vi.useRealTimers();
});

describe('App: going back from a detailed architecture', () => {
    const crumbs = () => [...document.querySelectorAll('button')].map((b) => b.textContent).filter((t) => ['Root', 'one', 'two'].includes(t!));
    const open = (label: string, readonly: boolean) => {
        send({ type: 'drillResult', json: text, label, filePath: `/${label}.calm.json`, readonly });
        settle();
    };

    it('shows the root, which can be edited, when the chosen file is missing', () => {
        open('one', true);
        open('two', false);
        click('one');
        settle();
        send({ type: 'modelUpdated', json: text, source: 'file', drillLevel: 0 });
        settle();

        expect(crumbs()).toEqual([]);
        expect(useCanvasStore.getState().readonlyMode).toBe(false);
        expect(flow.nodes).toHaveLength(2);
    });

    it('stays read-only when it goes back to a standard node', () => {
        open('one', true);
        open('two', false);
        click('one');
        settle();
        send({ type: 'modelUpdated', json: text, source: 'file', drillLevel: 1 });
        settle();

        expect(crumbs()).toEqual(['Root', 'one']);
        expect(useCanvasStore.getState().readonlyMode).toBe(true);
    });

    it('drops a file that opens after the click', () => {
        open('one', false);
        click('Root');
        settle();
        open('two', true);
        send({ type: 'modelUpdated', json: text, source: 'file', drillLevel: 0 });
        settle();

        expect(crumbs()).toEqual([]);
        expect(useCanvasStore.getState().readonlyMode).toBe(false);
    });

    it('shows the root straight after an edit of the file that it leaves', () => {
        open('one', false);
        select('a');
        const name = inputWith('a');
        type(name, 'Edited');
        blur(name);
        act(() => vi.advanceTimersByTime(300));
        expect(types()).toEqual(['canvasChanged']);
        send({ type: 'modelUpdated', json: text.replace('"name": "a"', '"name": "Root node"'), source: 'file', drillLevel: 0 });
        settle();

        expect(flow.nodes.find((n) => n.id === 'a')!.data.label).toBe('Root node');
    });
});

describe('App: an edit that is not yet written', () => {
    it('writes a detailed architecture before it goes back to Root (#4273)', () => {
        send({ type: 'drillResult', json: text, label: 'child', filePath: '/child.calm.json', readonly: false });
        settle();
        select('a');
        click('a-public');
        type(inputWith('West'), 'North');
        click('Root');
        settle();

        expect(types()).toEqual(['canvasChanged', 'drillUp']);
        expect(saved().nodes[0].interfaces[0].region).toBe('North');
    });

    it('writes before it opens a detailed architecture (#4273)', () => {
        select('a');
        click('a-public');
        type(inputWith('West'), 'North');
        act(() => flow.onNodeDoubleClick({}, flow.nodes[0]));
        settle();

        expect(types()).toEqual(['canvasChanged', 'drillInto']);
    });

    it('keeps a rename when Layout is selected straight after it (#4279)', () => {
        select('a');
        const name = inputWith('a');
        type(name, 'Revised');
        blur(name);
        click('→ Layout');
        settle();

        expect(saved().nodes[0].name).toBe('Revised');
        expect((flow.nodes[0].data as { label: string }).label).toBe('Revised');
    });

    it('keeps both of two quick interface edits (#4280)', () => {
        select('a');
        click('a-public');
        type(inputWith('West'), 'East');
        type(inputWith('Finance'), 'Audit');
        settle();

        expect(saved().nodes[0].interfaces[0]).toMatchObject({ region: 'East', owner: 'Audit' });
    });

    it('keeps the focus while an interface ID is typed (#4275)', () => {
        select('a');
        click('a-public');
        const id = idWith('a-public');
        type(id, 'a-publi');
        settle();

        expect(document.activeElement).toBe(id);
    });

    it('gives a control value to the node that it was typed for (#4276)', () => {
        select('a');
        openControl('data');
        type(inputWith('Alice'), 'Fran');
        select('b');
        settle();

        const [a, b] = saved().nodes;
        expect(a.controls.data.requirements[0].config.value).toBe('Fran');
        expect(Object.keys(a.controls)).toEqual(['data', 'only-Alice']);
        expect(b.controls).toEqual(control('Bob', 'only-Bob'));
    });

    it('keeps the Controls section open for the next node, and does not carry a typed name to it', () => {
        select('a');
        openControl('data');
        const name = inputWith('data');
        type(name, 'renamed');
        // The editor cursor selects without taking the focus from the field
        send({ type: 'selectElement', element: { kind: 'nodes', id: 'b' } });
        settle();
        expect(inputWith('Bob')).toBeDefined();
        blur(name);
        settle();

        expect(saves()).toHaveLength(0);
    });

    it('undoes an edit that was still to be written', () => {
        select('a');
        click('a-public');
        type(inputWith('West'), 'North');
        const field = document.activeElement as HTMLElement;
        blur(field);
        act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true })); });
        settle();

        expect(saved().nodes[0].interfaces[0].region).toBe('West');
    });

    it('writes where a node is dragged to straight after a field is left', () => {
        select('a');
        blur((() => { const name = inputWith('a'); act(() => name.focus()); return name; })());
        const moved = { x: 700, y: 500 };
        act(() => flow.onNodesChange([{ id: 'a', type: 'position', position: moved, dragging: false }]));
        act(() => dragging(flow.onNodeDragStop)({ clientX: 700, clientY: 500 }, { ...flow.nodes[0]!, position: moved }));
        settle();

        expect(saved().metadata._layout.a).toMatchObject(moved);
    });

    it('lays out at once while the schemas are loading and no write waits', () => {
        send({ type: 'modelUpdated', json: text.replace('"name": "a"', '"name": "Outside"'), source: 'text-editor' });
        const before = flow.nodes[0];

        click('→ Layout');
        act(() => { vi.advanceTimersByTime(0); });

        expect(flow.nodes[0]).not.toBe(before);
    });

    it('writes before it asks for a bundle (#4290)', () => {
        select('a');
        const name = inputWith('a');
        type(name, 'Revised');
        blur(name);
        click('Export Bundle');
        settle();

        expect(types()).toEqual(['canvasChanged', 'requestExportBundle']);
    });

    it.each([
        ['Clear', () => { act(() => document.querySelector<HTMLButtonElement>('[title="Clear the whole document"]')!.click()); click('Clear'); }],
        ['Layout', () => click('→ Layout')],
    ])('does not apply %s to a file that changed while it waited', async (_, choose) => {
        choose();
        send({ type: 'modelUpdated', json: text.replace('"name": "a"', '"name": "Outside"'), source: 'text-editor' });
        // The action waits for the schemas of the new document
        await act(() => vi.runAllTimersAsync());

        expect(saves()).toHaveLength(0);
        expect(flow.nodes.map((n) => (n.data as { label: string }).label)).toEqual(['Outside', 'b']);
    });

    it('writes before it saves the file', () => {
        select('a');
        click('a-public');
        type(inputWith('West'), 'North');
        send({ type: 'saveRequested', requestId: 1 });
        settle();

        // Each App of this file still listens, so the save can be asked for more than once
        expect(types().slice(0, 2)).toEqual(['canvasChanged', 'saveDocument']);
    });
});
