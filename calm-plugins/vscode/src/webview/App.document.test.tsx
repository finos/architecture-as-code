// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Edge, EdgeChange, Node, NodeChange } from 'reactflow';

type FlowProps = {
    nodes: Node[];
    edges: Edge[];
    onEdgesChange: (changes: EdgeChange[]) => void;
    onNodesDelete: (nodes: Node[]) => void;
    onNodesChange: (changes: NodeChange[]) => void;
    onNodeClick: (event: unknown, node: Node) => void;
    onEdgeClick: (event: unknown, edge: Edge) => void;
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

const posted: { type: string; json?: string; element?: unknown }[] = [];
vi.stubGlobal('acquireVsCodeApi', () => ({
    postMessage: (m: { type: string }) => posted.push(m),
    getState: () => undefined,
    setState: () => undefined,
}));

const { App } = await import('./App');
const { useCanvasStore } = await import('./stores/canvas-store');

// Not valid against the schema: the nodes have no description
const text = `{
    "nodes": [ { "unique-id": "a", "node-type": "system", "name": "A" } ]
}
`;
let root: Root;
const saves = () => posted.filter((m) => m.type === 'canvasChanged');
const settle = () => act(() => vi.runAllTimers());
const field = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const nameField = () => field<HTMLInputElement>('input[type="text"]:not([placeholder])');
const fileChanges = (json: string) => act(() => {
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'modelUpdated', json, source: 'text-editor' } }));
});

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
    vi.useRealTimers();
});

