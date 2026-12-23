// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Node, NodeChange } from 'reactflow';

type FlowProps = {
    nodes: Node[];
    onNodesChange: (changes: NodeChange[]) => void;
    onNodeClick: (event: unknown, node: Node) => void;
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
