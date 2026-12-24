import type { ComponentProps } from 'react';
import { createPortal } from 'react-dom';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FloatingEdge, ROUTED_LABEL_ZOOM } from './FloatingEdge.js';
import { withAllLabels } from './utils/diagramExport.js';
import { THEME } from './theme.js';
import { createPresentationModeStore } from '../../../theme/usePresentationMode.js';
import { createMemoryStorage } from '../../../test-support/memory-storage.js';
import { createDiagramTextScaleStore, DIAGRAM_TEXT_SCALE_KEY } from '../../../theme/useDiagramTextScale.js';
import { mockOffsetSize } from '../../../test-support/layout-mocks.js';
import { EvaluationOverlayProvider } from '../../../test-support/evaluation-overlay.js';
import { DecisionOverlayContext, type CalloutSize } from '../../context/DecisionOverlayContext.js';
import type { ElementEvaluation } from '../../contracts/contracts.js';
import { DecoratorOverlayContext } from '../../context/DecoratorOverlayContext.js';
import { fakeElement, fakeView } from '../../../test-support/fake-overlays.js';

const { bezier, smoothStep, straight, edgeParams, storeNodes, viewport, flow } = vi.hoisted(() => ({
    storeNodes: new Map<string, object>(),
    flow: document.createElement('div'),
    viewport: { zoom: 1 },
    bezier: vi.fn(() => ['M bezier', 11, 12]),
    smoothStep: vi.fn(() => ['M smoothstep', 21, 22]),
    straight: vi.fn(() => ['M straight', 31, 32]),
    edgeParams: vi.fn(),
}));

vi.mock('@xyflow/react', () => ({
    getBezierPath: bezier,
    getSmoothStepPath: smoothStep,
    getStraightPath: straight,
    // Like React Flow's, a portal out of the edge's SVG, so the label is HTML and has a layout size.
    EdgeLabelRenderer: ({ children }: { children: React.ReactNode }) =>
        createPortal(<div data-testid="label-renderer">{children}</div>, document.body),
    useStore: (selector: (store: { nodeLookup: Map<string, object>; transform: [number, number, number]; domNode: HTMLElement }) => unknown) =>
        selector({ nodeLookup: new Map([['a', { id: 'a' }], ['b', { id: 'b' }], ...storeNodes]), transform: [0, 0, viewport.zoom], domNode: flow }),
}));

vi.mock('./utils/floatingEdges.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./utils/floatingEdges.js')>()),
    getEdgeParams: edgeParams,
}));

vi.mock('./edge-components/index.js', () => ({
    EdgeBadge: () => <span data-testid="edge-badge" />,
    EdgeTooltip: () => <div data-testid="edge-tooltip" />,
    getBadgeStyle: () => ({ background: '', border: '', iconColor: '' }),
}));

// Floating positions differ from the native handle positions on purpose, so a test can tell
// which of the two an edge was routed from.
const FLOATING = { sx: 100, sy: 110, tx: 200, ty: 210, sourcePos: 'left', targetPos: 'right' };

type EdgeComponentProps = ComponentProps<typeof FloatingEdge>;

function edgeProps(overrides: Record<string, unknown> = {}): EdgeComponentProps {
    return {
        id: 'e1',
        source: 'a',
        target: 'b',
        sourceX: 1,
        sourceY: 2,
        targetX: 3,
        targetY: 4,
        sourcePosition: 'bottom',
        targetPosition: 'top',
        ...overrides,
    } as unknown as EdgeComponentProps;
}

function renderEdge(data?: Record<string, unknown>) {
    return render(
        <svg>
            <FloatingEdge {...edgeProps({ data })} />
        </svg>
    );
}

function evaluationFor(status: 'met' | 'not-met'): ElementEvaluation {
    return {
        status,
        latest: [{
            schema: 's', uniqueId: 'eval-1', type: 'control-evaluation', target: ['t'], appliesTo: ['rel-1'],
            data: { control: { 'unique-id': 'client-ledger-human-approval', 'requirement-url': 'https://example.org/r' }, status, 'evaluated-at': '2026-11-04T15:00:00Z' },
        }],
    };
}