describe('App: the document and the canvas', () => {
    it('does not write when React Flow measures the nodes, or for a click', () => {
        act(() => flow.onNodesChange([{ id: 'a', type: 'dimensions', dimensions: { width: 200, height: 80 } }]));
        act(() => flow.onNodeClick({}, flow.nodes[0]));
        act(() => flow.onNodesChange([{ id: 'a', type: 'position', dragging: false }]));
        settle();

        expect(saves()).toHaveLength(0);
    });

    it('shows a name and description that are typed in the file', () => {
        act(() => flow.onNodeClick({}, flow.nodes[0]));

        fileChanges(text.replace('"name": "A"', '"name": "Renamed", "description": "New"'));
        settle();

        expect(nameField().value).toBe('Renamed');
        expect(field<HTMLTextAreaElement>('textarea').value).toBe('New');
    });

    it('lists the nodes of the file in the Model pane', () => {
        const listed = () => [...document.querySelectorAll('li')].map((li) => li.textContent);
        expect(listed()).toEqual(['A']);

        fileChanges(text.replace('"name": "A"', '"name": "Renamed"'));
        settle();

        expect(listed()).toEqual(['Renamed']);
    });

    it('selects a node from the Model pane, and marks the row of a canvas selection', () => {
        const row = () => document.querySelector<HTMLButtonElement>('li button')!;
        act(() => row().click());
        settle();

        expect(flow.nodes[0].selected).toBe(true);
        expect(nameField().value).toBe('A');
        expect(row().getAttribute('aria-current')).toBe('true');

        act(() => flow.onNodesChange([{ id: 'a', type: 'select', selected: false }]));

        expect(row().getAttribute('aria-current')).toBeNull();
        expect(saves()).toHaveLength(0);
    });

    it('selects what the editor cursor is in, and asks the editor to show a selection', () => {
        act(() => { window.dispatchEvent(new MessageEvent('message', { data: { type: 'selectElement', element: { kind: 'nodes', id: 'a' } } })); });
        settle();

        expect(nameField().value).toBe('A');
        expect(posted.filter((m) => m.type === 'revealElement').pop()?.element).toEqual({ kind: 'nodes', id: 'a' });
        expect(saves()).toHaveLength(0);
    });

    it('reports the picked relationship of two that share a line', () => {
        const connects = (id: string, from: string, to: string) => ({
            'unique-id': id, 'relationship-type': { connects: { source: { node: from }, destination: { node: to } } },
        });
        fileChanges(JSON.stringify({
            nodes: ['a', 'b'].map((id) => ({ 'unique-id': id, 'node-type': 'system', name: id })),
            relationships: [connects('there', 'a', 'b'), connects('back', 'b', 'a')],
        }));
        settle();

        act(() => { window.dispatchEvent(new MessageEvent('message', { data: { type: 'selectElement', element: { kind: 'relationships', id: 'back' } } })); });
        settle();

        expect(posted.filter((m) => m.type === 'revealElement').pop()?.element).toEqual({ kind: 'relationships', id: 'back' });
        expect(flow.edges.map((e) => [!!e.selected, e.className])).toEqual([[false, 'calm-highlight']]);
    });

    const connects = (id: string | undefined, from: string, to: string) => ({
        ...(id ? { 'unique-id': id } : {}), 'relationship-type': { connects: { source: { node: from }, destination: { node: to } } },
    });
    const system = (id: string) => ({ 'unique-id': id, 'node-type': 'system', name: id });
    const revealed = () => posted.filter((m) => m.type === 'revealElement').pop()?.element;
    const marked = () => [...document.querySelectorAll('li [aria-current]')].map((row) => row.textContent);
    const row = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('li button')].find((b) => b.textContent === label)!;
    const lineClasses = () => flow.edges.map((e) => [e.id, e.className ?? '']);

    const deleteFirst = () => {
        const [first, ...rest] = flow.nodes;
        act(() => {
            flow.onNodesDelete([first!]);
            flow.onNodesChange([{ id: first!.id, type: 'remove' }]);
        });
        settle();
        return rest;
    };

    it('selects the picked node after a delete, when nodes have no unique-id', () => {
        const unnamed = (name: string) => ({ 'node-type': 'system', name });
        fileChanges(JSON.stringify({ nodes: [system('a'), unnamed('B'), unnamed('C')] }));
        settle();

        deleteFirst();
        act(() => row('C').click());

        expect(flow.nodes.filter((n) => n.selected).map((n) => n.data.label)).toEqual(['C']);
    });

    it('selects the picked relationship after a delete, when relationships have no unique-id', () => {
        fileChanges(JSON.stringify({
            nodes: ['a', 'b', 'c', 'd'].map(system),
            relationships: [connects('gone', 'a', 'b'), connects(undefined, 'b', 'c'), connects(undefined, 'c', 'd')],
        }));
        settle();

        act(() => flow.onEdgesChange([{ id: 'gone', type: 'remove' }]));
        settle();
        act(() => row('edge-1').click());

        expect(flow.edges.filter((e) => e.selected).map((e) => [e.source, e.target])).toEqual([['c', 'd']]);
    });

    it.each(['node', 'relationship'])('keeps list metadata as a list after a %s delete renumbers', (deleted) => {
        const metadata = [{ owner: 'team' }];
        fileChanges(JSON.stringify({
            metadata,
            nodes: [system('a'), { 'node-type': 'system', name: 'B' }, { 'node-type': 'system', name: 'C' }],
            relationships: [connects('gone', 'a', 'b'), connects(undefined, 'b', 'c')],
        }));
        settle();

        if (deleted === 'node') deleteFirst();
        else {
            act(() => flow.onEdgesChange([{ id: 'gone', type: 'remove' }]));
            settle();
        }

        expect(JSON.parse(saves().pop()!.json!).metadata).toEqual([{ ...metadata[0], _layout: expect.any(Object) }]);
    });

    it('updates the highlight of a flow when the file changes what it joins', () => {
        const document = (relationship: string) => JSON.stringify({
            nodes: ['a', 'b', 'c'].map(system),
            relationships: [connects('one', 'a', 'b'), connects('two', 'b', 'c')],
            flows: [{ 'unique-id': 'pay', name: 'Pay', transitions: [{ 'relationship-unique-id': relationship }] }],
        });
        fileChanges(document('one'));
        settle();
        act(() => row('Pay').click());

        fileChanges(document('two'));
        settle();

        expect(lineClasses()).toEqual([['one', ''], ['two', 'calm-highlight']]);
    });

    it('marks and reveals a relationship that the canvas does not draw', () => {
        fileChanges(JSON.stringify({
            nodes: [system('a')],
            relationships: [{ 'unique-id': 'choice', 'relationship-type': { options: [] } }],
        }));
        settle();

        act(() => row('choice').click());

        expect(marked()).toEqual(['choice']);
        expect(revealed()).toEqual({ kind: 'relationships', id: 'choice' });
    });

    it('marks and clears the row of a line in a read-only drill-down', () => {
        const json = JSON.stringify({ nodes: ['a', 'b'].map(system), relationships: [connects('one', 'a', 'b')] });
        act(() => { window.dispatchEvent(new MessageEvent('message', { data: { type: 'drillResult', json, label: 'child', filePath: '/c.json', readonly: true } })); });
        settle();

        act(() => flow.onEdgesChange([{ id: 'one', type: 'select', selected: true }]));
        expect(marked()).toEqual(['one']);

        act(() => flow.onEdgesChange([{ id: 'one', type: 'select', selected: false }, { id: 'one', type: 'remove' }]));
        expect(marked()).toEqual([]);
        expect(flow.edges).toHaveLength(1);
        expect(saves()).toHaveLength(0);
        // The store outlives the test
        act(() => useCanvasStore.getState().resetDrill());
    });

    it('keeps the node selected when the file changes', () => {
        act(() => flow.onNodesChange([{ id: 'a', type: 'select', selected: true }]));

        fileChanges(text.replace('"name": "A"', '"name": "Renamed"'));
        settle();

        expect(flow.nodes.map((n) => [n.data.label, n.selected])).toEqual([['Renamed', true]]);
    });

    it('stays drawn when the user clicks the current breadcrumb', () => {
        act(() => { window.dispatchEvent(new MessageEvent('message', { data: { type: 'drillResult', json: text, label: 'child', filePath: '/c.json' } })); });
        settle();

        // The last crumb. Listeners of earlier tests can add the same crumb more than once.
        act(() => [...document.querySelectorAll('button')].filter((b) => b.textContent === 'child').pop()!.click());
        settle();

        expect(flow.nodes).toHaveLength(1);
        expect(posted.filter((m) => m.type === 'drillUp')).toHaveLength(0);
    });

    it('draws the parent after a child with the same text', () => {
        act(() => { window.dispatchEvent(new MessageEvent('message', { data: { type: 'drillResult', json: text, label: 'child', filePath: '/c.json' } })); });
        settle();

        act(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Root')!.click());
        fileChanges(text);
        settle();

        expect(flow.nodes).toHaveLength(1);
    });

    it('writes an edit from the panel into the text of the file', () => {
        act(() => flow.onNodeClick({}, flow.nodes[0]));

        act(() => {
            nameField().focus();
            nameField().value = 'B';
            nameField().blur();
        });
        settle();

        expect(saves().map((m) => m.json)).toEqual([text.replace('"name": "A"', '"name": "B"')]);
    });
});

