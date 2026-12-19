import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { getViewportForBounds, ReactFlowProvider, type Node, type Viewport } from '@xyflow/react';
import { CalmArchitectureSchema } from '@finos/calm-models/types';
import { ArchitectureGraph } from './ArchitectureGraph';
import { saveNodePositions, clearStoredNodePositions, loadFolds, loadStoredNodePositions } from '../../services/node-position-service.js';
import { createPresentationModeStore, PRESENTATION_MODE_KEY, type PresentationModeStore } from '../../../theme/usePresentationMode.js';
import { createMemoryStorage } from '../../../test-support/memory-storage.js';
import { createMotionStore, MOTION_STORAGE_KEY } from '../../../theme/useMotion.js';
import { createSnapToGridStore, SNAP_TO_GRID_KEY } from '../../../theme/useSnapToGrid.js';
import { useDecisionOverlay, type DecisionOverlay } from '../../context/DecisionOverlayContext.js';
import { EvaluationOverlayProvider } from '../../../test-support/evaluation-overlay.js';
import { layoutWithElk } from './utils/elkLayout.js';
import { FOLD_MS } from './utils/fold.js';

/**
 * Capture the props ReactFlow and MiniMap are rendered with, and render
 * Controls' children so the minimap toggle button is reachable. The real
 * ReactFlow is heavy and DOM-measurement dependent, so we stub it but keep the
 * props we assert on observable.
 */
const onReactFlowRender = vi.fn<(props: Record<string, unknown>) => void>();
const onMiniMapRender = vi.fn<(props: Record<string, unknown>) => void>();
const onControlsRender = vi.fn<(props: Record<string, unknown>) => void>();
const onDecisionOverlay = vi.fn<(overlay: DecisionOverlay) => void>();
const reactFlowProps = () => onReactFlowRender.mock.lastCall?.[0];
const miniMapProps = () => onMiniMapRender.mock.lastCall?.[0];
const controlsProps = () => onControlsRender.mock.lastCall?.[0];
const decisionOverlay = () => onDecisionOverlay.mock.lastCall?.[0];
// React strips `key` from the props a component receives, so a remount can't be
// observed by reading reactFlowProps — instead, a lazily-initialised bit of
// state (set once per mount, never again) doubles as a per-instance identity.
let reactFlowMountCount = 0;

// A named, capitalised function so react-hooks/rules-of-hooks recognises this
// as a component (an inline arrow assigned to a lowercase `default:` property
// doesn't look like one to the rule, even though React treats it as one).
function MockReactFlow(props: Record<string, unknown>) {
    onReactFlowRender(props);
    const [instanceId] = useState(() => ++reactFlowMountCount);
    // The nodes and edges ReactFlow draws read the decision overlay from this context.
    const overlay = useDecisionOverlay();
    onDecisionOverlay(overlay);
    const { showDecisions, subjectLabels } = overlay;
    return (
        <div
            data-testid="react-flow"
            data-instance={instanceId}
            data-show-decisions={showDecisions}
            data-relationship-label={subjectLabels.get('rel-1')}
        >
            <ReactFlowProvider>{props.children as ReactNode}</ReactFlowProvider>
        </div>
    );
}

vi.mock('@xyflow/react', async () => {
    // Keep the real hooks (useNodesState/useEdgesState/useStore) so the graph's
    // node state populates as it does in production; stub only the heavy,
    // DOM-measuring view components and capture their props.
    const actual = await vi.importActual<typeof import('@xyflow/react')>('@xyflow/react');
    return {
        ...actual,
        ReactFlow: MockReactFlow,
        Background: () => <div data-testid="rf-background" />,
        Controls: (props: { children?: ReactNode }) => {
            onControlsRender(props);
            return <div data-testid="rf-controls">{props.children}</div>;
        },
        ControlButton: ({
            children,
            ...rest
        }: { children?: ReactNode } & Record<string, unknown>) => (
            <button {...(rest as Record<string, unknown>)}>{children}</button>
        ),
        MiniMap: (props: Record<string, unknown>) => {
            onMiniMapRender(props);
            return <div data-testid="diagram-minimap" />;
        },
        Panel: ({ children }: { children?: ReactNode }) => (
            <div data-testid="rf-panel">{children}</div>
        ),
    };
});

// The automatic layout has tests of its own. Here it keeps the parsed positions and resolves at once.
vi.mock('../../../utils/elk.js', () => ({ sharedElk: () => Promise.resolve({}), resetElk: vi.fn() }));
vi.mock('./utils/elkLayout.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./utils/elkLayout.js')>()),
    layoutWithElk: vi.fn(async (nodes: Node[], edges: unknown[]) => ({ nodes, edges })),
}));

/** Waits for the automatic layout, which resolves after the first render. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

/** Waits for the nodes to reach the places a fold or an open gives them, also when the view moves with them. */
const finishFold = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, Math.max(FOLD_MS, 900) + 100)));

async function renderGraph(ui: Parameters<typeof render>[0]) {
    const result = render(ui);
    await settle();
    return result;
}

const mockCalmData: CalmArchitectureSchema = {
    nodes: [
        { 'unique-id': 'node-1', name: 'Service A', description: 'A service', 'node-type': 'service' },
        { 'unique-id': 'node-2', name: 'Database B', description: 'A database', 'node-type': 'database' },
    ],
    relationships: [
        {
            'unique-id': 'rel-1',
            description: 'connects to',
            'relationship-type': {
                connects: { source: { node: 'node-1' }, destination: { node: 'node-2' } },
            },
        },
    ],
};

// Two nodes span x 0 to 300 and y 0 to 100. A callout that reaches 160 below node-1 takes the content down to y 260.
const measuredNodes = [
    { id: 'node-1', position: { x: 0, y: 0 }, internals: { positionAbsolute: { x: 0, y: 0 } }, measured: { width: 200, height: 100 } },
    { id: 'node-2', position: { x: 100, y: 0 }, internals: { positionAbsolute: { x: 100, y: 0 } }, measured: { width: 200, height: 100 } },
];
const contentWithCallout = { x: 0, y: 0, width: 300, height: 260 };

/** A flow instance with measured nodes, handed to the graph as ReactFlow's onInit would, in an 800 by 600 pane. */
function initMeasuredFlow() {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
    const instance = { fitView: vi.fn(), getNodes: () => measuredNodes, getInternalNode: (id: string) => measuredNodes.find((n) => n.id === id), setViewport: vi.fn() };
    (reactFlowProps()?.onInit as (i: unknown) => void)(instance);
    return instance;
}

const reportCallout = () => act(() => decisionOverlay()?.reportCalloutSize('node-1', { width: 200, height: 160 }));