function renderEdgeWithEvaluation(status: 'met' | 'not-met', style: Record<string, unknown>, extra: Record<string, unknown> = {}) {
    return render(
        <EvaluationOverlayProvider value={new Map([['rel-1', evaluationFor(status)]])}>
            <svg>
                <FloatingEdge {...edgeProps({ style, data: { 'unique-id': 'rel-1', description: 'writes' }, ...extra })} />
            </svg>
        </EvaluationOverlayProvider>
    );
}

describe('FloatingEdge', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        edgeParams.mockReturnValue(FLOATING);
    });

    describe('routing', () => {
        it('draws a bezier path by default', () => {
            const { container } = renderEdge({ description: 'd' });

            expect(bezier).toHaveBeenCalledOnce();
            expect(smoothStep).not.toHaveBeenCalled();
            expect(straight).not.toHaveBeenCalled();
            expect(container.querySelector('path')?.getAttribute('d')).toBe('M bezier');
        });

        it('draws a smoothstep path from the floating positions, not the node handles', () => {
            const { container } = renderEdge({ metadata: { routing: 'smoothstep' } });

            expect(smoothStep).toHaveBeenCalledWith(expect.objectContaining({
                sourceX: 100, sourceY: 110, sourcePosition: 'left',
                targetX: 200, targetY: 210, targetPosition: 'right',
            }));
            expect(bezier).not.toHaveBeenCalled();
            expect(container.querySelector('path')?.getAttribute('d')).toBe('M smoothstep');
        });

        it('reads the routing under _style', () => {
            renderEdge({ metadata: [{ owner: 'a', _style: { routing: 'smoothstep' } }] });

            expect(smoothStep).toHaveBeenCalledOnce();
        });

        it('draws a straight path from the floating positions, not the node handles', () => {
            const { container } = renderEdge({ metadata: { routing: 'straight' } });

            expect(straight).toHaveBeenCalledWith(expect.objectContaining({
                sourceX: 100, sourceY: 110, targetX: 200, targetY: 210,
            }));
            expect(bezier).not.toHaveBeenCalled();
            expect(container.querySelector('path')?.getAttribute('d')).toBe('M straight');
        });

        it('falls back to bezier for an unrecognised routing value', () => {
            renderEdge({ metadata: { routing: 'zigzag' } });

            expect(bezier).toHaveBeenCalledOnce();
        });

        it('draws nothing when a node is missing from the store', () => {
            const { container } = render(
                <svg>
                    <FloatingEdge {...edgeProps({ target: 'missing', data: {} })} />
                </svg>
            );

            expect(container.querySelector('path')).toBeNull();
        });
    });

    describe('label and badge', () => {
        it('shows the description as a text label without a badge', () => {
            renderEdge({ description: 'Calls the ledger' });

            expect(screen.getByText('Calls the ledger')).toBeInTheDocument();
            expect(screen.queryByTestId('edge-badge')).toBeNull();
        });

        it('styles the label from the theme tokens', () => {
            renderEdge({ description: 'Calls the ledger' });
            const label = screen.getByText('Calls the ledger');

            expect(label.style.background).toBe(THEME.colors.card);
            expect(label.style.border).toContain(THEME.colors.border);
            expect(label.style.color).toBe(THEME.colors.muted);
        });

        it('falls back to the protocol as the label', () => {
            renderEdge({ protocol: 'HTTPS' });

            expect(screen.getByText('HTTPS')).toBeInTheDocument();
        });

        it('shows a badge for AIGF metadata even with no label text', () => {
            renderEdge({ metadata: { aigf: { risks: ['prompt-injection'] } } });

            expect(screen.getByTestId('edge-badge')).toBeInTheDocument();
        });

        it('shows a badge for flow transitions even with no label text', () => {
            renderEdge({ flowTransitions: [{ sequenceNumber: 1 }] });

            expect(screen.getByTestId('edge-badge')).toBeInTheDocument();
        });

        it('renders no label area for an edge with nothing to show', () => {
            renderEdge({});

            expect(screen.queryByTestId('label-renderer')).toBeNull();
        });
    });

    describe('hover tooltip', () => {
        it('shows the tooltip while the pointer is over the label and hides it after', () => {
            renderEdge({ description: 'Calls the ledger' });
            const label = screen.getByText('Calls the ledger');

            fireEvent.mouseEnter(label.parentElement as HTMLElement);
            expect(screen.getByTestId('edge-tooltip')).toBeInTheDocument();

            fireEvent.mouseLeave(label.parentElement as HTMLElement);
            expect(screen.queryByTestId('edge-tooltip')).toBeNull();
        });
    });

    describe('control evaluations', () => {
        const STROKE = '#123456';
        // jsdom reads a stroke back in its normalised form, such as rgb(...), not as it was set.
        const css = (colour: string) => {
            const el = document.createElement('div');
            el.style.stroke = colour;
            return el.style.stroke;
        };

        it('draws a not-met relationship red, with a Not met label', () => {
            const { container } = renderEdgeWithEvaluation('not-met', { stroke: STROKE });
            const path = container.querySelector('path.react-flow__edge-path') as SVGPathElement;

            expect(path.style.stroke).toBe(css(THEME.colors.error));
            expect(screen.getByTestId('edge-overlay-badge').textContent).toContain('Not met');
        });

        it('leaves a met relationship as it was', () => {
            const { container } = renderEdgeWithEvaluation('met', { stroke: STROKE });
            const path = container.querySelector('path.react-flow__edge-path') as SVGPathElement;

            expect(path.style.stroke).toBe(css(STROKE));
            expect(screen.queryByTestId('edge-overlay-badge')).toBeNull();
        });

        it('labels a not-met relationship at 11px, with the glyph hidden from assistive technology', () => {
            renderEdgeWithEvaluation('not-met', { stroke: STROKE });
            const badge = screen.getByTestId('edge-overlay-badge');

            expect(badge.style.fontSize).toBe('11px');
            expect(badge.style.color).toBe(THEME.colors.errorText);
            expect(screen.getByText('✗').getAttribute('aria-hidden')).toBe('true');
        });

        it('points a not-met relationship\'s arrowheads at its own red marker', () => {
            const { container } = renderEdgeWithEvaluation('not-met', { stroke: STROKE }, { markerEnd: 'url(#default-end)', markerStart: 'url(#default-start)' });
            const path = container.querySelector('path.react-flow__edge-path') as SVGPathElement;
            const marker = container.querySelector('marker[id^="overlay-arrow-"]') as SVGMarkerElement;

            expect(marker).not.toBeNull();
            expect(marker.querySelector('polyline')?.style.fill).toBe(css(THEME.colors.error));
            expect(marker.querySelector('polyline')?.style.stroke).toBe(css(THEME.colors.error));
            expect(path.getAttribute('marker-end')).toBe(`url(#${marker.id})`);
            expect(path.getAttribute('marker-start')).toBe(`url(#${marker.id})`);
        });

        it('draws a selected relationship solid and twice as thick, with arrowheads of its own colour that keep their size', () => {
            const { container } = render(
                <svg>
                    <FloatingEdge {...edgeProps({ selected: true, style: { stroke: STROKE, strokeWidth: 2.5, strokeDasharray: '5,5' }, markerEnd: 'url(#default-end)' })} />
                </svg>
            );
            const path = container.querySelector('path.react-flow__edge-path') as SVGPathElement;
            const marker = container.querySelector('marker[id^="overlay-arrow-"]') as SVGMarkerElement;

            expect(path.style.strokeWidth).toBe('5');
            expect(path.style.strokeDasharray).toBe('none');
            expect(path.getAttribute('marker-end')).toBe(`url(#${marker.id})`);
            expect(marker.getAttribute('markerUnits')).toBe('userSpaceOnUse');
            expect(marker.querySelector('polyline')?.style.fill).toBe(css(STROKE));
        });

        it('gives each diagram on a page its own arrowheads, also for edges with the same id', () => {
            const { container } = render(
                <svg>
                    <FloatingEdge {...edgeProps({ selected: true, style: { stroke: '#ff0000' }, markerEnd: 'url(#default-end)' })} />
                    <FloatingEdge {...edgeProps({ selected: true, style: { stroke: '#00ff00' }, markerEnd: 'url(#default-end)' })} />
                </svg>
            );
            const [first, second] = Array.from(container.querySelectorAll('path.react-flow__edge-path'));
            const ids = Array.from(container.querySelectorAll('marker')).map((m) => m.id);

            expect(new Set(ids).size).toBe(2);
            expect(first.getAttribute('marker-end')).not.toBe(second.getAttribute('marker-end'));
        });

        it('keeps a met relationship\'s arrowheads, and adds no marker', () => {
            const { container } = renderEdgeWithEvaluation('met', { stroke: STROKE }, { markerEnd: 'url(#default-end)' });
            const path = container.querySelector('path.react-flow__edge-path') as SVGPathElement;

            expect(container.querySelector('marker')).toBeNull();
            expect(path.getAttribute('marker-end')).toBe('url(#default-end)');
            expect(path.hasAttribute('marker-start')).toBe(false);
        });

        it('adds no arrowhead to a not-met relationship drawn without one', () => {
            const { container } = renderEdgeWithEvaluation('not-met', { stroke: STROKE });
            const path = container.querySelector('path.react-flow__edge-path') as SVGPathElement;

            expect(path.hasAttribute('marker-end')).toBe(false);
            expect(path.hasAttribute('marker-start')).toBe(false);
        });

        it('gives a not-met relationship with only an end arrowhead no start arrowhead, as ReactFlow passes an unset start as url(\'#\')', () => {
            const { container } = render(
                <EvaluationOverlayProvider value={new Map([['rel-1', evaluationFor('not-met')]])}>
                    <svg>
                        <FloatingEdge {...edgeProps({
                            style: { stroke: STROKE },
                            markerEnd: "url('#default-end')",
                            markerStart: "url('#')",
                            data: { 'unique-id': 'rel-1', description: 'writes', flowActive: true },
                        })} />
                    </svg>
                </EvaluationOverlayProvider>
            );
            const paths = Array.from(container.querySelectorAll('path'));
            const redMarker = `url(#${container.querySelector('marker')!.id})`;

            expect(paths.length).toBe(2);
            expect(paths.some((p) => p.getAttribute('marker-end') === redMarker)).toBe(true);
            paths.forEach((p) => {
                expect(p.hasAttribute('marker-start')).toBe(false);
                const references = Array.from(p.attributes).filter((a) => a.value === redMarker).map((a) => a.name);
                expect(references.every((name) => name === 'marker-end')).toBe(true);
            });
        });
    });
});

