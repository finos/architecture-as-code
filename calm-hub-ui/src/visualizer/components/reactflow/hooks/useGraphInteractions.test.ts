import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, renderHook } from '@testing-library/react';
import { createElement, useCallback, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useNodesState } from '@xyflow/react';
import type { Node, NodeChange } from '@xyflow/react';
import { useGraphInteractions } from './useGraphInteractions.js';
import { saveStoredPositions, toStoredPositions, type StoredNodePosition } from '../../../services/node-position-service.js';
import { reflowContainersToFitChildren } from '../utils/layoutUtils.js';

vi.mock('../../../services/node-position-service.js', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../../services/node-position-service.js')>();
    return {
        ...actual,
        // toStoredPositions stays real: onPositionsChange assertions below rely on it.
        saveStoredPositions: vi.fn(),
    };
});

// reflowContainersToFitChildren returns the nodes as-is for these tests; we only
// care about whether persistence is triggered, not the geometry, except in the
// dedicated "post-reflow positions" test below, which overrides this per-call.
vi.mock('../utils/layoutUtils.js', () => ({
    reflowContainersToFitChildren: vi.fn((nodes: Node[]) => nodes),
}));

// The viewer's own diagram settings change the measured card sizes.
const viewSettings = { scale: 1, presenting: false };
vi.mock('../../../../theme/useDiagramTextScale.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../theme/useDiagramTextScale.js')>()),
    useDiagramTextScale: () => ({ scale: viewSettings.scale }),
}));
vi.mock('../../../../theme/usePresentationMode.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../theme/usePresentationMode.js')>()),
    usePresentationMode: () => ({ presenting: viewSettings.presenting }),
}));

const currentNodes: Node[] = [{ id: 'a', position: { x: 10, y: 20 }, data: {} }];

// A setNodes mock that immediately invokes the updater with `currentNodes`, so
// the side effect inside the updater runs synchronously during the test.
function makeSetNodes() {
    return vi.fn((updater: (nodes: Node[]) => Node[]) => updater(currentNodes));
}

function setup(persistKey?: string, onPositionsChange?: (positions: StoredNodePosition[]) => void) {
    const setNodes = makeSetNodes();
    const onNodesChangeBase = vi.fn();
    const { result } = renderHook(() =>
        useGraphInteractions({
            nodes: currentNodes,
            setNodes: setNodes as unknown as React.Dispatch<React.SetStateAction<Node[]>>,
            onNodesChangeBase,
            groupNodeTypes: ['group'],
            persistKey,
            onPositionsChange,
        })
    );
    return { result, setNodes, onNodesChangeBase };
}

const dragEnd: NodeChange = { id: 'a', type: 'position', dragging: false };
const dragging: NodeChange = { id: 'a', type: 'position', dragging: true };