describe('ArchitectureGraph', () => {
    beforeEach(() => {
        reactFlowMountCount = 0;
        sessionStorage.clear();
        vi.clearAllMocks();
    });

    it('floors and caps fitView zoom so dense graphs stay legible (#6)', async () => {
        await renderGraph(<ArchitectureGraph jsonData={mockCalmData} />);
        // minZoom floor keeps a dense graph from shrinking below readability;
        // maxZoom caps fit-to-view so a sparse graph isn't oversized.
        expect(reactFlowProps()?.fitViewOptions).toEqual({
            padding: 0.2,
            minZoom: 0.6,
            maxZoom: 1.2,
        });
        // The pane-level minZoom still lets the user pinch out past the fit floor.
        expect(reactFlowProps()?.minZoom).toBe(0.1);
    });

    it('lowers the zoom floor to half the fit of a layout too large to fit at 0.1 (#3953)', async () => {
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
        vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
        // jsdom does not size the cards, so the bounds are the positions: 16000 by 3000, which fits an 800 by 600
        // pane at its narrower ratio, 800 / 16000 = 0.05.
        const wide = [
            { id: 'node-1', position: { x: 0, y: 0 } },
            { id: 'node-2', position: { x: 16000, y: 3000 } },
        ];
        await renderGraph(<ArchitectureGraph jsonData={mockCalmData} viewportKey="ns/wide" defaultLayout={wide} fitToPane />);

        expect(reactFlowProps()?.minZoom).toBeCloseTo(0.025, 6);
    });

    it('lets a saved viewport below the zoom floor restore as saved', async () => {
        sessionStorage.setItem(
            'calm-hub:diagram-viewport',
            JSON.stringify({ key: 'desktop:ns/id', viewport: { x: 30, y: 40, zoom: 0.03 } })
        );
        await renderGraph(<ArchitectureGraph jsonData={mockCalmData} viewportKey="ns/id" defaultLayout={null} />);

        expect(reactFlowProps()?.defaultViewport).toEqual({ x: 30, y: 40, zoom: 0.03 });
        expect(reactFlowProps()?.minZoom).toBe(0.03);
    });

    it('keeps the zoom floor at 0.1 for a layout that fits at a larger zoom', async () => {
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
        vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
        // 2800 by 1000 fits at 800 / 2800 = 0.29, and half of that is above 0.1.
        const layout = [
            { id: 'node-1', position: { x: 0, y: 0 } },
            { id: 'node-2', position: { x: 2800, y: 1000 } },
        ];
        await renderGraph(<ArchitectureGraph jsonData={mockCalmData} viewportKey="ns/fits" defaultLayout={layout} />);

        expect(reactFlowProps()?.minZoom).toBe(0.1);
    });

    it('restores a saved viewport (no fit) on desktop — unchanged by the mobile branch', async () => {
        // Desktop must keep restore-or-fit: with a saved viewport it restores and
        // does NOT fit. This guards the desktop path against the mobile #10 change.
        // The store key is device-namespaced, so seed the desktop entry.
        sessionStorage.setItem(
            'calm-hub:diagram-viewport',
            JSON.stringify({ key: 'desktop:ns/id', viewport: { x: 5, y: 6, zoom: 0.8 } })
        );
        await renderGraph(<ArchitectureGraph jsonData={mockCalmData} viewportKey="ns/id" defaultLayout={null} />);
        expect(reactFlowProps()?.fitView).toBe(false);
        expect(reactFlowProps()?.defaultViewport).toEqual({ x: 5, y: 6, zoom: 0.8 });
        expect(reactFlowProps()?.fitViewOptions).toEqual({
            padding: 0.2,
            minZoom: 0.6,
            maxZoom: 1.2,
        });
    });

    it('wires onInit on desktop too, so a later desktop→mobile crossing can re-fit', async () => {
        await renderGraph(<ArchitectureGraph jsonData={mockCalmData} />);
        expect(typeof reactFlowProps()?.onInit).toBe('function');
    });

    it('shows the overlay legend only when a decorator view draws on the diagram', async () => {
        const { unmount } = await renderGraph(<ArchitectureGraph jsonData={mockCalmData} />);
        expect(screen.queryByTestId('overlay-legend')).not.toBeInTheDocument();
        unmount();

        const latest = [{
            uniqueId: 'e1', type: 'control-evaluation', target: [], appliesTo: ['node-1'],
            data: { control: { 'unique-id': 'c1', 'requirement-url': 'https://example.org/r' }, status: 'met' as const, 'evaluated-at': '2026-11-04T15:00:00Z' },
        }];
        await renderGraph(
            <EvaluationOverlayProvider value={new Map([['node-1', { status: 'met', latest }]])}>
                <ArchitectureGraph jsonData={mockCalmData} />
            </EvaluationOverlayProvider>
        );
        expect(screen.getByTestId('overlay-legend')).toHaveTextContent('Control evaluations');
    });

    it('tells the viewer when each node is drawn in one container only', async () => {
        const containers = Array.from({ length: 40 }, (_, k) => `c${k}`);
        const clients = Array.from({ length: 30 }, (_, k) => `client${k}`);
        const limited = {
            nodes: [...containers, ...clients, 'svc'].map((id) => ({ 'unique-id': id, name: id, description: '', 'node-type': 'service' })),
            relationships: [
                ...containers.map((c) => ({ 'unique-id': `in-${c}`, 'relationship-type': { 'deployed-in': { container: c, nodes: ['svc'] } } })),
                ...clients.map((c) => ({ 'unique-id': `${c}-svc`, 'relationship-type': { connects: { source: { node: c }, destination: { node: 'svc' } } } })),
            ],
        } as CalmArchitectureSchema;
        await renderGraph(<ArchitectureGraph jsonData={limited} />);
        expect(screen.getByRole('status')).toHaveTextContent('one container');
    });

    it('shows the details of the original node when a copy is clicked', async () => {
        const shared = {
            nodes: ['cluster-a', 'cluster-b', 'svc'].map((id) => ({ 'unique-id': id, name: id, description: `${id} description`, 'node-type': 'service' })),
            relationships: ['cluster-a', 'cluster-b'].map((c) => ({ 'unique-id': `in-${c}`, 'relationship-type': { 'deployed-in': { container: c, nodes: ['svc'] } } })),
        } as CalmArchitectureSchema;
        const onNodeClick = vi.fn();
        await renderGraph(<ArchitectureGraph jsonData={shared} onNodeClick={onNodeClick} />);
        const copy = (reactFlowProps()?.nodes as Node[]).find((n) => n.id === 'svc__in__cluster-a')!;
        act(() => (reactFlowProps()?.onNodeClick as (e: unknown, n: Node) => void)({}, copy));
        expect(onNodeClick).toHaveBeenCalledWith(expect.objectContaining({ 'unique-id': 'svc', description: 'svc description' }));
    });

    it('shows no notice when every node is drawn in each of its containers', async () => {
        await renderGraph(<ArchitectureGraph jsonData={mockCalmData} />);
        expect(screen.queryByRole('status')).toBeNull();
    });

    describe('fitToPane', () => {
        // The shared setup stubs ResizeObserver as a no-op. Swap in one that
        // records its callback so a pane resize can be simulated, and run
        // rAF synchronously since the refit is frame-batched.
        // Globals are saved and restored by hand. vi.unstubAllGlobals() would
        // also drop the localStorage/sessionStorage stubs from vitest.setup.ts
        // and break every test that runs after this block.
        let triggerResize: (() => void) | null;
        let originalResizeObserver: typeof globalThis.ResizeObserver;
        let originalRaf: typeof globalThis.requestAnimationFrame;
        let originalCancelRaf: typeof globalThis.cancelAnimationFrame;

        beforeEach(() => {
            triggerResize = null;
            originalResizeObserver = globalThis.ResizeObserver;
            originalRaf = globalThis.requestAnimationFrame;
            originalCancelRaf = globalThis.cancelAnimationFrame;

            globalThis.ResizeObserver = class {
                constructor(callback: ResizeObserverCallback) {
                    triggerResize = () => callback([], this as unknown as ResizeObserver);
                }
                observe() {}
                unobserve() {}
                disconnect() {}
            } as unknown as typeof globalThis.ResizeObserver;
            globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
                cb(0);
                return 1;
            }) as typeof globalThis.requestAnimationFrame;
            globalThis.cancelAnimationFrame = (() => {}) as typeof globalThis.cancelAnimationFrame;
        });

        afterEach(() => {
            globalThis.ResizeObserver = originalResizeObserver;
            globalThis.requestAnimationFrame = originalRaf;
            globalThis.cancelAnimationFrame = originalCancelRaf;
            vi.restoreAllMocks();
        });

        /** Hands the graph a flow instance the way ReactFlow's onInit would. */
        function initFlow() {
            const fitView = vi.fn();
            const onInit = reactFlowProps()?.onInit as (i: unknown) => void;
            onInit({ fitView });
            return fitView;
        }

        it('drops the zoom floor so a narrow pane contains the graph instead of clipping it', async () => {
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} fitToPane />);
            // The 0.6 desktop floor cannot fit this graph into a pane narrowed by
            // the commentary panel, so it overflows left/right at exactly scale 0.6.
            expect(reactFlowProps()?.fitViewOptions).toEqual({ padding: 0.1, maxZoom: 1.2 });
            // Always fit, never restore. Siblings size the pane, not the user.
            expect(reactFlowProps()?.fitView).toBe(true);
            expect(reactFlowProps()?.defaultViewport).toBeUndefined();
        });

        it('re-fits the pane on resize when enabled', async () => {
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} fitToPane />);
            const fitView = initFlow();

            triggerResize?.();

            // Same options as the initial fit, so a resize does not reintroduce the
            // floor that caused the clipping.
            expect(fitView).toHaveBeenCalledWith({ padding: 0.1, minZoom: 0.1, maxZoom: 1.2 });
        });

        it('takes in the decision callouts when it re-fits the pane', async () => {
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} fitToPane />);
            const instance = initMeasuredFlow();
            reportCallout();

            triggerResize?.();

            expect(instance.fitView).not.toHaveBeenCalled();
            expect(instance.setViewport).toHaveBeenCalledWith(getViewportForBounds(contentWithCallout, 800, 600, 0.1, 1.2, 0.1));
        });

        it('does not re-fit on resize when disabled, so a saved viewport survives a resize', async () => {
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} />);
            const fitView = initFlow();

            act(() => triggerResize?.());
            expect(fitView).not.toHaveBeenCalled();
        });

        it('lowers the zoom floor when the pane narrows, and fits to it (#3953)', async () => {
            const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
            vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
            const wide = [
                { id: 'node-1', position: { x: 0, y: 0 } },
                { id: 'node-2', position: { x: 16000, y: 3000 } },
            ];
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} viewportKey="ns/wide" defaultLayout={wide} fitToPane />);
            const fitView = initFlow();
            expect(reactFlowProps()?.minZoom).toBeCloseTo(0.025, 6);

            // 200 / 16000 = 0.0125, and the floor is half of that.
            width.mockReturnValue(200);
            act(() => triggerResize?.());
            expect(reactFlowProps()?.minZoom).toBeCloseTo(0.00625, 6);
            expect(fitView).toHaveBeenLastCalledWith(expect.objectContaining({ minZoom: 0.00625 }));
        });
    });

    describe('fit button', () => {
        afterEach(() => {
            vi.restoreAllMocks();
        });

        it('takes in the decision callouts, after React Flow\'s own fit of the nodes', async () => {
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} />);
            const instance = initMeasuredFlow();
            reportCallout();

            (controlsProps()?.onFitView as () => void)();

            // The button's own fit has the pane's zoom range and React Flow's default padding.
            expect(instance.setViewport).toHaveBeenCalledWith(getViewportForBounds(contentWithCallout, 800, 600, 0.1, 2, 0.1));
        });

        it('leaves the fit to React Flow while no callout is drawn', async () => {
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} />);
            const instance = initMeasuredFlow();

            (controlsProps()?.onFitView as () => void)();

            expect(instance.setViewport).not.toHaveBeenCalled();
            expect(instance.fitView).not.toHaveBeenCalled();
        });
    });

    describe('fit on load', () => {
        afterEach(() => {
            vi.restoreAllMocks();
        });

        // React Flow reports every move through onMove, with no event for a move made from code.
        const move = (viewport: Viewport) => act(() => (reactFlowProps()?.onMove as (e: null, v: Viewport) => void)(null, viewport));
        // Where React Flow's own fit puts the two nodes (x 0 to 300, y 0 to 100), with the desktop load options.
        const nodesFit = getViewportForBounds({ x: 0, y: 0, width: 300, height: 100 }, 800, 600, 0.6, 1.2, 0.2);
        const calloutFit = getViewportForBounds(contentWithCallout, 800, 600, 0.1, 1.2, 0.2);
        // Anywhere else: a drag or wheel, or a move the zoom buttons, the minimap or auto-pan make from code.
        const viewersMove = { x: 12, y: 34, zoom: 0.9 };

        it('takes in the callouts drawn before React Flow hands over its instance', async () => {
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} />);
            reportCallout();

            const instance = initMeasuredFlow();

            expect(instance.setViewport).toHaveBeenCalledWith(calloutFit);
        });

        it('keeps following through React Flow\'s own fit and its callout fits landing', async () => {
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} />);
            const instance = initMeasuredFlow();
            move(nodesFit);
            reportCallout();
            move(calloutFit);

            act(() => decisionOverlay()?.reportCalloutSize('node-1', { width: 200, height: 300 }));

            expect(instance.setViewport).toHaveBeenLastCalledWith(
                getViewportForBounds({ x: 0, y: 0, width: 300, height: 400 }, 800, 600, 0.1, 1.2, 0.2),
            );
        });

        it('zooms out past the desktop floor when the callouts would not otherwise fit, as on a small screen', async () => {
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} />);
            const instance = initMeasuredFlow();

            // A callout reaching 2000 below node-1 takes the content down to y 2100, more than 600 / 0.6.
            act(() => decisionOverlay()?.reportCalloutSize('node-1', { width: 200, height: 2000 }));

            const viewport = instance.setViewport.mock.lastCall?.[0] as Viewport;
            expect(viewport).toEqual(getViewportForBounds({ x: 0, y: 0, width: 300, height: 2100 }, 800, 600, 0.1, 1.2, 0.2));
            expect(viewport.zoom).toBeLessThan(0.6);
        });

        it('stops following after any move a fit did not make', async () => {
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} />);
            const instance = initMeasuredFlow();
            move(viewersMove);

            reportCallout();

            expect(instance.setViewport).not.toHaveBeenCalled();
        });

        it('saves only the viewer\'s view, so a refresh fits again until they move the diagram', async () => {
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} viewportKey="ns/id" defaultLayout={null} />);
            initMeasuredFlow();
            move(nodesFit);
            reportCallout();
            move(calloutFit);
            expect(sessionStorage.getItem('calm-hub:diagram-viewport')).toBeNull();

            move(viewersMove);

            expect(JSON.parse(sessionStorage.getItem('calm-hub:diagram-viewport')!)).toEqual({ key: 'desktop:ns/id', viewport: viewersMove });
        });

        it('leaves a restored viewport alone', async () => {
            sessionStorage.setItem(
                'calm-hub:diagram-viewport',
                JSON.stringify({ key: 'desktop:ns/id', viewport: { x: 5, y: 6, zoom: 0.8 } })
            );
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} viewportKey="ns/id" defaultLayout={null} />);
            const instance = initMeasuredFlow();

            reportCallout();

            expect(instance.setViewport).not.toHaveBeenCalled();
        });
    });

    describe('edge animation on a large diagram (#3953)', () => {
        /** A chain of nodes joined by the given number of relationships, each drawn as one edge. */
        const chain = (edges: number): CalmArchitectureSchema => ({
            nodes: Array.from({ length: edges + 1 }, (_, i) => ({
                'unique-id': `n${i}`, name: `Node ${i}`, description: 'node', 'node-type': 'service',
            })),
            relationships: Array.from({ length: edges }, (_, i) => ({
                'unique-id': `r${i}`,
                description: 'calls',
                'relationship-type': { connects: { source: { node: `n${i}` }, destination: { node: `n${i + 1}` } } },
            })),
        });
        const diagramMotion = () => document.querySelector('[data-diagram-motion]')?.getAttribute('data-diagram-motion');

        it('animates a diagram with 200 edges and starts one with 201 paused', async () => {
            const storage = createMemoryStorage();
            const { unmount } = await renderGraph(<ArchitectureGraph jsonData={chain(200)} motionStore={createMotionStore(storage, undefined)} />);
            expect(reactFlowProps()?.edges).toHaveLength(200);
            expect(diagramMotion()).toBe('running');
            unmount();

            await renderGraph(<ArchitectureGraph jsonData={chain(201)} motionStore={createMotionStore(storage, undefined)} />);
            expect(diagramMotion()).toBe('paused');
            expect(screen.getByRole('button', { name: 'Resume animation' })).toHaveAttribute('aria-pressed', 'true');
        });

        it('resumes and pauses a large diagram without changing the choice for other diagrams', async () => {
            const storage = createMemoryStorage();
            await renderGraph(<ArchitectureGraph jsonData={chain(201)} motionStore={createMotionStore(storage, undefined)} />);

            fireEvent.click(screen.getByRole('button', { name: 'Resume animation' }));
            expect(diagramMotion()).toBe('running');
            fireEvent.click(screen.getByRole('button', { name: 'Pause animation' }));
            expect(diagramMotion()).toBe('paused');
            expect(storage.getItem(MOTION_STORAGE_KEY)).toBeNull();
        });

        it('resumes a large diagram that the stored choice paused, and keeps that choice', async () => {
            const storage = createMemoryStorage();
            storage.setItem(MOTION_STORAGE_KEY, 'reduced');
            const store = createMotionStore(storage, undefined);
            await renderGraph(<ArchitectureGraph jsonData={chain(201)} motionStore={store} />);

            fireEvent.click(screen.getByRole('button', { name: 'Resume animation' }));
            expect(diagramMotion()).toBe('running');
            expect(store.getSnapshot()).toBe('reduced');
            expect(storage.getItem(MOTION_STORAGE_KEY)).toBe('reduced');
        });

        it('starts the next dropped large diagram paused after a resume', async () => {
            const storage = createMemoryStorage();
            const store = createMotionStore(storage, undefined);
            const { rerender } = await renderGraph(<ArchitectureGraph jsonData={chain(201)} motionStore={store} />);
            fireEvent.click(screen.getByRole('button', { name: 'Resume animation' }));
            expect(diagramMotion()).toBe('running');

            rerender(<ArchitectureGraph jsonData={chain(202)} motionStore={store} />);
            await settle();
            expect(diagramMotion()).toBe('paused');
        });

        it('pauses every diagram from a small one, as before', async () => {
            const storage = createMemoryStorage();
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} motionStore={createMotionStore(storage, undefined)} />);

            fireEvent.click(screen.getByRole('button', { name: 'Pause animation' }));
            expect(diagramMotion()).toBe('paused');
            expect(storage.getItem(MOTION_STORAGE_KEY)).toBe('reduced');
        });
    });

    describe('minimap (#5)', () => {
        it('renders the minimap at a fixed compact size on desktop', async () => {
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} />);
            expect(screen.getByTestId('diagram-minimap')).toBeInTheDocument();
            const style = miniMapProps()?.style as Record<string, unknown>;
            expect(style.width).toBe(132);
            expect(style.height).toBe(84);
            expect(style.overflow).toBe('hidden');
        });

        it('gives the minimap a primary-blue viewport rect and a themed mask', async () => {
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} />);
            expect(miniMapProps()?.maskStrokeColor).toBe('var(--color-interaction)');
            expect(miniMapProps()?.maskStrokeWidth).toBe(1.5);
            // The mask is no longer a prop: ReactFlow writes `maskColor` into an SVG
            // `fill` attribute, which `var()` cannot reach. It opts into the themed
            // veil in index.css by class instead.
            expect(miniMapProps()?.maskColor).toBeUndefined();
            expect(miniMapProps()?.className).toBe('calm-minimap-mask-surface');
        });

        it('hides the minimap when toggled off and persists the choice', async () => {
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} />);
            expect(screen.getByTestId('diagram-minimap')).toBeInTheDocument();
            fireEvent.click(screen.getByRole('button', { name: /hide minimap/i }));
            expect(screen.queryByTestId('diagram-minimap')).not.toBeInTheDocument();
            expect(sessionStorage.getItem('calmHub.diagramMinimapHidden')).toBe('1');
        });

        it('restores the hidden minimap when toggled back on', async () => {
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} />);
            fireEvent.click(screen.getByRole('button', { name: /hide minimap/i }));
            fireEvent.click(screen.getByRole('button', { name: /show minimap/i }));
            expect(screen.getByTestId('diagram-minimap')).toBeInTheDocument();
            expect(sessionStorage.getItem('calmHub.diagramMinimapHidden')).toBe('0');
        });

        it('starts hidden when the persisted preference says so', async () => {
            sessionStorage.setItem('calmHub.diagramMinimapHidden', '1');
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} />);
            expect(screen.queryByTestId('diagram-minimap')).not.toBeInTheDocument();
            expect(screen.getByRole('button', { name: /show minimap/i })).toBeInTheDocument();
        });
    });

    describe('presentation mode', () => {
        let storage: Storage;
        let store: PresentationModeStore;

        beforeEach(() => {
            storage = createMemoryStorage();
            store = createPresentationModeStore(storage);
        });

        afterEach(() => {
            window.location.hash = '';
        });

        const renderPresenting = () => renderGraph(<ArchitectureGraph jsonData={mockCalmData} presentationStore={store} />);
        const presentation = () => screen.getByRole('button', { name: 'Presentation mode' });

        it('starts off, with the minimap shown', async () => {
            await renderPresenting();
            expect(presentation()).toHaveAttribute('aria-pressed', 'false');
            expect(screen.getByTestId('diagram-minimap')).toBeInTheDocument();
        });

        it('turns on, hides the minimap and is kept for the session', async () => {
            await renderPresenting();
            fireEvent.click(presentation());
            expect(presentation()).toHaveAttribute('aria-pressed', 'true');
            expect(screen.queryByTestId('diagram-minimap')).not.toBeInTheDocument();
            expect(storage.getItem(PRESENTATION_MODE_KEY)).toBe('1');
        });

        it('turns off again and brings the minimap back', async () => {
            await renderPresenting();
            fireEvent.click(presentation());
            fireEvent.click(presentation());
            expect(presentation()).toHaveAttribute('aria-pressed', 'false');
            expect(screen.getByTestId('diagram-minimap')).toBeInTheDocument();
            expect(storage.getItem(PRESENTATION_MODE_KEY)).toBe('0');
        });

        it('restores the mode kept for the session', async () => {
            storage.setItem(PRESENTATION_MODE_KEY, '1');
            store = createPresentationModeStore(storage);
            await renderPresenting();
            expect(presentation()).toHaveAttribute('aria-pressed', 'true');
        });

        it('turns on from present=1 in the hash route, and keeps it when the query is dropped', async () => {
            window.location.hash = '#/finos/architectures/33/1.1.0?present=1';
            const { unmount } = await renderPresenting();
            expect(presentation()).toHaveAttribute('aria-pressed', 'true');
            unmount();
            window.location.hash = '#/finos/architectures/33/1.1.0?tab=diagram';
            await renderPresenting();
            expect(presentation()).toHaveAttribute('aria-pressed', 'true');
        });

        it('turns a kept mode off from present=0', async () => {
            store.set(true);
            window.location.hash = '#/finos/architectures/33/1.1.0?tab=diagram&present=0';
            await renderPresenting();
            expect(presentation()).toHaveAttribute('aria-pressed', 'false');
        });
    });

    describe('decision overlay', () => {
        let storage: Storage;
        let store: PresentationModeStore;

        beforeEach(() => {
            storage = createMemoryStorage();
            store = createPresentationModeStore(createMemoryStorage());
        });

        afterEach(() => {
            window.location.hash = '';
        });

        const renderPresenting = () =>
            renderGraph(<ArchitectureGraph jsonData={mockCalmData} presentationStore={store} storage={storage} />);
        const presentation = () => screen.getByRole('button', { name: 'Presentation mode' });
        const decisions = () => screen.getByRole('button', { name: 'Show decisions' });
        const shown = () => screen.getByTestId('react-flow').getAttribute('data-show-decisions');

        it('starts off', async () => {
            await renderPresenting();
            expect(decisions()).toHaveAttribute('aria-pressed', 'false');
            expect(shown()).toBe('false');
        });

        it('switches on and off with presentation mode', async () => {
            await renderPresenting();
            fireEvent.click(presentation());
            expect(decisions()).toHaveAttribute('aria-pressed', 'true');
            expect(shown()).toBe('true');
            fireEvent.click(presentation());
            expect(decisions()).toHaveAttribute('aria-pressed', 'false');
            expect(shown()).toBe('false');
        });

        it('switches on its own, leaving presentation mode and the minimap alone, and is kept for the session', async () => {
            await renderPresenting();
            fireEvent.click(decisions());
            expect(shown()).toBe('true');
            expect(presentation()).toHaveAttribute('aria-pressed', 'false');
            expect(screen.getByTestId('diagram-minimap')).toBeInTheDocument();
            expect(storage.getItem('calmHub.diagramDecisionsShown')).toBe('1');
        });

        it('can be switched off while presenting, and follows presentation mode again when that is switched', async () => {
            store.set(true);
            await renderPresenting();
            fireEvent.click(decisions());
            expect(shown()).toBe('false');
            expect(presentation()).toHaveAttribute('aria-pressed', 'true');
            fireEvent.click(presentation());
            fireEvent.click(presentation());
            expect(shown()).toBe('true');
            expect(storage.getItem('calmHub.diagramDecisionsShown')).toBeNull();
        });

        it('restores the choice kept for the session', async () => {
            storage.setItem('calmHub.diagramDecisionsShown', '1');
            await renderPresenting();
            expect(shown()).toBe('true');
            expect(presentation()).toHaveAttribute('aria-pressed', 'false');
        });

        it('turns on with present=1, over a choice kept for the session', async () => {
            storage.setItem('calmHub.diagramDecisionsShown', '0');
            window.location.hash = '#/finos/architectures/33/1.1.0?present=1';
            await renderPresenting();
            expect(shown()).toBe('true');
            expect(storage.getItem('calmHub.diagramDecisionsShown')).toBeNull();
        });

        it('gives the diagram the elements\' display names, a relationship by its nodes', async () => {
            await renderPresenting();
            expect(screen.getByTestId('react-flow')).toHaveAttribute('data-relationship-label', 'Service A → Database B');
        });
    });

    describe('animation toggle', () => {
        it('offers a pause-animation control on desktop', async () => {
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} />);
            expect(screen.getByRole('button', { name: /pause animation/i })).toBeInTheDocument();
        });
    });

    describe('snap to grid', () => {
        it('snaps a drag to the 16 px grid by default', async () => {
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} snapToGridStore={createSnapToGridStore(createMemoryStorage())} />);

            expect(reactFlowProps()?.snapToGrid).toBe(true);
            expect(reactFlowProps()?.snapGrid).toEqual([16, 16]);
            expect(screen.getByRole('button', { name: 'Snap to grid' })).toHaveAttribute('aria-pressed', 'true');
        });

        it('turns off, keeps the choice, and starts off on the next diagram', async () => {
            const storage = createMemoryStorage();
            const { unmount } = await renderGraph(<ArchitectureGraph jsonData={mockCalmData} snapToGridStore={createSnapToGridStore(storage)} />);

            fireEvent.click(screen.getByRole('button', { name: 'Snap to grid' }));

            expect(reactFlowProps()?.snapToGrid).toBe(false);
            expect(screen.getByRole('button', { name: 'Snap to grid' })).toHaveAttribute('aria-pressed', 'false');
            expect(storage.getItem(SNAP_TO_GRID_KEY)).toBe('0');

            unmount();
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} snapToGridStore={createSnapToGridStore(storage)} />);
            expect(reactFlowProps()?.snapToGrid).toBe(false);
        });
    });

    it('offers an image export on desktop', async () => {
        await renderGraph(<ArchitectureGraph jsonData={mockCalmData} />);
        expect(screen.getByRole('button', { name: 'Export image' })).toBeInTheDocument();
    });

    describe('mobile', () => {
        const originalMatchMedia = window.matchMedia;
        function mockMobileViewport() {
            window.matchMedia = (query: string) =>
                ({
                    matches: query.includes('max-width: 1023px'),
                    media: query,
                    onchange: null,
                    addEventListener: () => {},
                    removeEventListener: () => {},
                    addListener: () => {},
                    removeListener: () => {},
                    dispatchEvent: () => false,
                }) as unknown as MediaQueryList;
        }
        afterEach(() => {
            // Restore the default (desktop) matchMedia so later tests aren't left mobile.
            window.matchMedia = originalMatchMedia;
            vi.restoreAllMocks();
        });

        it('offers the snap-to-grid toggle on mobile, where nodes can still be dragged', async () => {
            mockMobileViewport();
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} snapToGridStore={createSnapToGridStore(createMemoryStorage())} />);

            fireEvent.click(screen.getByRole('button', { name: 'Snap to grid' }));

            expect(reactFlowProps()?.snapToGrid).toBe(false);
        });

        it('omits the minimap on mobile (Frame F shows no minimap)', async () => {
            mockMobileViewport();
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} />);
            expect(screen.queryByTestId('diagram-minimap')).not.toBeInTheDocument();
        });

        it('offers text size controls on desktop', async () => {
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} />);
            expect(screen.getByRole('button', { name: 'Smaller diagram text' })).toBeInTheDocument();
            expect(screen.getByRole('button', { name: 'Larger diagram text' })).toBeInTheDocument();
        });

        it('has no text size controls on mobile', async () => {
            mockMobileViewport();
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} />);
            expect(screen.queryByRole('button', { name: 'Larger diagram text' })).not.toBeInTheDocument();
        });

        it('has no pause-animation control on mobile, where the OS setting applies', async () => {
            mockMobileViewport();
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} />);
            expect(screen.queryByRole('button', { name: /pause animation/i })).not.toBeInTheDocument();
        });

        it('has no image export on mobile', async () => {
            mockMobileViewport();
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} />);
            expect(screen.queryByRole('button', { name: 'Export image' })).not.toBeInTheDocument();
        });

        it('renders visible zoom controls on mobile (#11)', async () => {
            mockMobileViewport();
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} />);
            // Controls now render on mobile too (they were desktop-only before).
            expect(screen.getByTestId('rf-controls')).toBeInTheDocument();
        });

        it('always fits the view on load on mobile, ignoring any saved viewport (#10)', async () => {
            // Seed a saved viewport under the mobile-namespaced key; mobile must still
            // fit (not restore) so a dense graph fits 390px rather than overflow.
            sessionStorage.setItem(
                'calm-hub:diagram-viewport',
                JSON.stringify({ key: 'mobile:ns/id', viewport: { x: 0, y: 0, zoom: 1 } })
            );
            mockMobileViewport();
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} viewportKey="ns/id" defaultLayout={null} />);
            expect(reactFlowProps()?.fitView).toBe(true);
            expect(reactFlowProps()?.defaultViewport).toBeUndefined();
            // Floor drops to the pane minZoom (0.1) + tighter padding so even a wide
            // dense graph (e.g. TraderX fits 390px only at ~0.16) isn't clipped.
            expect(reactFlowProps()?.fitViewOptions).toEqual({ padding: 0.1, maxZoom: 1.2 });
        });

        it('does not re-fit when a node drag changes the zoom floor (#3953)', async () => {
            mockMobileViewport();
            vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
            vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
            const wide = [
                { id: 'node-1', position: { x: 0, y: 0 } },
                { id: 'node-2', position: { x: 16000, y: 3000 } },
            ];
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} viewportKey="ns/wide" defaultLayout={wide} />);
            const fitView = vi.fn();
            act(() => (reactFlowProps()?.onInit as (i: unknown) => void)({ fitView }));
            fitView.mockClear();

            act(() =>
                (reactFlowProps()?.onNodesChange as (changes: unknown[]) => void)([
                    { type: 'position', id: 'node-2', position: { x: 32000, y: 3000 }, dragging: true },
                ])
            );
            expect(reactFlowProps()?.minZoom).toBeCloseTo(0.0125, 6);
            expect(fitView).not.toHaveBeenCalled();
        });

        it('captures the instance via onInit on mobile and re-fits on viewport resize (#10)', async () => {
            mockMobileViewport();
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} />);

            // onInit is wired on both devices (captured here on mobile) so a resize can re-fit.
            const onInit = reactFlowProps()?.onInit as
                | ((i: { fitView: (o?: unknown) => void }) => void)
                | undefined;
            expect(typeof onInit).toBe('function');

            const fitView = vi.fn();
            onInit?.({ fitView });

            // A viewport resize re-fits with the mobile options so the graph keeps
            // fitting 390px after rotation / iOS chrome collapse.
            window.dispatchEvent(new Event('resize'));
            expect(fitView).toHaveBeenCalledWith({ padding: 0.1, minZoom: 0.1, maxZoom: 1.2 });
        });

        it('takes in the decision callouts when it re-fits on a resize, and with its fit button', async () => {
            mockMobileViewport();
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} />);
            const instance = initMeasuredFlow();
            reportCallout();
            const fit = getViewportForBounds(contentWithCallout, 800, 600, 0.1, 1.2, 0.1);

            window.dispatchEvent(new Event('resize'));
            expect(instance.setViewport).toHaveBeenLastCalledWith(fit);

            instance.setViewport.mockClear();
            (controlsProps()?.onFitView as () => void)();
            expect(instance.setViewport).toHaveBeenCalledWith(fit);
            expect(instance.fitView).not.toHaveBeenCalled();
        });
    });

    describe('default layout precedence', () => {
        const key = 'ns/id';

        function nodePosition(id: string) {
            const nodes = reactFlowProps()?.nodes as Node[] | undefined;
            return nodes?.find((n) => n.id === id)?.position;
        }

        it('applies local scratch over the default layout when both exist', async () => {
            saveNodePositions(key, [{ id: 'node-1', position: { x: 111, y: 222 }, data: {} }] as Node[]);

            await renderGraph(
                <ArchitectureGraph
                    jsonData={mockCalmData}
                    viewportKey={key}
                    defaultLayout={[{ id: 'node-1', position: { x: 999, y: 999 } }]}
                />
            );

            expect(nodePosition('node-1')).toEqual({ x: 111, y: 222 });
        });

        it('applies the server default when no local scratch is stored', async () => {
            await renderGraph(
                <ArchitectureGraph
                    jsonData={mockCalmData}
                    viewportKey={key}
                    defaultLayout={[{ id: 'node-1', position: { x: 333, y: 444 } }]}
                />
            );

            expect(nodePosition('node-1')).toEqual({ x: 333, y: 444 });
        });

        it('falls back to the auto-layout when neither scratch nor a server default exist', async () => {
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} viewportKey={key} defaultLayout={null} />);

            // No loading gate, no forced position — the graph renders with dagre's own layout.
            expect(screen.getByTestId('react-flow')).toBeInTheDocument();
            expect(nodePosition('node-1')).toBeDefined();
        });

        it('applies the automatic layout, with the route of each edge, when nothing is saved', async () => {
            const route = { points: [{ x: 1, y: 2 }, { x: 3, y: 4 }], source: { x: 0, y: 0, width: 1, height: 1 }, target: { x: 0, y: 0, width: 1, height: 1 } };
            vi.mocked(layoutWithElk).mockImplementationOnce(async (nodes, edges) => ({
                nodes: nodes.map((node) => ({ ...node, position: { x: 7, y: 9 } })),
                edges: edges.map((edge) => ({ ...edge, data: { ...edge.data, route } })),
            }));
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} viewportKey={key} defaultLayout={null} />);

            expect(nodePosition('node-1')).toEqual({ x: 7, y: 9 });
            expect((reactFlowProps()?.edges as { data: { route?: unknown } }[])[0].data.route).toEqual(route);
        });

        it('keeps a saved layout over the automatic layout', async () => {
            vi.mocked(layoutWithElk).mockImplementationOnce(async (nodes, edges) => ({
                nodes: nodes.map((node) => ({ ...node, position: { x: 7, y: 9 } })),
                edges,
            }));
            await renderGraph(
                <ArchitectureGraph jsonData={mockCalmData} viewportKey={key} defaultLayout={[{ id: 'node-1', position: { x: 333, y: 444 } }]} />
            );

            expect(nodePosition('node-1')).toEqual({ x: 333, y: 444 });
        });

        it('uses the basic layout when the automatic layout fails', async () => {
            const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
            vi.mocked(layoutWithElk).mockRejectedValueOnce(new Error('no layout'));
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} viewportKey={key} defaultLayout={null} />);

            expect(nodePosition('node-1')).toBeDefined();
            expect((reactFlowProps()?.edges as { data: { route?: unknown } }[])[0].data.route).toBeUndefined();
            quiet.mockRestore();
        });

        describe('drawing the diagram again', () => {
            const nodesShown = () => reactFlowProps()?.nodes as Node[];
            const edgesShown = () => reactFlowProps()?.edges as { id: string; source: string; target: string; data: Record<string, unknown>; style?: { opacity?: number } }[];
            const onNodesChange = (changes: unknown[]) => act(() => (reactFlowProps()?.onNodesChange as (c: unknown[]) => void)(changes));

            it('styles a flow step at once, with no new layout', async () => {
                const step = (state: string) => ({
                    ...mockCalmData,
                    relationships: mockCalmData.relationships!.map((r) => ({ ...r, 'flow-state': state })),
                }) as CalmArchitectureSchema;
                const { rerender } = await renderGraph(<ArchitectureGraph jsonData={step('dimmed')} />);
                const layouts = vi.mocked(layoutWithElk).mock.calls.length;

                rerender(<ArchitectureGraph jsonData={step('active')} />);
                await settle();

                expect(vi.mocked(layoutWithElk).mock.calls.length).toBe(layouts);
                expect(edgesShown()[0].data.flowActive).toBe(true);
            });

            it('starts with the containers in initialFolded folded, and lays the diagram out again when one opens', async () => {
                const system = {
                    nodes: [
                        ...mockCalmData.nodes!,
                        { 'unique-id': 'user', name: 'User', description: 'A user', 'node-type': 'actor' },
                        { 'unique-id': 'sys', name: 'System', description: 'A system', 'node-type': 'system' },
                    ],
                    relationships: [
                        ...mockCalmData.relationships!,
                        { 'unique-id': 'uses', 'relationship-type': { connects: { source: { node: 'user' }, destination: { node: 'node-1' } } } },
                        { 'unique-id': 'holds', 'relationship-type': { 'composed-of': { container: 'sys', nodes: ['node-1', 'node-2'] } } },
                    ],
                } as CalmArchitectureSchema;
                const laidOut = () => vi.mocked(layoutWithElk).mock.lastCall![0].map((n) => n.id).sort();
                await renderGraph(<ArchitectureGraph jsonData={system} initialFolded={['sys']} />);

                expect(laidOut()).toEqual(['sys', 'user']);
                expect(edgesShown().map((e) => [e.source, e.target])).toEqual([['user', 'sys']]);

                act(() => (nodesShown().find((n) => n.id === 'sys')!.data.onToggleFold as () => void)());
                await settle();

                expect(laidOut()).toEqual(['node-1', 'node-2', 'sys', 'user']);
                expect(nodesShown().find((n) => n.id === 'sys')!.data.folded).toBeUndefined();
            });

            it('pushes away a node that a container covers when it opens in a saved layout, and keeps the push', async () => {
                const system = {
                    nodes: [
                        ...mockCalmData.nodes!,
                        { 'unique-id': 'user', name: 'User', description: 'A user', 'node-type': 'actor' },
                        { 'unique-id': 'sys', name: 'System', description: 'A system', 'node-type': 'system' },
                    ],
                    relationships: [
                        ...mockCalmData.relationships!,
                        { 'unique-id': 'holds', 'relationship-type': { 'composed-of': { container: 'sys', nodes: ['node-1', 'node-2'] } } },
                    ],
                } as CalmArchitectureSchema;
                const saved = [{ id: 'sys', position: { x: 0, y: 0 } }, { id: 'user', position: { x: 300, y: 0 } }];
                await renderGraph(<ArchitectureGraph jsonData={system} viewportKey={key} defaultLayout={saved} initialFolded={['sys']} />);
                expect(nodePosition('user')).toEqual({ x: 300, y: 0 });

                act(() => (nodesShown().find((n) => n.id === 'sys')!.data.onToggleFold as () => void)());
                await settle();
                // The fold moves the nodes there and hides the edges until they stand still.
                const pane = screen.getByTestId('react-flow').closest('[data-diagram-folding]')!;
                expect(pane.getAttribute('data-diagram-folding')).toBe('true');
                await finishFold();
                expect(pane.getAttribute('data-diagram-folding')).toBe('false');

                const sys = nodesShown().find((n) => n.id === 'sys')!;
                expect(sys.position).toEqual({ x: 0, y: 0 });
                const user = nodePosition('user')!;
                expect(user.x >= sys.width! || user.y >= sys.height!).toBe(true);
                expect(loadStoredNodePositions(key)?.find((p) => p.id === 'user')?.position).toEqual(user);
            });

            it('makes room for a container that a layout stored while it was folded, when it is drawn open', async () => {
                const system = {
                    nodes: [
                        ...mockCalmData.nodes!,
                        { 'unique-id': 'user', name: 'User', description: 'A user', 'node-type': 'actor' },
                        { 'unique-id': 'sys', name: 'System', description: 'A system', 'node-type': 'system' },
                    ],
                    relationships: [
                        ...mockCalmData.relationships!,
                        { 'unique-id': 'holds', 'relationship-type': { 'composed-of': { container: 'sys', nodes: ['node-1', 'node-2'] } } },
                    ],
                } as CalmArchitectureSchema;
                const saved = [{ id: 'sys', position: { x: 0, y: 0 } }, { id: 'user', position: { x: 300, y: 0 } }];
                const layoutStorage = createMemoryStorage();
                await renderGraph(<ArchitectureGraph jsonData={system} viewportKey={key} defaultLayout={saved} initialFolded={[]} layoutStorage={layoutStorage} />);
                const sys = nodesShown().find((n) => n.id === 'sys')!;
                const user = nodePosition('user')!;
                expect(user.x >= sys.width! || user.y >= sys.height!).toBe(true);
                // Only viewing the saved layout stores no local positions, so a later saved layout still shows.
                expect(loadStoredNodePositions(key, layoutStorage)).toBeNull();
            });

            it('draws a merged edge bold when one of its other relationships is selected', async () => {
                const system = {
                    nodes: [
                        ...mockCalmData.nodes!,
                        { 'unique-id': 'user', name: 'User', description: 'A user', 'node-type': 'actor' },
                        { 'unique-id': 'sys', name: 'System', description: 'A system', 'node-type': 'system' },
                    ],
                    relationships: [
                        { 'unique-id': 'holds', 'relationship-type': { 'composed-of': { container: 'sys', nodes: ['node-1', 'node-2'] } } },
                        { 'unique-id': 'to-1', 'relationship-type': { connects: { source: { node: 'user' }, destination: { node: 'node-1' } } } },
                        { 'unique-id': 'to-2', 'relationship-type': { connects: { source: { node: 'user' }, destination: { node: 'node-2' } } } },
                    ],
                } as CalmArchitectureSchema;
                await renderGraph(<ArchitectureGraph jsonData={system} initialFolded={['sys']} selectedElement="to-2" />);
                expect(edgesShown()).toHaveLength(1);
                expect((edgesShown()[0] as { selected?: boolean }).selected).toBe(true);
            });

            it('keeps the folds the user made when the diagram is drawn again, as after a refresh', async () => {
                const system = {
                    nodes: [
                        ...mockCalmData.nodes!,
                        { 'unique-id': 'sys', name: 'System', description: 'A system', 'node-type': 'system' },
                    ],
                    relationships: [
                        ...mockCalmData.relationships!,
                        { 'unique-id': 'holds', 'relationship-type': { 'composed-of': { container: 'sys', nodes: ['node-1', 'node-2'] } } },
                    ],
                } as CalmArchitectureSchema;
                const folded = () => nodesShown().find((n) => n.id === 'sys')!.data.folded !== undefined;
                const first = await renderGraph(<ArchitectureGraph jsonData={system} viewportKey={key} defaultLayout={null} initialFolded={[]} />);
                expect(folded()).toBe(false);
                act(() => (nodesShown().find((n) => n.id === 'sys')!.data.onToggleFold as () => void)());
                await settle();
                await finishFold();
                expect(folded()).toBe(true);
                first.unmount();

                await renderGraph(<ArchitectureGraph jsonData={system} viewportKey={key} defaultLayout={null} initialFolded={[]} />);
                expect(folded()).toBe(true);
            });

            describe('a fold with other changes', () => {
                // user stands outside sys, which holds node-1 and node-2.
                const system = {
                    nodes: [
                        ...mockCalmData.nodes!,
                        { 'unique-id': 'user', name: 'User', description: 'A user', 'node-type': 'actor' },
                        { 'unique-id': 'sys', name: 'System', description: 'A system', 'node-type': 'system' },
                    ],
                    relationships: [
                        ...mockCalmData.relationships!,
                        { 'unique-id': 'holds', 'relationship-type': { 'composed-of': { container: 'sys', nodes: ['node-1', 'node-2'] } } },
                    ],
                } as CalmArchitectureSchema;
                const toggle = () => act(() => (nodesShown().find((n) => n.id === 'sys')!.data.onToggleFold as () => void)());
                const isFolded = () => nodesShown().find((n) => n.id === 'sys')!.data.folded !== undefined;
                // A drag that ends sends a move while dragging first, as React Flow does.
                const drag = (id: string, position: { x: number; y: number }, dragging: boolean) => {
                    onNodesChange([{ type: 'position', id, position, dragging: true }]);
                    if (!dragging) onNodesChange([{ type: 'position', id, position, dragging: false }]);
                };

                it('finds a node that a fold hides, and shows the match on its folded container', async () => {
                    await renderGraph(<ArchitectureGraph jsonData={system} initialFolded={['sys']} />);
                    fireEvent.change(screen.getByPlaceholderText('Search nodes...'), { target: { value: 'Database' } });
                    expect(nodesShown().find((n) => n.id === 'sys')?.style?.opacity).toBe(1);
                    expect(nodesShown().find((n) => n.id === 'user')?.style?.opacity).toBe(0.15);

                    fireEvent.change(screen.getByPlaceholderText('Search nodes...'), { target: { value: 'User' } });
                    expect(nodesShown().find((n) => n.id === 'sys')?.style?.opacity).toBe(0.15);
                    expect(nodesShown().find((n) => n.id === 'user')?.style?.opacity).toBe(1);

                    // A folded container also matches on its own name.
                    fireEvent.change(screen.getByPlaceholderText('Search nodes...'), { target: { value: 'System' } });
                    expect(nodesShown().find((n) => n.id === 'sys')?.style?.opacity).toBe(1);
                    expect(nodesShown().find((n) => n.id === 'user')?.style?.opacity).toBe(0.15);
                });

                it('keeps the match of a search made before a fold on the folded container', async () => {
                    await renderGraph(<ArchitectureGraph jsonData={system} initialFolded={[]} />);
                    fireEvent.change(screen.getByPlaceholderText('Search nodes...'), { target: { value: 'Database' } });
                    toggle();
                    await settle();
                    await finishFold();
                    expect(isFolded()).toBe(true);
                    expect(nodesShown().find((n) => n.id === 'sys')?.style?.opacity).toBe(1);
                    expect(nodesShown().find((n) => n.id === 'user')?.style?.opacity).toBe(0.15);
                });

                it('takes the finished places, not a frame of the move, when the viewer folds again during it', async () => {
                    // user stands where sys covers it once open, so the open pushes it away over the move.
                    const openOver = async (foldDuringMove: boolean) => {
                        const view = await renderGraph(<ArchitectureGraph jsonData={system} initialFolded={['sys']} />);
                        const at = nodesShown().find((n) => n.id === 'sys')!.position;
                        drag('user', { x: at.x + 40, y: at.y + 20 }, false);
                        await settle();
                        toggle();
                        await settle();
                        if (foldDuringMove) {
                            await act(() => new Promise<void>((resolve) => setTimeout(resolve, FOLD_MS / 2)));
                            toggle();
                            await settle();
                        }
                        await finishFold();
                        const user = nodesShown().find((n) => n.id === 'user')!.position;
                        view.unmount();
                        return user;
                    };
                    const pushed = await openOver(false);
                    expect(await openOver(true)).toEqual(pushed);
                });

                it('keeps the folds in the layout storage it is given', async () => {
                    const layoutStorage = createMemoryStorage();
                    await renderGraph(<ArchitectureGraph jsonData={system} viewportKey="ns/folds" defaultLayout={null} initialFolded={[]} layoutStorage={layoutStorage} />);
                    toggle();
                    await settle();
                    expect(loadFolds('ns/folds', layoutStorage)).toEqual(new Set(['sys']));
                    expect(loadFolds('ns/folds')).toBeNull();
                });

                it('leaves a node that the viewer drags while the nodes move under the pointer', async () => {
                    await renderGraph(<ArchitectureGraph jsonData={system} initialFolded={[]} />);
                    toggle();
                    await settle();
                    drag('user', { x: 999, y: 555 }, true);
                    await finishFold();
                    expect(nodesShown().find((n) => n.id === 'user')!.position).toEqual({ x: 999, y: 555 });
                });

                it('keeps a selection made while the nodes move', async () => {
                    const { rerender } = await renderGraph(<ArchitectureGraph jsonData={system} initialFolded={[]} selectedElement={null} />);
                    toggle();
                    await settle();
                    rerender(<ArchitectureGraph jsonData={system} initialFolded={[]} selectedElement="user" />);
                    await finishFold();
                    expect(nodesShown().find((n) => n.id === 'user')!.selected).toBe(true);
                });

                it('keeps the dragged places of a dropped diagram through a fold', async () => {
                    await renderGraph(<ArchitectureGraph jsonData={system} initialFolded={[]} />);
                    drag('user', { x: 999, y: 555 }, false);
                    await settle();
                    toggle();
                    await settle();
                    await finishFold();
                    expect(isFolded()).toBe(true);
                    expect(nodesShown().find((n) => n.id === 'user')!.position).toEqual({ x: 999, y: 555 });
                });

                it('keeps the saved place of a node that a fold hides when the viewer then drags another node', async () => {
                    await renderGraph(<ArchitectureGraph jsonData={system} viewportKey={key} defaultLayout={null} initialFolded={[]} />);
                    drag('node-1', { x: 50, y: 60 }, false);
                    await settle();
                    const placed = loadStoredNodePositions(key)!.find((p) => p.id === 'node-1')!.position;
                    toggle();
                    await settle();
                    await finishFold();
                    drag('user', { x: 999, y: 555 }, false);
                    await settle();
                    expect(loadStoredNodePositions(key)!.find((p) => p.id === 'node-1')?.position).toEqual(placed);
                });

                it('keeps the folds when the diagram gets a new click handler', async () => {
                    const { rerender } = await renderGraph(<ArchitectureGraph jsonData={system} initialFolded={[]} onNodeClick={() => {}} />);
                    toggle();
                    await settle();
                    await finishFold();
                    rerender(<ArchitectureGraph jsonData={system} initialFolded={[]} onNodeClick={() => {}} />);
                    await settle();
                    expect(isFolded()).toBe(true);
                });
            });

            it('keeps the route that a drag gave an edge when a flow step draws the diagram again', async () => {
                const step = (state: string) => ({
                    ...mockCalmData,
                    relationships: mockCalmData.relationships!.map((r) => ({ ...r, 'flow-state': state })),
                }) as CalmArchitectureSchema;
                const box = (x: number) => ({ x, y: 0, width: 200, height: 100 });
                // The layout routes rel-1 with node-2 at x 400. The saved layout puts node-2 at x 600.
                vi.mocked(layoutWithElk).mockImplementationOnce(async (nodes, edges) => ({
                    nodes: nodes.map((n) => ({ ...n, position: { x: n.id === 'node-1' ? 0 : 400, y: 0 } })),
                    edges: edges.map((e) => ({ ...e, data: { ...e.data, route: { points: [{ x: 200, y: 50 }, { x: 400, y: 50 }], source: box(0), target: box(400) } } })),
                }));
                const saved = [{ id: 'node-1', position: { x: 0, y: 0 } }, { id: 'node-2', position: { x: 600, y: 0 } }];
                const { rerender } = await renderGraph(<ArchitectureGraph jsonData={step('dimmed')} viewportKey={key} defaultLayout={saved} />);
                onNodesChange(['node-1', 'node-2'].map((id) => ({ type: 'dimensions', id, dimensions: { width: 200, height: 100 } })));
                await settle();
                const routeTarget = () => (edgesShown()[0].data.route as { target: { x: number } } | undefined)?.target.x;
                await vi.waitFor(() => expect(routeTarget()).toBe(600));

                rerender(<ArchitectureGraph jsonData={step('active')} viewportKey={key} defaultLayout={saved} />);
                await settle();
                expect(edgesShown()[0].data.flowActive).toBe(true);
                expect(routeTarget()).toBe(600);
            });

            it('keeps a dragged position when presentation mode lays the diagram out again', async () => {
                await renderGraph(<ArchitectureGraph jsonData={mockCalmData} presentationStore={createPresentationModeStore(createMemoryStorage())} />);
                onNodesChange([{ type: 'position', id: 'node-1', position: { x: 543, y: 321 }, dragging: true }]);
                onNodesChange([{ type: 'position', id: 'node-1', position: { x: 543, y: 321 }, dragging: false }]);

                fireEvent.click(screen.getByRole('button', { name: 'Presentation mode' }));
                await settle();

                expect(vi.mocked(layoutWithElk).mock.lastCall?.[2]).toEqual({ presenting: true, scale: 1 });
                expect(nodesShown().find((n) => n.id === 'node-1')?.position).toEqual({ x: 543, y: 321 });
            });

            it('marks the selected element from the details panel, also after a new layout, and clears it with the panel', async () => {
                const selected = () => [...nodesShown(), ...(reactFlowProps()?.edges as Node[])].filter((e) => e.selected).map((e) => e.id);
                const presentationStore = createPresentationModeStore(createMemoryStorage());
                const { rerender } = await renderGraph(<ArchitectureGraph jsonData={mockCalmData} selectedElement="rel-1" presentationStore={presentationStore} />);
                const [edge] = edgesShown();
                expect(selected()).toEqual([edge.id]);

                fireEvent.click(screen.getByRole('button', { name: 'Presentation mode' }));
                await settle();
                expect(selected()).toEqual([edge.id]);

                rerender(<ArchitectureGraph jsonData={mockCalmData} selectedElement="node-2" presentationStore={presentationStore} />);
                await settle();
                expect(selected()).toEqual(['node-2']);

                rerender(<ArchitectureGraph jsonData={mockCalmData} selectedElement={null} presentationStore={presentationStore} />);
                await settle();
                expect(selected()).toEqual([]);
            });

            it('keeps the element selected in the details panel when React Flow changes its own selection', async () => {
                await renderGraph(<ArchitectureGraph jsonData={mockCalmData} selectedElement="node-1" />);
                onNodesChange([{ type: 'select', id: 'node-1', selected: false }, { type: 'select', id: 'node-2', selected: true }]);
                act(() => (reactFlowProps()?.onEdgesChange as (c: unknown[]) => void)([{ type: 'select', id: edgesShown()[0].id, selected: true }]));

                expect(nodesShown().filter((n) => n.selected).map((n) => n.id)).toEqual(['node-1']);
                expect((reactFlowProps()?.edges as Node[]).some((e) => e.selected)).toBe(false);
            });

            it('keeps the search when presentation mode lays the diagram out again', async () => {
                await renderGraph(<ArchitectureGraph jsonData={mockCalmData} presentationStore={createPresentationModeStore(createMemoryStorage())} />);
                fireEvent.change(screen.getByPlaceholderText('Search nodes...'), { target: { value: 'Database' } });

                fireEvent.click(screen.getByRole('button', { name: 'Presentation mode' }));
                await settle();

                expect(nodesShown().find((n) => n.id === 'node-1')?.style?.opacity).toBe(0.15);
                expect(nodesShown().find((n) => n.id === 'node-2')?.style?.opacity).toBe(1);
            });

            it('lays the diagram out again with the size a card is drawn at', async () => {
                await renderGraph(<ArchitectureGraph jsonData={mockCalmData} />);
                const layouts = vi.mocked(layoutWithElk).mock.calls.length;

                onNodesChange([{ type: 'dimensions', id: 'node-1', dimensions: { width: 220, height: 112 } }]);
                await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0))));
                await settle();

                expect(vi.mocked(layoutWithElk).mock.calls.length).toBe(layouts + 1);
                expect(vi.mocked(layoutWithElk).mock.lastCall?.[4]?.get('node-1')).toEqual({ width: 220, height: 112 });
            });

            describe('keeping an opened container in view', () => {
                const system = {
                    nodes: [
                        ...mockCalmData.nodes!,
                        { 'unique-id': 'sys', name: 'System', description: 'A system', 'node-type': 'system' },
                    ],
                    relationships: [
                        ...mockCalmData.relationships!,
                        { 'unique-id': 'holds', 'relationship-type': { 'composed-of': { container: 'sys', nodes: ['node-1', 'node-2'] } } },
                    ],
                } as CalmArchitectureSchema;

                /** Opens sys, which the layout puts at `at`, 400 × 300, in an 800 × 600 pane shown at zoom 0.5 from (0, 0). */
                async function openAt(at: { x: number; y: number }) {
                    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
                    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
                    await renderGraph(<ArchitectureGraph jsonData={system} initialFolded={['sys']} />);
                    // Each move of the view, and where the container was drawn when the view started to move.
                    const moves: { viewport: { x: number; y: number; zoom: number }; options: unknown; from: unknown }[] = [];
                    const setViewport = vi.fn((viewport: { x: number; y: number; zoom: number }, options: unknown) => {
                        moves.push({ viewport, options, from: nodesShown().find((n) => n.id === 'sys')?.position });
                    });
                    const instance = { fitView: vi.fn(), getViewport: () => ({ x: 0, y: 0, zoom: 0.5 }), getNodes: () => [], getInternalNode: () => undefined, setViewport };
                    act(() => (reactFlowProps()?.onInit as (i: unknown) => void)(instance));
                    vi.mocked(layoutWithElk).mockImplementationOnce(async (nodes, edges) => ({
                        nodes: nodes.map((node) => (node.id === 'sys' ? { ...node, position: at, width: 400, height: 300 } : node)),
                        edges,
                    }));
                    act(() => (nodesShown().find((n) => n.id === 'sys')!.data.onToggleFold as () => void)());
                    await settle();
                    await finishFold();
                    return moves;
                }

                it('moves the view with the nodes when the container opens past the edge of the pane, so it stays in sight', async () => {
                    // At zoom 0.5 the container spans x 700 to 900 on screen, past the 800 wide pane.
                    const moves = await openAt({ x: 1400, y: 0 });
                    expect(moves).toHaveLength(1);
                    const [{ viewport: { x, y, zoom }, options, from }] = moves;
                    expect(from).not.toEqual({ x: 1400, y: 0 });
                    expect(options).toEqual(expect.objectContaining({ duration: 900 }));
                    expect(zoom).toBeLessThanOrEqual(0.5);
                    expect(1400 * zoom + x).toBeGreaterThanOrEqual(0);
                    expect(1800 * zoom + x).toBeLessThanOrEqual(800);
                    expect(300 * zoom + y).toBeLessThanOrEqual(600);
                    expect(nodesShown().find((n) => n.id === 'sys')!.position).toEqual({ x: 1400, y: 0 });
                });

                it('leaves the view alone when the opened container is in the pane', async () => {
                    expect(await openAt({ x: 1000, y: 500 })).toEqual([]);
                });
            });

            it('lays the diagram out once on a fold, with the sizes the cards were drawn at', async () => {
                const system = {
                    nodes: [
                        ...mockCalmData.nodes!,
                        { 'unique-id': 'user', name: 'User', description: 'A user', 'node-type': 'actor' },
                        { 'unique-id': 'sys', name: 'System', description: 'A system', 'node-type': 'system' },
                    ],
                    relationships: [
                        ...mockCalmData.relationships!,
                        { 'unique-id': 'holds', 'relationship-type': { 'composed-of': { container: 'sys', nodes: ['node-1', 'node-2'] } } },
                    ],
                } as CalmArchitectureSchema;
                await renderGraph(<ArchitectureGraph jsonData={system} initialFolded={[]} />);
                onNodesChange([{ type: 'dimensions', id: 'user', dimensions: { width: 220, height: 112 } }]);
                await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0))));
                await settle();
                const layouts = vi.mocked(layoutWithElk).mock.calls.length;

                act(() => (nodesShown().find((n) => n.id === 'sys')!.data.onToggleFold as () => void)());
                await settle();
                await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0))));
                await settle();

                expect(vi.mocked(layoutWithElk).mock.calls.length).toBe(layouts + 1);
                expect(vi.mocked(layoutWithElk).mock.lastCall?.[4]?.get('user')).toEqual({ width: 220, height: 112 });
            });
        });

        it('shows a loading placeholder and withholds the graph while the server default is still loading', async () => {
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} viewportKey={key} defaultLayout={undefined} />);

            expect(screen.getByText('Loading saved layout…')).toBeInTheDocument();
            expect(screen.queryByTestId('react-flow')).not.toBeInTheDocument();
        });

        it('does not gate on a missing viewportKey (e.g. a dropped file) even with defaultLayout undefined', async () => {
            await renderGraph(<ArchitectureGraph jsonData={mockCalmData} defaultLayout={undefined} />);

            expect(screen.getByTestId('react-flow')).toBeInTheDocument();
        });

        it('falls back to scratch when no default layout is provided, then applies default on epoch bump after scratch is cleared', async () => {
            saveNodePositions(key, [{ id: 'node-1', position: { x: 111, y: 222 }, data: {} }] as Node[]);

            const { rerender } = await renderGraph(
                <ArchitectureGraph
                    jsonData={mockCalmData}
                    viewportKey={key}
                    defaultLayout={null}
                    layoutEpoch={0}
                />
            );
            expect(nodePosition('node-1')).toEqual({ x: 111, y: 222 });

            // Simulate save/reset: scratch is cleared before the epoch bumps.
            clearStoredNodePositions(key);
            rerender(
                <ArchitectureGraph
                    jsonData={mockCalmData}
                    viewportKey={key}
                    defaultLayout={[{ id: 'node-1', position: { x: 333, y: 444 } }]}
                    layoutEpoch={1}
                />
            );
            await settle();

            expect(nodePosition('node-1')).toEqual({ x: 333, y: 444 });
        });

        it('does not remount ReactFlow on a layoutEpoch bump, so the current viewport survives a save/reset', async () => {
            // The ReactFlow `key` used to fold in layoutEpoch, forcing a remount on
            // every reset. But savedViewport is memoised on storageKey alone (never
            // recomputed by an epoch bump), so a remount restored defaultViewport
            // from whatever was read at *mount* time, not the user's current pan/
            // zoom — the canvas would snap back on every save. The remount was never
            // needed for positions: the parse effect already has layoutEpoch in its
            // own deps and re-applies on its own (proved by the test above).
            const { rerender } = await renderGraph(
                <ArchitectureGraph
                    jsonData={mockCalmData}
                    viewportKey={key}
                    defaultLayout={[{ id: 'node-1', position: { x: 5, y: 6 } }]}
                    layoutEpoch={0}
                />
            );
            const instanceBefore = screen.getByTestId('react-flow').getAttribute('data-instance');

            rerender(
                <ArchitectureGraph
                    jsonData={mockCalmData}
                    viewportKey={key}
                    defaultLayout={[{ id: 'node-1', position: { x: 333, y: 444 } }]}
                    layoutEpoch={1}
                />
            );
            await settle();

            expect(screen.getByTestId('react-flow').getAttribute('data-instance')).toBe(instanceBefore);
            expect(nodePosition('node-1')).toEqual({ x: 333, y: 444 });
        });

        it('reports applied positions upward via onPositionsChange', async () => {
            const onPositionsChange = vi.fn();
            await renderGraph(
                <ArchitectureGraph
                    jsonData={mockCalmData}
                    viewportKey={key}
                    defaultLayout={[{ id: 'node-1', position: { x: 5, y: 6 } }]}
                    onPositionsChange={onPositionsChange}
                />
            );

            expect(onPositionsChange).toHaveBeenCalled();
            const reported = onPositionsChange.mock.calls.at(-1)?.[0];
            expect(reported.find((p: { id: string }) => p.id === 'node-1')?.position).toEqual({ x: 5, y: 6 });
        });

        it('does not re-run the parse effect when onPositionsChange gets a new identity', async () => {
            // Held stable across rerenders — a fresh array literal per render would
            // itself be a real dependency change (defaultLayout) and confound the
            // thing under test.
            const stableDefaultLayout = [{ id: 'node-1', position: { x: 5, y: 6 } }];

            const firstCallback = vi.fn();
            const { rerender } = await renderGraph(
                <ArchitectureGraph
                    jsonData={mockCalmData}
                    viewportKey={key}
                    defaultLayout={stableDefaultLayout}
                    onPositionsChange={firstCallback}
                />
            );
            expect(firstCallback).toHaveBeenCalledTimes(1);

            // Same props except a brand-new function identity — as a naive inline
            // arrow at a call site would produce. The parse effect must not treat
            // this as a real dependency change: no second parse-and-apply, and no
            // call to the stale first callback.
            const secondCallback = vi.fn();
            rerender(
                <ArchitectureGraph
                    jsonData={mockCalmData}
                    viewportKey={key}
                    defaultLayout={stableDefaultLayout}
                    onPositionsChange={secondCallback}
                />
            );
            await settle();

            expect(firstCallback).toHaveBeenCalledTimes(1);
            expect(secondCallback).not.toHaveBeenCalled();

            // The next genuine re-apply (layoutEpoch bump) reports through the
            // *current* callback, proving the ref is kept up to date.
            rerender(
                <ArchitectureGraph
                    jsonData={mockCalmData}
                    viewportKey={key}
                    defaultLayout={stableDefaultLayout}
                    onPositionsChange={secondCallback}
                    layoutEpoch={1}
                />
            );
            await settle();
            expect(secondCallback).toHaveBeenCalledTimes(1);
            expect(firstCallback).toHaveBeenCalledTimes(1);
        });
    });
});
