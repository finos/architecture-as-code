import { useCallback, useEffect, useRef, useState } from 'react';
import {
    ReactFlow,
    Background,
    Controls,
    ControlButton,
    MiniMap,
    ReactFlowProvider,
    useNodesState,
    useEdgesState,
    useReactFlow,
    useNodesInitialized,
    useStoreApi,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { CalmArchitectureSchema } from '@finos/calm-models/types';
import { FloatingEdge } from '../../visualizer/components/reactflow/FloatingEdge.js';
import { CustomNode } from '../../visualizer/components/reactflow/CustomNode.js';
import { SystemGroupNode } from '../../visualizer/components/reactflow/SystemGroupNode.js';
import { DecisionGroupNode } from '../../visualizer/components/reactflow/DecisionGroupNode.js';
import { THEME } from '../../visualizer/components/reactflow/theme.js';
import { MotionToggleButton } from '../../visualizer/components/reactflow/MotionToggleButton.js';
import { parseCALMDataWithDiff } from './utils/diffTransformer.js';
import { parsePatternDataWithDiff } from './utils/patternDiffTransformer.js';
import { useIsMobile } from '../../hooks/useMediaQuery.js';
import type { DiffGraphProps } from '../model/diff-ui-types.js';
import { withPaneLayout } from './utils/compareLayout.js';

const edgeTypes = { custom: FloatingEdge };
// `decisionGroup` is only emitted for patterns; registering it unconditionally is
// harmless for architectures (their parser never produces decision-group nodes).
const nodeTypes = { custom: CustomNode, group: SystemGroupNode, decisionGroup: DecisionGroupNode };
const MIN_ZOOM = 0.1;
const FIT_PADDING = 0.2;

function DiffGraphInner({ source, sourceType, diffResult, isFirst, layout }: DiffGraphProps) {
    const [nodes, setNodes, onNodesChange] = useNodesState([]);
    const [edges, setEdges, onEdgesChange] = useEdgesState([]);
    const { fitView, fitBounds } = useReactFlow();
    const nodesInitialized = useNodesInitialized();
    const store = useStoreApi();
    const isMobile = useIsMobile();
    const containerRef = useRef<HTMLDivElement>(null);
    const fitFrameRef = useRef<number>();
    const [minZoom, setMinZoom] = useState(MIN_ZOOM);

    // With a shared layout, both panes fit the same box, so a node in both versions shows in the same place. The zoom
    // floor follows that box and the pane size, as in ArchitectureGraph, so that a small version beside a large one is
    // never drawn below the floor and off the pane.
    const fitShared = useCallback(() => {
        if (!layout) return;
        const pane = containerRef.current;
        const { width, height } = layout.bounds;
        const floor = pane?.clientWidth && pane.clientHeight && width && height
            ? Math.min(MIN_ZOOM, Math.min(pane.clientWidth / width, pane.clientHeight / height) / 2)
            : MIN_ZOOM;
        store.getState().setMinZoom(floor);
        setMinZoom(floor);
        void fitBounds(layout.bounds, { padding: FIT_PADDING });
    }, [layout, fitBounds, store]);

    // Fit on the next animation frame so ReactFlow has picked up the container's
    // final dimensions first — the compare panels reach their final (narrower) width
    // after the diagram first renders, and a synchronous fitView uses the stale size.
    // The frame is tracked so it can be cancelled if the graph unmounts first.
    const scheduleFit = useCallback(() => {
        if (fitFrameRef.current !== undefined) cancelAnimationFrame(fitFrameRef.current);
        fitFrameRef.current = requestAnimationFrame(() => (layout ? fitShared() : fitView({ padding: FIT_PADDING })));
    }, [fitView, fitShared, layout]);

    useEffect(() => () => {
        if (fitFrameRef.current !== undefined) cancelAnimationFrame(fitFrameRef.current);
    }, []);

    useEffect(() => {
        const parsed = sourceType === 'Patterns'
            ? parsePatternDataWithDiff(source as Record<string, unknown>, diffResult, isFirst)
            : parseCALMDataWithDiff(source as CalmArchitectureSchema, diffResult, isFirst);
        const { nodes: parsedNodes, edges: parsedEdges } = layout ? withPaneLayout(parsed, layout) : parsed;
        setNodes(parsedNodes);
        setEdges(parsedEdges);
    }, [source, sourceType, diffResult, isFirst, layout, setNodes, setEdges]);

    useEffect(() => {
        if (nodesInitialized) {
            scheduleFit();
        }
    }, [nodesInitialized, scheduleFit]);

    // ReactFlow does not refit on container resize on its own; refit when the panel
    // settles to its final size.
    useEffect(() => {
        const el = containerRef.current;
        if (!el) return;
        const observer = new ResizeObserver(() => scheduleFit());
        observer.observe(el);
        return () => observer.disconnect();
    }, [scheduleFit]);

    return (
        <div ref={containerRef} style={{ height: '100%', width: '100%' }}>
        <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            fitView={!layout}
            fitViewOptions={{ padding: FIT_PADDING }}
            minZoom={layout ? minZoom : MIN_ZOOM}
            attributionPosition="bottom-left"
            style={{ background: THEME.colors.background }}
        >
            {/* Dot colour lives in index.css — see ArchitectureGraph. */}
            <Background gap={16} />
            {!isMobile && (
                <Controls
                    style={{
                        background: THEME.colors.card,
                        border: `1px solid ${THEME.colors.border}`,
                        borderRadius: '8px',
                    }}
                    // The built-in fit fits this version only, so with a shared layout the pane has its own.
                    showFitView={!layout}
                >
                    {layout && (
                        <ControlButton className="react-flow__controls-fitview" onClick={fitShared} title="Fit View" aria-label="Fit View">
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 30">
                                <path d="M3.692 4.63c0-.53.4-.938.939-.938h5.215V0H4.708C2.13 0 0 2.054 0 4.63v5.216h3.692V4.631zM27.354 0h-5.2v3.692h5.17c.53 0 .984.4.984.939v5.215H32V4.631A4.624 4.624 0 0027.354 0zm.954 24.83c0 .532-.4.94-.939.94h-5.215v3.768h5.215c2.577 0 4.631-2.13 4.631-4.707v-5.139h-3.692v5.139zm-23.677.94c-.531 0-.939-.4-.939-.94v-5.138H0v5.139c0 2.577 2.13 4.707 4.708 4.707h5.138V25.77H4.631z" />
                            </svg>
                        </ControlButton>
                    )}
                    <MotionToggleButton />
                </Controls>
            )}
            {!isMobile && (
                <MiniMap
                    className="calm-minimap-mask-base"
                    style={{
                        background: THEME.colors.backgroundSecondary,
                        border: `1px solid ${THEME.colors.border}`,
                    }}
                    nodeColor={THEME.colors.accent}
                />
            )}
        </ReactFlow>
        </div>
    );
}

export function DiffGraph(props: DiffGraphProps) {
    return (
        <ReactFlowProvider>
            <DiffGraphInner {...props} />
        </ReactFlowProvider>
    );
}