describe('FloatingEdge in presentation mode', () => {
    beforeEach(() => {
        edgeParams.mockReturnValue(FLOATING);
        storeNodes.clear();
    });

    const renderEdge = (presenting: boolean) => {
        const store = createPresentationModeStore(createMemoryStorage());
        store.set(presenting);
        return render(
            <svg>
                <FloatingEdge {...edgeProps({ data: { 'unique-id': 'rel-1', description: 'writes' } })} presentationStore={store} />
            </svg>
        );
    };
    const labelBox = () => screen.getByText('writes').parentElement as HTMLElement;

    it('makes the label larger and stacks it under the badge', () => {
        renderEdge(true);
        expect(screen.getByText('writes').style.fontSize).toBe('16px');
        expect(labelBox().style.flexDirection).toBe('column');
    });

    it('enlarges a not-met badge', () => {
        const store = createPresentationModeStore(createMemoryStorage());
        store.set(true);
        render(
            <EvaluationOverlayProvider value={new Map([['rel-1', evaluationFor('not-met')]])}>
                <svg>
                    <FloatingEdge {...edgeProps({ data: { 'unique-id': 'rel-1', description: 'writes' } })} presentationStore={store} />
                </svg>
            </EvaluationOverlayProvider>
        );
        expect(screen.getByTestId('edge-overlay-badge').style.fontSize).toBe('18px');
    });

    it('moves the label above a node it would cover, only in presentation mode', () => {
        // The mocked bezier puts the label at (11, 12), inside this node.
        storeNodes.set('middle', { id: 'middle', type: 'custom', measured: { width: 50, height: 50 }, internals: { positionAbsolute: { x: 0, y: 4 } } });

        const { unmount } = renderEdge(false);
        expect(screen.getByText('writes').style.fontSize).toBe('10px');
        expect(labelBox().style.transform).toBe('translate(-50%, -50%) translate(11px, 12px)');
        unmount();

        renderEdge(true);
        expect(labelBox().style.transform).toBe('translate(-50%, -100%) translate(11px, -4px)');
    });
});