describe('useGraphInteractions persistence', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(reflowContainersToFitChildren).mockImplementation((nodes: Node[]) => nodes);
    });

    it('always forwards changes to the base handler', () => {
        const { result, onNodesChangeBase } = setup('ns/id');
        result.current.onNodesChange([dragEnd]);
        expect(onNodesChangeBase).toHaveBeenCalledWith([dragEnd]);
    });

    describe('with the viewer\'s own diagram settings', () => {
        const sized = [{ id: 'a', type: 'custom', position: { x: 10, y: 20 }, data: {}, width: 220, height: 130, measured: { width: 220, height: 130 } }] as Node[];

        afterEach(() => {
            viewSettings.scale = 1;
            viewSettings.presenting = false;
        });

        it('keeps the measured sizes at 100% text size outside presentation mode', () => {
            vi.mocked(reflowContainersToFitChildren).mockImplementation(() => sized);
            const onPositionsChange = vi.fn();
            const { result } = setup('ns/id', onPositionsChange);
            result.current.onNodesChange([dragEnd]);
            expect(saveStoredPositions).toHaveBeenCalledWith('ns/id', toStoredPositions(sized), undefined);
        });

        it.each([
            ['another text size', { scale: 2, presenting: false }],
            ['presentation mode', { scale: 1, presenting: true }],
            ['a smaller text size', { scale: 0.7, presenting: false }],
        ])('at %s, drops the measured sizes and fits the containers to the standard node size again', (_case, settings) => {
            Object.assign(viewSettings, settings);
            // The drag's own reflow sees the measured sizes; the second one gets nodes without them.
            vi.mocked(reflowContainersToFitChildren).mockImplementationOnce(() => sized);
            const { result } = setup('ns/id');
            result.current.onNodesChange([dragEnd]);

            expect(reflowContainersToFitChildren).toHaveBeenCalledTimes(2);
            const refitted = vi.mocked(reflowContainersToFitChildren).mock.calls[1][0];
            expect(refitted).toEqual([expect.objectContaining({ id: 'a', position: { x: 10, y: 20 } })]);
            expect(refitted[0].width).toBeUndefined();
            expect(refitted[0].height).toBeUndefined();
            expect(refitted[0].measured).toBeUndefined();
            expect(saveStoredPositions).toHaveBeenCalledWith('ns/id', toStoredPositions(refitted), undefined);
        });

        it('keeps container sizes, fitted to the standard node size, so new children are still placed below their siblings', async () => {
            const actual = await vi.importActual<typeof import('../utils/layoutUtils.js')>('../utils/layoutUtils.js');
            vi.mocked(reflowContainersToFitChildren).mockImplementation(actual.reflowContainersToFitChildren);
            viewSettings.scale = 2;
            const measured = [
                { id: 'sys', type: 'group', position: { x: 0, y: 0 }, data: {}, width: 600, height: 500 },
                { id: 'a', type: 'custom', position: { x: 24, y: 80 }, data: {}, parentId: 'sys', measured: { width: 220, height: 300 } },
                { id: 'empty', type: 'group', position: { x: 700, y: 0 }, data: {}, width: 600, height: 400 },
            ] as Node[];
            const setNodes = vi.fn((updater: (nodes: Node[]) => Node[]) => updater(measured));
            const { result } = renderHook(() =>
                useGraphInteractions({
                    nodes: measured,
                    setNodes: setNodes as unknown as React.Dispatch<React.SetStateAction<Node[]>>,
                    onNodesChangeBase: vi.fn(),
                    groupNodeTypes: ['group'],
                    persistKey: 'ns/id',
                })
            );

            result.current.onNodesChange([dragEnd]);

            const saved = vi.mocked(saveStoredPositions).mock.calls[0][1];
            expect(saved).toEqual([
                { id: 'sys', position: { x: 0, y: 0 }, width: 298, height: 204 },
                { id: 'a', position: { x: 24, y: 80 } },
                // A container with no children has no reflow to size it, so it keeps its size.
                { id: 'empty', position: { x: 700, y: 0 }, width: 600, height: 400 },
            ]);
        });
    });

    it('persists positions on drag-end when a persistKey is provided', () => {
        const { result } = setup('ns/id');
        result.current.onNodesChange([dragEnd]);
        expect(saveStoredPositions).toHaveBeenCalledWith('ns/id', toStoredPositions(currentNodes), undefined);
    });

    it('persists the post-reflow positions, not the pre-reflow ones', () => {
        // Unlike the identity stub above, this genuinely transforms the nodes —
        // catching a regression where the code persists `currentNodes` (the
        // updater's input) instead of `reflowed` (reflow's output). The default
        // identity mock can't catch this: reflowed === currentNodes by
        // reference there, so a `toHaveBeenCalledWith(key, currentNodes)`
        // assertion would pass either way.
        const reflowedNodes: Node[] = [{ id: 'a', position: { x: 999, y: 888 }, data: {} }];
        vi.mocked(reflowContainersToFitChildren).mockReturnValue(reflowedNodes);

        const { result } = setup('ns/id');
        result.current.onNodesChange([dragEnd]);

        expect(saveStoredPositions).toHaveBeenCalledWith('ns/id', toStoredPositions(reflowedNodes), undefined);
        expect(saveStoredPositions).not.toHaveBeenCalledWith('ns/id', toStoredPositions(currentNodes), undefined);
    });

    it('does not persist mid-drag (dragging still true)', () => {
        const { result } = setup('ns/id');
        result.current.onNodesChange([dragging]);
        expect(saveStoredPositions).not.toHaveBeenCalled();
    });

    it('does not persist when no persistKey is provided', () => {
        const { result } = setup(undefined);
        result.current.onNodesChange([dragEnd]);
        expect(saveStoredPositions).not.toHaveBeenCalled();
    });

});

