// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import type { Edge, Node } from 'reactflow';

type FlowProps = { nodes: Node[]; edges: Edge[]; onNodeClick: (event: unknown, node: Node) => void };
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

const node = (id?: string, interfaces?: object[]) =>
    ({ ...(id ? { 'unique-id': id } : {}), 'node-type': 'system', name: id ?? 'unnamed', description: 'd', ...(interfaces ? { interfaces } : {}) });

let root: Root;
const send = (data: unknown) => act(() => { window.dispatchEvent(new MessageEvent('message', { data })); });
const settle = () => act(() => vi.runAllTimersAsync());
const saves = () => posted.filter((m) => m.type === 'canvasChanged');
const banner = () => document.querySelector('[role="alert"]')?.textContent ?? '';
const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === label);
const key = async (k: string) => {
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: k, ctrlKey: true })); });
    await settle();
};
const open = async (arch: object) => {
    (window as unknown as { __INITIAL_CALM_JSON__?: string }).__INITIAL_CALM_JSON__ = JSON.stringify(arch, null, 2);
    const el = document.body.appendChild(document.createElement('div'));
    act(() => { root = createRoot(el); root.render(<App />); });
    await settle();
    posted.length = 0;
};

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
    useCanvasStore.getState().resetDrill();
    vi.useRealTimers();
});

describe('App: a document with ID problems', () => {
    it('is read-only until the IDs are added, which undo and redo can step over', async () => {
        await open({ nodes: [node('a'), node()] });
        expect(useCanvasStore.getState().readonlyMode).toBe(true);
        expect(banner()).toContain('1 item has no unique-id');
        expect(flow.nodes).toHaveLength(2);
        expect(saves()).toEqual([]);

        act(() => button('Add IDs')!.click());
        await settle();
        expect(JSON.parse(saves().pop()!.json!).nodes[1]['unique-id']).toBe('node-1');
        expect(useCanvasStore.getState().readonlyMode).toBe(false);
        expect(banner()).toBe('');

        await key('z');
        expect(useCanvasStore.getState().readonlyMode).toBe(true);
        await key('y');
        expect(useCanvasStore.getState().readonlyMode).toBe(false);
    });

    it('names duplicate IDs and offers no fix', async () => {
        await open({ nodes: [node('a', [{ 'unique-id': 'http' }]), node('b', [{ 'unique-id': 'http' }])] });

        expect(useCanvasStore.getState().readonlyMode).toBe(true);
        expect(banner()).toContain('http');
        expect(button('Add IDs')).toBeUndefined();
    });

    it.each(['Clear', 'New from Pattern'])('writes nothing when "%s" is confirmed after the file got a problem', async (action) => {
        await open({ nodes: [node('a')] });
        const entry = { properties: { 'node-type': { const: 'service' }, name: { const: 'P' }, description: { const: 'P' } } };
        act(() => useCanvasStore.setState({ loadedPatterns: [{ id: 'p', name: 'Pat', description: '', category: 'general',
            schema: { properties: { nodes: { prefixItems: [entry] } } } }] }));
        if (action === 'Clear') act(() => document.querySelector<HTMLButtonElement>('[title="Clear the whole document"]')!.click());
        else act(() => openPatternPicker.emit('new'));

        send({ type: 'modelUpdated', json: JSON.stringify({ nodes: [node('a'), node('a')] }), source: 'text-editor' });
        await settle();
        const confirm = action === 'Clear'
            ? [...document.querySelectorAll('button')].find((b) => b.textContent === 'Clear')
            : [...document.querySelectorAll<HTMLElement>('*')].find((e) => e.textContent === 'Pat' && !e.children.length);
        act(() => confirm!.click());
        await settle();
        const apply = [...document.querySelectorAll('button')].find((b) => /^(Create|Use|Apply)/.test(b.textContent ?? ''));
        if (action !== 'Clear' && apply) act(() => apply.click());
        await settle();

        expect(saves()).toEqual([]);
    });

    it('follows a change in the text editor', async () => {
        await open({ nodes: [node('a')] });

        send({ type: 'modelUpdated', json: JSON.stringify({ nodes: [node('a'), node('a')] }), source: 'text-editor' });
        await settle();
        expect(useCanvasStore.getState().readonlyMode).toBe(true);

        send({ type: 'modelUpdated', json: JSON.stringify({ nodes: [node('a')] }), source: 'text-editor' });
        await settle();
        expect(useCanvasStore.getState().readonlyMode).toBe(false);
    });
});

describe('App: the canvas makes no ID problem', () => {
    const contained = {
        nodes: [node('cluster'), node('a', [{ 'unique-id': 'public' }])],
        relationships: [{ 'unique-id': 'public-1', 'relationship-type': { 'deployed-in': { container: 'cluster', nodes: ['a'] } } }],
    };

    it('gives a pasted interface an ID that no containment relationship has (#4300)', async () => {
        await open(contained);
        act(() => flow.onNodeClick({}, flow.nodes.find((n) => n.id === 'a')!));

        await key('c');
        await key('v');

        const saved = JSON.parse(saves().pop()!.json!);
        expect(saved.nodes).toHaveLength(3);
        expect(saved.nodes[2].interfaces[0]['unique-id']).toBe('public-2');
    });

    it.each(['', 'b', 'http'])('refuses the interface ID "%s"', async (id) => {
        await open({ nodes: [node('a', [{ 'unique-id': 'public' }]), node('b', [{ 'unique-id': 'http' }])] });
        act(() => flow.onNodeClick({}, flow.nodes[0]!));
        act(() => [...document.querySelectorAll('span')].find((s) => s.textContent === 'public')!.click());
        const field = [...document.querySelectorAll('input')].find((i) => i.value === 'public')!;

        act(() => { field.focus(); field.value = id; field.blur(); });
        await settle();

        expect(field.value).toBe('public');
        expect(banner()).toContain(id ? `"${id}" is already used` : 'a unique-id cannot be empty');
        expect(saves()).toEqual([]);
    });
});