describe('FloatingEdge with the decision overlay', () => {
    beforeEach(() => {
        edgeParams.mockReturnValue(FLOATING);
        storeNodes.clear();
    });

    const notMetWithFinding = (): ElementEvaluation => ({
        status: 'not-met',
        latest: [{
            schema: 's', uniqueId: 'eval-1', type: 'control-evaluation', target: ['t'], appliesTo: ['rel-1'],
            data: {
                control: { 'unique-id': 'client-ledger-human-approval', 'requirement-url': 'https://example.org/r' },
                status: 'not-met',
                'evaluated-at': '2026-11-04T15:00:00Z',
                findings: [{ subject: 'rel-1', description: 'A human approved this change', cause: 'absent' }],
            },
        }],
    });

    function renderOverlay(showDecisions: boolean, evaluation: ElementEvaluation, presenting = false) {
        const store = createPresentationModeStore(createMemoryStorage());
        store.set(presenting);
        return render(
            <DecisionOverlayContext.Provider value={{ showDecisions, subjectLabels: new Map(), calloutSizes: new Map(), reportCalloutSize: () => {} }}>
                <EvaluationOverlayProvider value={new Map([['rel-1', evaluation]])}>
                    <svg>
                        <FloatingEdge {...edgeProps({ data: { 'unique-id': 'rel-1', description: 'writes' } })} presentationStore={store} />
                    </svg>
                </EvaluationOverlayProvider>
            </DecisionOverlayContext.Provider>
        );
    }

    it('says what a not-met relationship requires only while the overlay is on', () => {
        const { unmount } = renderOverlay(false, notMetWithFinding());
        expect(screen.queryByTestId('edge-decision-finding')).toBeNull();
        unmount();
        renderOverlay(true, notMetWithFinding());
        expect(screen.getByTestId('edge-decision-finding').textContent).toBe('Requires: A human approved this change');
    });

    it('adds nothing to a met relationship', () => {
        renderOverlay(true, evaluationFor('met'));
        expect(screen.queryByTestId('edge-decision-finding')).toBeNull();
    });

    it('enlarges the finding in presentation mode', () => {
        renderOverlay(true, notMetWithFinding(), true);
        expect(screen.getByTestId('edge-decision-finding').style.fontSize).toBe('16px');
    });
});