// #3503: the report hands positions to DiagramSection, which sets its own state,
// so it must run outside the state updater React executes while rendering.
// These use the real useNodesState wiring the graphs use: a setNodes mock that
// invokes the updater itself leaves nothing queued before setNodes, so the
// updater runs eagerly and the test covers a path the app never takes.
describe('useGraphInteractions reporting (real state)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(reflowContainersToFitChildren).mockImplementation((nodes: Node[]) => nodes);
    });

    function renderHarness(props: {
        onPositionsChange?: (positions: StoredNodePosition[]) => void;
        persistKey?: string;
        initialNodes?: Node[];
    }) {
        const api: { current: ReturnType<typeof useGraphInteractions> | null; nodes: Node[] } = { current: null, nodes: [] };

        function Harness() {
            const [nodes, setNodes, onNodesChangeBase] = useNodesState(props.initialNodes ?? currentNodes);
            api.nodes = nodes;
            api.current = useGraphInteractions({
                nodes,
                setNodes,
                onNodesChangeBase,
                groupNodeTypes: ['group'],
                persistKey: props.persistKey,
                onPositionsChange: props.onPositionsChange,
            });
            return null;
        }

        render(createElement(Harness));
        return api;
    }

    it('reports the reflowed positions once, after the commit', async () => {
        const reflowedNodes: Node[] = [{ id: 'a', position: { x: 999, y: 888 }, data: {} }];
        vi.mocked(reflowContainersToFitChildren).mockReturnValue(reflowedNodes);
        const onPositionsChange = vi.fn();

        const api = renderHarness({ persistKey: 'ns/id', onPositionsChange });

        await act(async () => {
            api.current?.onNodesChange([dragEnd]);
            // The handler has returned and its state update still has to be
            // applied: a report sent from the handler would already be here.
            expect(onPositionsChange).not.toHaveBeenCalled();
        });

        expect(onPositionsChange).toHaveBeenCalledTimes(1);
        expect(onPositionsChange).toHaveBeenCalledWith([{ id: 'a', position: { x: 999, y: 888 } }]);
    });

    it.each([
        ['another text size', { scale: 2, presenting: false }],
        ['presentation mode', { scale: 1, presenting: true }],
    ])('reports the positions without the measured sizes at %s, so a saved default layout does not carry them', async (_case, settings) => {
        Object.assign(viewSettings, settings);
        try {
            vi.mocked(reflowContainersToFitChildren).mockReturnValueOnce([
                { id: 'a', type: 'custom', position: { x: 999, y: 888 }, data: {}, width: 220, height: 130, measured: { width: 220, height: 130 } } as Node,
            ]);
            const onPositionsChange = vi.fn();
            const api = renderHarness({ persistKey: 'ns/id', onPositionsChange });

            await act(async () => {
                api.current?.onNodesChange([dragEnd]);
            });

            expect(onPositionsChange).toHaveBeenCalledWith([{ id: 'a', position: { x: 999, y: 888 } }]);
        } finally {
            viewSettings.scale = 1;
            viewSettings.presenting = false;
        }
    });

    it('drops a child where it was held when the reflow moved its container during the drag', async () => {
        const { reflowContainersToFitChildren: reflow } = await vi.importActual<typeof import('../utils/layoutUtils.js')>('../utils/layoutUtils.js');
        vi.mocked(reflowContainersToFitChildren).mockImplementation(reflow);
        const box: Node = { id: 'box', type: 'group', position: { x: 0, y: 0 }, data: {} };
        const child: Node = { id: 'a', parentId: 'box', position: { x: 100, y: 100 }, data: {}, width: 200, height: 80 };
        const onPositionsChange = vi.fn();
        const api = renderHarness({ persistKey: 'ns/id', onPositionsChange, initialNodes: reflow([box, child]) });
        const absolute = (nodes: { id: string; position: { x: number; y: number } }[]) => {
            const at = (id: string) => nodes.find((node) => node.id === id)!.position;
            return { x: at('box').x + at('a').x, y: at('box').y + at('a').y };
        };
        const start = absolute(api.nodes);
        // A sole child: every frame of the drag moves its container with it.
        const held = { x: api.nodes.find((n) => n.id === 'a')!.position.x - 48, y: api.nodes.find((n) => n.id === 'a')!.position.y - 32 };

        await act(async () => {
            api.current?.onNodesChange([{ id: 'a', type: 'position', position: held, dragging: true }]);
        });
        const whileHeld = absolute(api.nodes);
        expect(whileHeld).toEqual({ x: start.x - 48, y: start.y - 32 });

        // React Flow ends the drag with the same parent-relative position, which the reflow has already moved on from.
        await act(async () => {
            api.current?.onNodesChange([{ id: 'a', type: 'position', position: held, dragging: false }]);
        });

        expect(absolute(api.nodes)).toEqual(whileHeld);
        expect(absolute(onPositionsChange.mock.lastCall![0])).toEqual(whileHeld);
    });

    it.each([
        ['right', 16, 0],
        ['left', -16, 0],
        ['down', 0, 16],
        ['up', 0, -16],
    ])('follows every step of a child dragged %s in its container, as React Flow sends them', async (_dir, dx, dy) => {
        const { reflowContainersToFitChildren: reflow } = await vi.importActual<typeof import('../utils/layoutUtils.js')>('../utils/layoutUtils.js');
        vi.mocked(reflowContainersToFitChildren).mockImplementation(reflow);
        const box: Node = { id: 'box', type: 'group', position: { x: 0, y: 0 }, data: {} };
        const child: Node = { id: 'a', parentId: 'box', position: { x: 100, y: 100 }, data: {}, width: 200, height: 80 };
        const api = renderHarness({ initialNodes: reflow([box, child]) });
        const at = (id: string) => api.nodes.find((node) => node.id === id)!.position;
        const absolute = () => ({ x: at('box').x + at('a').x, y: at('box').y + at('a').y });
        const start = absolute();
        const { width: boxWidth, height: boxHeight } = api.nodes.find((node) => node.id === 'box')!;
        const boxSize = { width: boxWidth!, height: boxHeight! };

        // React Flow places the node at the snapped pointer, relative to where the container stands now, and sends
        // the position only when it differs from the last one it sent.
        let sent = at('a');
        for (let step = 1; step <= 25; step++) {
            const target = { x: start.x + dx * step, y: start.y + dy * step };
            const relative = { x: target.x - at('box').x, y: target.y - at('box').y };
            if (relative.x !== sent.x || relative.y !== sent.y) {
                sent = relative;
                await act(async () => {
                    api.current?.onNodesChange([{ id: 'a', type: 'position', position: relative, dragging: true }]);
                });
            }
            expect(absolute()).toEqual(target);
            const held = api.nodes.find((node) => node.id === 'box')!;
            expect(held.width).toBeGreaterThanOrEqual(boxSize.width);
            expect(held.height).toBeGreaterThanOrEqual(boxSize.height);
        }
        await act(async () => {
            api.current?.onNodesChange([{ id: 'a', type: 'position', position: sent, dragging: false }]);
        });

        expect(absolute()).toEqual({ x: start.x + dx * 25, y: start.y + dy * 25 });
        expect(reflow(api.nodes)).toEqual(api.nodes);
    });

    it('applies a position change that ends no drag, as from the arrow keys', async () => {
        const api = renderHarness({ initialNodes: [{ id: 'a', position: { x: 10, y: 20 }, data: {} }] });

        await act(async () => {
            api.current?.onNodesChange([{ id: 'a', type: 'position', position: { x: 15, y: 20 }, dragging: false }]);
        });

        expect(api.nodes[0].position).toEqual({ x: 15, y: 20 });
    });

    it('does not report mid-drag', async () => {
        const onPositionsChange = vi.fn();
        const api = renderHarness({ persistKey: 'ns/id', onPositionsChange });

        await act(async () => {
            api.current?.onNodesChange([dragging]);
        });

        expect(onPositionsChange).not.toHaveBeenCalled();
    });

    it('reports even without a persistKey (report and persist are independent)', async () => {
        const onPositionsChange = vi.fn();
        const api = renderHarness({ onPositionsChange });

        await act(async () => {
            api.current?.onNodesChange([dragEnd]);
        });

        expect(onPositionsChange).toHaveBeenCalledTimes(1);
        expect(saveStoredPositions).not.toHaveBeenCalled();
    });

    it('lets the parent set its own state without a render-phase update warning', async () => {
        // The #3503 symptom itself: onPositionsChange (DiagramSection's setState)
        // ran while ArchitectureGraph rendered, so the state owner and the hook
        // live in different components here.
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
        const messages: string[] = [];
        const reported: StoredNodePosition[][] = [];
        const api: { current: ReturnType<typeof useGraphInteractions> | null } = { current: null };

        try {
            consoleError.mockImplementation((...args: unknown[]) => {
                messages.push(args.map(String).join(' '));
            });

            function Graph({ onPositionsChange }: { onPositionsChange: (positions: StoredNodePosition[]) => void }) {
                const [nodes, setNodes, onNodesChangeBase] = useNodesState(currentNodes);
                api.current = useGraphInteractions({
                    nodes,
                    setNodes,
                    onNodesChangeBase,
                    groupNodeTypes: ['group'],
                    onPositionsChange,
                });
                return null;
            }

            function Diagram() {
                const [positions, setPositions] = useState<StoredNodePosition[]>([]);
                const reportPositions = useCallback((next: StoredNodePosition[]) => {
                    reported.push(next);
                    setPositions(next);
                }, []);
                return createElement(
                    'span',
                    null,
                    createElement(Graph, { onPositionsChange: reportPositions }),
                    `positions: ${positions.length}`
                );
            }

            render(createElement(Diagram));
            await act(async () => {
                api.current?.onNodesChange([dragEnd]);
            });

            expect(messages.filter((message) => message.includes('Cannot update a component'))).toEqual([]);
            expect(reported).toEqual([[{ id: 'a', position: { x: 10, y: 20 } }]]);
        } finally {
            consoleError.mockRestore();
        }
    });
});