describe('App: an interacts relationship with more than one target', () => {
    const system = (id: string) => ({ 'unique-id': id, 'node-type': 'system', name: id });

    it.each([0, 1])('saves a line style chosen on line %i, and draws it on every line', (line) => {
        fileChanges(JSON.stringify({
            nodes: ['a', 'b', 'c'].map(system),
            relationships: [{ 'unique-id': 'i', 'relationship-type': { interacts: { actor: 'a', nodes: ['b', 'c'] } } }],
        }));
        settle();
        act(() => flow.onEdgeClick({}, flow.edges[line]!));
        const select = Array.from(document.querySelectorAll('select')).find((s) => s.querySelector('option[value="dashed"]'))!;

        act(() => {
            select.value = 'dashed';
            select.dispatchEvent(new Event('change', { bubbles: true }));
        });
        settle();

        expect(JSON.parse(saves().pop()!.json!).relationships[0].metadata).toEqual({ _style: { 'line-style': 'dashed' } });
        expect(flow.edges.map((e) => e.data.lineStyle)).toEqual(['dashed', 'dashed']);
    });
});

describe('App: custom metadata typed quickly', () => {
    const type = (value: string, text: string) => {
        const input = Array.from(document.querySelectorAll('input')).find((i) => i.value === value)!;
        act(() => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
    };
    const node = (id: string, metadata: object) => ({ 'unique-id': id, 'node-type': 'system', name: id, metadata });
    const open = () => {
        fileChanges(JSON.stringify({ nodes: [node('a', { one: '1', two: '2' }), node('b', { one: '3' })] }));
        settle();
        act(() => flow.onNodeClick({}, flow.nodes[0]));
    };
    const saved = () => JSON.parse(saves().pop()!.json!).nodes.map((n: { metadata: unknown }) => n.metadata);

    it('keeps both fields', () => {
        open();

        type('1', 'first');
        act(() => vi.advanceTimersByTime(50));
        type('2', 'second');
        // Step by step, so that the canvas draws again between the timers, as in a browser
        for (let ms = 0; ms < 400; ms += 10) act(() => vi.advanceTimersByTime(10));
        settle();

        expect(saved()).toEqual([{ one: 'first', two: 'second' }, { one: '3' }]);
    });

    it('saves to the element it was typed in', () => {
        open();

        type('1', 'first');
        act(() => flow.onNodeClick({}, flow.nodes[1]));
        settle();

        expect(saved()).toEqual([{ one: 'first', two: '2' }, { one: '3' }]);
    });

    it('stays on the element that the user chose, when the panel closes with an edit', async () => {
        open();

        type('1', 'first');
        await act(async () => { flow.onNodeClick({}, flow.nodes[1]); });
        settle();

        expect(nameField().value).toBe('b');
    });
});

describe('App: an edit of a line that the panel closes with', () => {
    it('saves it, and leaves the panel closed', async () => {
        const node = (id: string) => ({ 'unique-id': id, 'node-type': 'system', name: id });
        const line = { 'unique-id': 'r', 'relationship-type': { connects: { source: { node: 'a' }, destination: { node: 'b' } } }, metadata: { owner: 'team' } };
        fileChanges(JSON.stringify({ nodes: [node('a'), node('b')], relationships: [line] }));
        settle();
        act(() => flow.onEdgeClick({}, flow.edges[0]!));
        const input = Array.from(document.querySelectorAll('input')).find((i) => i.value === 'team')!;
        act(() => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'new');
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });

        await act(async () => { flow.onNodeClick({}, flow.nodes[0]!); });
        settle();

        expect(JSON.parse(saves().pop()!.json!).relationships[0].metadata).toEqual({ owner: 'new' });
        expect(nameField().value).toBe('a');
    });
});