describe('FloatingEdge clearing the decision callouts', () => {
    // The mocked bezier puts the label's centre at (11, 12). At 40 by 20 it spans y 2 to 22, so the callout below
    // this node, from y 0, covers its top.
    const blocked = { id: 'blocked', type: 'custom', measured: { width: 50, height: 30 }, internals: { positionAbsolute: { x: 0, y: -30 } } };
    const callout = (height = 20): Map<string, CalloutSize> => new Map([['blocked', { width: 100, height }]]);

    beforeEach(() => {
        edgeParams.mockReturnValue(FLOATING);
        storeNodes.clear();
        storeNodes.set('blocked', blocked);
        mockOffsetSize(40, 20);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    function edge({ presenting = true, showDecisions = true, calloutSizes = callout() } = {}) {
        const store = createPresentationModeStore(createMemoryStorage());
        store.set(presenting);
        return (
            <DecisionOverlayContext.Provider value={{ showDecisions, subjectLabels: new Map(), calloutSizes, reportCalloutSize: () => {} }}>
                <svg>
                    <FloatingEdge {...edgeProps({ data: { 'unique-id': 'rel-1', description: 'writes' } })} presentationStore={store} />
                </svg>
            </DecisionOverlayContext.Provider>
        );
    }
    const labelBox = () => screen.getByText('writes').parentElement as HTMLElement;

    it('moves the label down to 8px below a callout it would cover', () => {
        render(edge());
        expect(labelBox().style.transform).toBe('translate(-50%, -50%) translate(11px, 38px)');
    });

    it('leaves a label that covers no callout where it is', () => {
        storeNodes.set('blocked', { ...blocked, internals: { positionAbsolute: { x: 200, y: -30 } } });
        render(edge());
        expect(labelBox().style.transform).toBe('translate(-50%, -50%) translate(11px, 12px)');
    });

    it('moves the label only in presentation mode, with the overlay on', () => {
        const { unmount } = render(edge({ presenting: false }));
        expect(labelBox().style.transform).toBe('translate(-50%, -50%) translate(11px, 12px)');
        unmount();
        render(edge({ showDecisions: false }));
        expect(labelBox().style.transform).toBe('translate(-50%, -50%) translate(11px, 12px)');
    });

    it('moves the label again when a callout appears or grows, with no node change', () => {
        const { rerender } = render(edge({ calloutSizes: new Map() }));
        expect(labelBox().style.transform).toBe('translate(-50%, -50%) translate(11px, 12px)');
        rerender(edge());
        expect(labelBox().style.transform).toBe('translate(-50%, -50%) translate(11px, 38px)');
        rerender(edge({ calloutSizes: callout(40) }));
        expect(labelBox().style.transform).toBe('translate(-50%, -50%) translate(11px, 58px)');
    });

    it('does not move a label lifted above a node it would cover, though a callout hangs into the gap above it', () => {
        // The lifted label spans y -24 to -4, and the callout below this node spans y -30 to -5.
        storeNodes.set('blocked', { ...blocked, internals: { positionAbsolute: { x: 0, y: -60 } } });
        storeNodes.set('middle', { id: 'middle', type: 'custom', measured: { width: 50, height: 50 }, internals: { positionAbsolute: { x: 0, y: 4 } } });
        render(edge({ calloutSizes: callout(25) }));
        expect(labelBox().style.transform).toBe('translate(-50%, -100%) translate(11px, -4px)');
    });
});

describe('FloatingEdge with extension overlays', () => {
    beforeEach(() => {
        edgeParams.mockReturnValue(FLOATING);
    });

    it('draws one badge for each extension when two extensions use the same view id', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        const overlays = ['ext-a', 'ext-b'].map((extension) => ({
            view: fakeView(extension, 'risk'),
            elements: new Map([['rel-1', fakeElement('error')]]),
        }));
        render(
            <DecoratorOverlayContext.Provider value={{ overlays, hiddenViews: new Set(), toggleView: vi.fn() }}>
                <svg>
                    <FloatingEdge {...edgeProps({ data: { 'unique-id': 'rel-1', description: 'writes' } })} />
                </svg>
            </DecoratorOverlayContext.Provider>
        );
        expect(screen.getAllByTestId('edge-overlay-badge')).toHaveLength(2);
        expect(error.mock.calls.flat().join(' ')).not.toMatch(/same key/);
        error.mockRestore();
    });

    it('flags a merged edge when any of its relationships needs attention, not only the first', () => {
        const overlays = [{ view: fakeView('ext-a', 'risk'), elements: new Map([['rel-1', fakeElement('ok')], ['rel-2', fakeElement('error')]]) }];
        render(
            <DecoratorOverlayContext.Provider value={{ overlays, hiddenViews: new Set(), toggleView: vi.fn() }}>
                <svg>
                    <FloatingEdge {...edgeProps({ data: { 'unique-id': 'rel-1', description: '2 relationships', relationshipIds: ['rel-1', 'rel-2'] } })} />
                </svg>
            </DecoratorOverlayContext.Provider>
        );
        expect(screen.getAllByTestId('edge-overlay-badge')).toHaveLength(1);
    });

    it('hides only the extension whose view key the legend turned off', () => {
        const overlays = ['ext-a', 'ext-b'].map((extension) => ({
            view: fakeView(extension, 'risk'),
            elements: new Map([['rel-1', fakeElement('error')]]),
        }));
        render(
            <DecoratorOverlayContext.Provider value={{ overlays, hiddenViews: new Set(['ext-a/risk']), toggleView: vi.fn() }}>
                <svg>
                    <FloatingEdge {...edgeProps({ data: { 'unique-id': 'rel-1', description: 'writes' } })} />
                </svg>
            </DecoratorOverlayContext.Provider>
        );
        expect(screen.getAllByTestId('edge-overlay-badge')).toHaveLength(1);
    });
});

describe('FloatingEdge diagram text size', () => {
    it('scales the label', () => {
        const storage = createMemoryStorage();
        storage.setItem(DIAGRAM_TEXT_SCALE_KEY, '1.5');
        render(
            <svg>
                <FloatingEdge
                    {...edgeProps({ data: { 'unique-id': 'rel-1', description: 'writes' } })}
                    presentationStore={createPresentationModeStore(createMemoryStorage())}
                    textScaleStore={createDiagramTextScaleStore(storage)}
                />
            </svg>
        );
        expect(screen.getByText('writes').style.fontSize).toBe('15px');
        expect(screen.getByText('writes').style.maxWidth).toBe('240px');
    });

    it('scales the extension overlay badges', () => {
        edgeParams.mockReturnValue(FLOATING);
        const storage = createMemoryStorage();
        storage.setItem(DIAGRAM_TEXT_SCALE_KEY, '2');
        const overlays = [{ view: fakeView('ext-a', 'risk'), elements: new Map([['rel-1', fakeElement('error')]]) }];
        render(
            <DecoratorOverlayContext.Provider value={{ overlays, hiddenViews: new Set(), toggleView: vi.fn() }}>
                <svg>
                    <FloatingEdge
                        {...edgeProps({ data: { 'unique-id': 'rel-1', description: 'writes' } })}
                        presentationStore={createPresentationModeStore(createMemoryStorage())}
                        textScaleStore={createDiagramTextScaleStore(storage)}
                    />
                </svg>
            </DecoratorOverlayContext.Provider>
        );
        expect(screen.getByTestId('edge-overlay-badge').style.fontSize).toBe('22px');
    });
});

describe('FloatingEdge with a route from the automatic layout', () => {
    const route = {
        points: [{ x: 110, y: 61 }, { x: 110, y: 130 }, { x: 310, y: 130 }, { x: 310, y: 200 }],
        source: { x: 0, y: 0, width: 220, height: 61 },
        target: { x: 200, y: 200, width: 220, height: 61 },
    };
    const place = (id: string, x: number, y: number, height = 61) =>
        storeNodes.set(id, { id, measured: { width: 220, height }, internals: { positionAbsolute: { x, y } } });
    const pathOf = (container: HTMLElement) => container.querySelector('path.react-flow__edge-path')!.getAttribute('d');

    beforeEach(() => {
        storeNodes.clear();
        viewport.zoom = 1;
        bezier.mockClear();
        edgeParams.mockReturnValue(FLOATING);
    });

    afterEach(() => {
        storeNodes.clear();
        viewport.zoom = 1;
    });

    it('draws the route, with rounded corners, while its ends stay where the layout put them', () => {
        place('a', 0, 0);
        place('b', 200, 200);
        const { container } = renderEdge({ route });
        expect(pathOf(container)).toBe('M 110,61 L 110,122 Q 110,130 118,130 L 302,130 Q 310,130 310,138 L 310,200');
        expect(bezier).not.toHaveBeenCalled();
    });

    it('moves the route with its ends when they move together, as in a dragged container', () => {
        place('a', 50, 10);
        place('b', 250, 210);
        const { container } = renderEdge({ route });
        expect(pathOf(container)).toMatch(/^M 160,71 .* L 360,210$/);
    });

    it('starts the route on the measured border of a card that is taller than the layout expected', () => {
        place('a', 0, 0, 82);
        place('b', 200, 200);
        const { container } = renderEdge({ route });
        expect(pathOf(container)).toMatch(/^M 110,82 /);
    });

    it('goes back to a floating curve when a route leaves the side of a card drawn shorter than its box', () => {
        // The route leaves the right side of a 100 px box at y=80, below a card drawn 61 px tall.
        const sideRoute = {
            points: [{ x: 220, y: 80 }, { x: 300, y: 80 }, { x: 300, y: 200 }],
            source: { x: 0, y: 0, width: 220, height: 100 },
            target: { x: 200, y: 200, width: 220, height: 61 },
        };
        place('a', 0, 0, 61);
        place('b', 200, 200);
        const { container, unmount } = renderEdge({ route: sideRoute });
        expect(pathOf(container)).toBe('M bezier');
        unmount();

        storeNodes.clear();
        place('a', 0, 0, 100);
        place('b', 200, 200);
        expect(pathOf(renderEdge({ route: sideRoute }).container)).toMatch(/^M 220,80 /);
    });

    it('goes back to a floating curve when one end moves on its own', () => {
        place('a', 0, 0);
        place('b', 230, 200);
        const { container } = renderEdge({ route });
        expect(pathOf(container)).toBe('M bezier');
    });

    it('shows its label only from the label zoom, or on hover', () => {
        place('a', 0, 0);
        place('b', 200, 200);
        viewport.zoom = ROUTED_LABEL_ZOOM - 0.1;
        const { container, unmount } = renderEdge({ route, description: 'writes' });
        expect(screen.queryByText('writes')).toBeNull();
        fireEvent.mouseEnter(container.querySelector('path.react-flow__edge-interaction')!);
        expect(screen.getByText('writes')).toBeTruthy();
        unmount();

        viewport.zoom = ROUTED_LABEL_ZOOM;
        renderEdge({ route, description: 'writes' });
        expect(screen.getByText('writes')).toBeTruthy();
    });

    it('shows its label while its diagram is exported, and not while another diagram is', async () => {
        place('a', 0, 0);
        place('b', 200, 200);
        viewport.zoom = ROUTED_LABEL_ZOOM - 0.1;
        renderEdge({ route, description: 'writes' });
        let shown: boolean | undefined;
        await act(() => withAllLabels(document.createElement('div'), async () => {
            shown = screen.queryByText('writes') !== null;
        }));
        expect(shown).toBe(false);
        await act(() => withAllLabels(flow, async () => {
            shown = screen.queryByText('writes') !== null;
        }));
        expect(shown).toBe(true);
        expect(screen.queryByText('writes')).toBeNull();
    });

    it('keeps the space of a hidden label beside a decorator badge, so the badge does not move when the label shows', () => {
        place('a', 0, 0);
        place('b', 200, 200);
        viewport.zoom = ROUTED_LABEL_ZOOM - 0.1;
        const overlays = [{ view: fakeView('ext-a', 'risk'), elements: new Map([['rel-1', fakeElement('error')]]) }];
        render(
            <DecoratorOverlayContext.Provider value={{ overlays, hiddenViews: new Set(), toggleView: vi.fn() }}>
                <svg>
                    <FloatingEdge {...edgeProps({ data: { 'unique-id': 'rel-1', description: 'writes', route } })} />
                </svg>
            </DecoratorOverlayContext.Provider>
        );
        const label = screen.getByTestId('edge-label');
        expect(label).toHaveTextContent('writes');
        expect(label.style.visibility).toBe('hidden');

        fireEvent.mouseEnter(screen.getByTestId('edge-overlay-badge').parentElement!);
        expect(screen.getByTestId('edge-label')).toBe(label);
        expect(label.style.visibility).toBe('');
    });

    it('ends the hover at a pointer move outside the label, also when React sends it no mouseleave', () => {
        renderEdge({ 'unique-id': 'rel-1', description: 'writes' });
        const box = screen.getByText('writes').parentElement!;
        fireEvent.mouseEnter(box);
        fireEvent.pointerOver(screen.getByText('writes'));
        expect(screen.getByTestId('edge-tooltip')).toBeInTheDocument();

        // For example, badge details that closed under the pointer: a portal, which React counts as inside the label.
        fireEvent.pointerOver(document.body);
        expect(screen.queryByTestId('edge-tooltip')).toBeNull();
    });

    it('always shows the label of an edge with no route', () => {
        viewport.zoom = 0.5;
        renderEdge({ description: 'writes' });
        expect(screen.getByText('writes')).toBeTruthy();
    });
});