// Pins the reference-stability the memoised node components rely on: an
// untouched node must come back as the exact same object, or React.memo
// re-renders it anyway.
describe('useGraphInteractions hover z-index', () => {
    const hoverNodes: Node[] = [
        { id: 'a', type: 'custom', position: { x: 0, y: 0 }, data: {}, style: { zIndex: 1 } },
        { id: 'b', type: 'custom', position: { x: 0, y: 0 }, data: {}, style: { zIndex: 1 } },
        { id: 'g', type: 'group', position: { x: 0, y: 0 }, data: {}, style: { zIndex: -1 } },
    ];

    function setupHover() {
        let updated: Node[] = [];
        const setNodes = vi.fn((updater: (nodes: Node[]) => Node[]) => {
            updated = updater(hoverNodes);
        });
        const { result } = renderHook(() =>
            useGraphInteractions({
                nodes: hoverNodes,
                setNodes: setNodes as unknown as React.Dispatch<React.SetStateAction<Node[]>>,
                onNodesChangeBase: vi.fn(),
                groupNodeTypes: ['group'],
            })
        );
        return { result, getUpdated: () => updated };
    }

    it('elevates only the hovered node and keeps other node references stable', () => {
        const { result, getUpdated } = setupHover();
        result.current.handleNodeMouseEnter({} as ReactMouseEvent, hoverNodes[0]);
        const [a, b, g] = getUpdated();
        expect(a.style?.zIndex).toBe(1000);
        expect(a).not.toBe(hoverNodes[0]);
        expect(b).toBe(hoverNodes[1]);
        expect(g).toBe(hoverNodes[2]);
    });

    it('resets only the elevated node on mouse leave', () => {
        const { result, getUpdated } = setupHover();
        result.current.handleNodeMouseEnter({} as ReactMouseEvent, hoverNodes[0]);
        const elevated = getUpdated();

        const setNodes = vi.fn((updater: (nodes: Node[]) => Node[]) => updater(elevated));
        const { result: result2 } = renderHook(() =>
            useGraphInteractions({
                nodes: elevated,
                setNodes: setNodes as unknown as React.Dispatch<React.SetStateAction<Node[]>>,
                onNodesChangeBase: vi.fn(),
                groupNodeTypes: ['group'],
            })
        );
        result2.current.handleNodeMouseLeave();

        const [a, b, g] = setNodes.mock.results[0].value as Node[];
        expect(a.style?.zIndex).toBe(1);
        expect(b).toBe(elevated[1]);
        expect(g).toBe(elevated[2]);
    });
});

