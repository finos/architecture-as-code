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
        useReactFlow: () => ({ getNodes: () => flow?.nodes ?? [], screenToFlowPosition: (p: unknown) => p }),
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

    it('keeps the node selected when the file changes', () => {
        act(() => flow.onNodesChange([{ id: 'a', type: 'select', selected: true }]));

        fileChanges(text.replace('"name": "A"', '"name": "Renamed"'));
        settle();

        expect(flow.nodes.map((n) => [n.data.label, n.selected])).toEqual([['Renamed', true]]);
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
