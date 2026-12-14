import { useCallback, useEffect, useRef } from 'react';
import {
    ReactFlow,
    Background,
    Controls,
    MiniMap,
    ReactFlowProvider,
    useNodesState,
    useEdgesState,
    useReactFlow,
    useNodesInitialized,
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
import { withCompareLayout } from './utils/compareLayout.js';

const edgeTypes = { custom: FloatingEdge };
// `decisionGroup` is only emitted for patterns; registering it unconditionally is
// harmless for architectures (their parser never produces decision-group nodes).
const nodeTypes = { custom: CustomNode, group: SystemGroupNode, decisionGroup: DecisionGroupNode };

function DiffGraphInner({ source, sourceType, diffResult, isFirst, layout }: DiffGraphProps) {
    const [nodes, setNodes, onNodesChange] = useNodesState([]);
    const [edges, setEdges, onEdgesChange] = useEdgesState([]);
    const { fitView, fitBounds } = useReactFlow();
    const nodesInitialized = useNodesInitialized();
    const isMobile = useIsMobile();
    const containerRef = useRef<HTMLDivElement>(null);
    const fitFrameRef = useRef<number>();

    // Fit on the next animation frame so ReactFlow has picked up the container's
    // final dimensions first — the compare panels reach their final (narrower) width
    // after the diagram first renders, and a synchronous fitView uses the stale size.
    // The frame is tracked so it can be cancelled if the graph unmounts first.
    const scheduleFit = useCallback(() => {
        if (fitFrameRef.current !== undefined) cancelAnimationFrame(fitFrameRef.current);
        // With a shared layout, both panes fit the same box, so a node in both versions shows in the same place.
        fitFrameRef.current = requestAnimationFrame(() => (layout ? fitBounds(layout.bounds, { padding: 0.2 }) : fitView({ padding: 0.2 })));
    }, [fitView, fitBounds, layout]);

    useEffect(() => () => {
        if (fitFrameRef.current !== undefined) cancelAnimationFrame(fitFrameRef.current);
    }, []);

    useEffect(() => {
        const parsed = sourceType === 'Patterns'
            ? parsePatternDataWithDiff(source as Record<string, unknown>, diffResult, isFirst)
            : parseCALMDataWithDiff(source as CalmArchitectureSchema, diffResult, isFirst);
        const { nodes: parsedNodes, edges: parsedEdges } = layout ? withCompareLayout(parsed, layout) : parsed;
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
            fitViewOptions={{ padding: 0.2 }}
            minZoom={0.1}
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
                >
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