describe('useGraphInteractions edge click', () => {
    it('passes the relationship without the route the layout drew it along', () => {
        const onEdgeClick = vi.fn();
        const { result } = renderHook(() =>
            useGraphInteractions({
                nodes: [],
                setNodes: vi.fn() as unknown as React.Dispatch<React.SetStateAction<Node[]>>,
                onNodesChangeBase: vi.fn(),
                onEdgeClick,
                groupNodeTypes: ['group'],
            })
        );
        const relationship = { 'unique-id': 'r1', description: 'Reads data', 'relationship-type': { connects: {} } };
        const route = { points: [{ x: 0, y: 0 }, { x: 0, y: 10 }], source: { x: 0, y: 0, width: 1, height: 1 }, target: { x: 0, y: 10, width: 1, height: 1 } };
        result.current.handleEdgeClick({} as ReactMouseEvent, { id: 'r1', source: 'a', target: 'b', data: { ...relationship, route } });
        expect(onEdgeClick).toHaveBeenCalledWith(relationship);
    });

    it('passes the first relationship of a merged edge with its own description, not the count', () => {
        const onEdgeClick = vi.fn();
        const { result } = renderHook(() =>
            useGraphInteractions({
                nodes: [],
                setNodes: vi.fn() as unknown as React.Dispatch<React.SetStateAction<Node[]>>,
                onNodesChangeBase: vi.fn(),
                onEdgeClick,
                groupNodeTypes: ['group'],
            })
        );
        const relationship = { 'unique-id': 'r1', description: 'Reads data', 'relationship-type': { connects: {} } };
        const merged = { ...relationship, description: '2 relationships', ownDescription: 'Reads data', relationshipIds: ['r1', 'r2'] };
        result.current.handleEdgeClick({} as ReactMouseEvent, { id: 'folded:r1', source: 'a', target: 'sys', data: merged });
        expect(onEdgeClick).toHaveBeenCalledWith(relationship);
    });
});