describe('App: custom metadata of a node', () => {
    const remove = () => Array.from(document.querySelectorAll('button')).find((b) => b.textContent === '×' && b.previousElementSibling)!;

    it.each([
        ['object', { owner: 'team' }, undefined],
        ['list', [{ owner: 'team' }, { tier: '1' }], [{}, { tier: '1' }]],
    ])('deletes a field from %s metadata, and keeps its form', (_form, metadata, expected) => {
        fileChanges(JSON.stringify({ nodes: [{ 'unique-id': 'a', 'node-type': 'system', name: 'A', metadata }] }));
        settle();
        act(() => flow.onNodeClick({}, flow.nodes[0]));

        act(() => remove().click());
        settle();

        expect(JSON.parse(saves().pop()!.json!).nodes[0].metadata).toEqual(expected);
    });
});

describe('App: an edit that a timer makes', () => {
    const node = { 'unique-id': 'a', 'node-type': 'system', name: 'A', description: 'old', metadata: { one: '1', two: '2' } };
    const open = () => {
        fileChanges(JSON.stringify({
            nodes: [node, { ...node, 'unique-id': 'b' }],
            relationships: [{ 'unique-id': 'r', description: 'calls', 'relationship-type': { connects: { source: { node: 'a' }, destination: { node: 'b' } } } }],
        }));
        settle();
        act(() => flow.onNodeClick({}, flow.nodes[0]));
    };
    const field = (value: string) => Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')).find((f) => f.value === value)!;
    const type = (input: HTMLInputElement | HTMLTextAreaElement, text: string) => act(() => {
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!.call(input, text);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });

    it.each([['node metadata value', '1'], ['relationship description', 'calls']])('saves the %s, with no edit after it', (_name, value) => {
        open();
        if (value === 'calls') act(() => flow.onEdgeClick({}, flow.edges[0]!));

        // The second edit is the one that the canvas does not apply at once
        type(field(value), 'first');
        settle();
        type(field('first'), 'new');
        // All in one step: the canvas does not get to draw between the timers, as in a browser
        settle();

        expect(saves().pop()?.json).toContain('"new"');
    });

    it('keeps the focus in the value after a rename of the first field', () => {
        open();
        const value = field('1');
        const key = field('one') as HTMLInputElement;

        act(() => key.focus());
        type(key, 'renamed');
        act(() => value.focus());
        settle();

        expect(document.activeElement).toBe(value);
        expect(JSON.parse(saves().pop()!.json!).nodes[0].metadata).toEqual({ renamed: '1', two: '2' });
    });
});
