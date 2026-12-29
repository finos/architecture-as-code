// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const fitView = vi.fn();
/** What ReactFlow holds. A node has no width until it is measured. */
let drawn: { id: string; width?: number }[] = [];
vi.mock('reactflow', async () => {
    const actual = await vi.importActual<typeof import('reactflow')>('reactflow');
    return {
        ...actual,
        __esModule: true,
        default: () => null,
        Background: () => null,
        Controls: () => null,
        MiniMap: () => null,
        useReactFlow: () => ({ getNodes: () => drawn, getEdges: () => [], screenToFlowPosition: (p: unknown) => p, fitView }),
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

let schemaRequest: string | undefined;
vi.stubGlobal('acquireVsCodeApi', () => ({ postMessage: (m: { type: string; requestId?: string }) => {
    if (m.type === 'requestSchemas') schemaRequest = m.requestId;
}, getState: () => undefined, setState: () => undefined }));

const { App } = await import('./App');
const { openPatternPicker } = await import('./features/patterns/commands');

const arch = (...ids: string[]) => JSON.stringify({ nodes: ids.map((id) => ({ 'unique-id': id, 'node-type': 'system', name: id, description: id })) });
const fromHost = (data: object) => act(() => {
    window.dispatchEvent(new MessageEvent('message', { data }));
    vi.runAllTimers();
});
const press = (text: string) => act(() => {
    const button = [...document.querySelectorAll<HTMLElement>('button, a, span')].find((e) => e.textContent?.trim() === text)!;
    button.click();
    vi.runAllTimers();
});

let root: Root;
beforeEach(() => {
    drawn = [];
    vi.useFakeTimers();
    (window as unknown as { __INITIAL_CALM_JSON__?: string }).__INITIAL_CALM_JSON__ = arch('a', 'b');
    const el = document.createElement('div');
    document.body.appendChild(el);
    act(() => {
        root = createRoot(el);
        root.render(<App />);
    });
    act(() => vi.runAllTimers());
    fitView.mockClear();
});
afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
    vi.useRealTimers();
});

describe('App: the view fits the diagram (#4348)', () => {
    it.each(['↓ Layout', '→ Layout'])('after %s', (button) => {
        press(button);

        expect(fitView).toHaveBeenCalledOnce();
    });

    it('when it shows a detailed architecture, and when it goes back', () => {
        fromHost({ type: 'drillResult', json: arch('c'), label: 'Detail', filePath: '/detail.json' });
        expect(fitView).toHaveBeenCalledOnce();
        fitView.mockClear();

        press('Root');
        expect(fitView).not.toHaveBeenCalled();
        fromHost({ type: 'modelUpdated', json: arch('a', 'b'), source: 'file' });

        expect(fitView).toHaveBeenCalledOnce();
    });

    it.each(['new', 'apply'] as const)('after a pattern (%s)', (mode) => {
        act(() => openPatternPicker.emit(mode));
        act(() => applyPattern({ nodes: [{ 'unique-id': 'p', 'node-type': 'system', name: 'p', description: 'p' }] }, 'p1'));
        fromHost({ type: 'schemasResult', requestId: schemaRequest, localSchemas: [] });

        expect(fitView).toHaveBeenCalledOnce();
    });

    it('after an SVG import', () => {
        fromHost({ type: 'modelUpdated', json: arch('a', 'b', 'c'), source: 'import' });

        expect(fitView).toHaveBeenCalledOnce();
    });

    it('once each node is measured', () => {
        drawn = [{ id: 'a', width: 200 }, { id: 'c' }];
        fromHost({ type: 'modelUpdated', json: arch('a', 'c'), source: 'import' });
        expect(fitView).not.toHaveBeenCalled();

        drawn = [{ id: 'a', width: 200 }, { id: 'c', width: 640 }];
        fromHost({ type: 'modelUpdated', json: arch('a', 'c', 'd'), source: 'file' });

        expect(fitView).toHaveBeenCalledOnce();
    });

    it.each(['text-editor', 'file'])('not when the document changes (%s)', (source) => {
        fromHost({ type: 'modelUpdated', json: arch('a', 'b', 'c'), source });

        expect(fitView).not.toHaveBeenCalled();
    });
});
