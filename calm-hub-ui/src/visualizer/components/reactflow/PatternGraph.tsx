import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    ReactFlow,
    Node,
    Edge,
    Background,
    Controls,
    MiniMap,
    Panel,
    useNodesState,
    useEdgesState,
    type Viewport,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { MotionToggleButton } from './MotionToggleButton.js';
import { ExportButton } from './ExportButton.js';
import { TextSizeButtons } from './TextSizeButtons.js';
import { SnapToGridButton } from './SnapToGridButton.js';
import { DRAG_THRESHOLD, GRID_SIZE, useSnapToGrid, type SnapToGridStore } from '../../../theme/useSnapToGrid.js';
import { readViewportForKey, saveViewportForKey } from './utils/viewportStore.js';
import { FloatingEdge } from './FloatingEdge.js';
import { CustomNode } from './CustomNode.js';
import { SystemGroupNode } from './SystemGroupNode.js';
import { DecisionGroupNode } from './DecisionGroupNode.js';
import { SearchBar } from './SearchBar.js';
import { THEME } from './theme.js';
import { EmptyGraphState } from './EmptyGraphState.js';
import { PatternRulesState } from './PatternRulesState.js';
import { parsePatternData } from './utils/patternTransformer.js';
import { extractPatternRules, hasPatternRules } from './utils/patternRules.js';
import { getMatchingNodeIds, isEdgeVisible, getUniqueNodeTypes } from './utils/searchUtils.js';
import { useGraphInteractions } from './hooks/useGraphInteractions.js';
import { applyPositions, loadStoredNodePositions, toStoredPositions, type StoredNodePosition } from '../../services/node-position-service.js';
import { useIsMobile } from '../../../hooks/useMediaQuery.js';
import { useNodeSearch } from './node-search-context.js';
import { DecisionSelectorPanel } from './DecisionSelectorPanel.js';
import {
    extractDecisionPoints,
    DecisionSelections,
    isDecisionFilterActive,
    getVisibleNodeIds,
    getVisibleEdgeIds,
} from './utils/decisionUtils.js';

const edgeTypes = { custom: FloatingEdge };
const nodeTypes = {
    custom: CustomNode,
    group: SystemGroupNode,
    decisionGroup: DecisionGroupNode,
};
const GROUP_NODE_TYPES = ['group', 'decisionGroup'];

interface PatternGraphProps {
    patternData: Record<string, unknown>;
    onNodeClick?: (nodeData: Record<string, unknown>) => void;
    onEdgeClick?: (edgeData: Record<string, unknown>) => void;
    viewportKey?: string;
    /** Server-stored default layout for a pattern. undefined = loading, null = none stored. */
    defaultLayout?: StoredNodePosition[] | null;
    /** Bumped to force a clean re-apply of positions (used by "reset to default"). */
    layoutEpoch?: number;
    onPositionsChange?: (positions: StoredNodePosition[]) => void;
    /** Injected for tests; defaults to the app-wide store. */
    snapToGridStore?: SnapToGridStore;
}

export function PatternGraph({
    patternData,
    onNodeClick,
    onEdgeClick,
    viewportKey,
    defaultLayout,
    layoutEpoch,
    onPositionsChange,
    snapToGridStore,
}: PatternGraphProps) {
    const savedViewport = useMemo<Viewport | undefined>(
        () => (viewportKey ? readViewportForKey(viewportKey) : undefined),
        [viewportKey]
    );

    // See ArchitectureGraph: holds the latest onPositionsChange in a ref so the
    // parse effect below doesn't have to depend on the caller's function identity.
    const onPositionsChangeRef = useRef(onPositionsChange);
    useEffect(() => {
        onPositionsChangeRef.current = onPositionsChange;
    });
    const reportPositions = useCallback((positions: StoredNodePosition[]) => {
        onPositionsChangeRef.current?.(positions);
    }, []);

    const [nodes, setNodes, onNodesChangeBase] = useNodesState([]);
    const [edges, setEdges, onEdgesChange] = useEdgesState([]);
    const { searchTerm, setSearchTerm, typeFilter, setTypeFilter, availableNodeTypes, setAvailableNodeTypes, external: externalSearch } =
        useNodeSearch();
    const [decisionSelections, setDecisionSelections] = useState<DecisionSelections>(new Map());

    // Refs hold the structural node/edge data from parsing.
    // Filter effects read from these instead of reactive state to avoid
    // re-triggering when setNodes/setEdges update styles.
    const sourceNodesRef = useRef<Node[]>([]);
    const sourceEdgesRef = useRef<Edge[]>([]);

    const isMobile = useIsMobile();
    const { snapToGrid, toggleSnapToGrid } = useSnapToGrid(snapToGridStore);

    const {
        onNodesChange,
        handleNodeClick,
        handleEdgeClick,
        handleNodeMouseEnter,
        handleNodeMouseLeave,
    } = useGraphInteractions({
        nodes,
        setNodes,
        onNodesChangeBase,
        onNodeClick,
        onEdgeClick,
        groupNodeTypes: GROUP_NODE_TYPES,
        persistKey: viewportKey,
        onPositionsChange: reportPositions,
    });

    // Still fetching the server default for this diagram: hold off applying
    // positions rather than flashing the auto-layout and then jumping to the
    // restored one. See ArchitectureGraph's awaitingDefaultLayout for the
    // invariant this relies on: DiagramSection is the only caller that ever
    // sets `viewportKey` here, and it always does so via useDefaultLayout,
    // which settles `defaultLayout` away from `undefined` for every type it
    // supports — so this can't get stuck for a caller that forgot to pass one.
    const awaitingDefaultLayout = !!viewportKey && defaultLayout === undefined;

    // Parsed during render, not in the effect, so the empty and error states
    // below are decided on the first frame instead of after node state fills.
    const parsed = useMemo(() => parsePatternData(patternData), [patternData]);
    const rules = useMemo(() => extractPatternRules(patternData), [patternData]);
    const decisionPoints = useMemo(() => extractDecisionPoints(parsed.nodes), [parsed]);

    useEffect(() => {
        if (awaitingDefaultLayout) return;

        const { nodes: parsedNodes, edges: parsedEdges } = parsed;
        sourceNodesRef.current = parsedNodes;
        sourceEdgesRef.current = parsedEdges;
        // Precedence: a provided default layout (from document _layout or
        // server-saved) wins over stale localStorage scratch. Scratch only
        // applies when there is no default.
        const localPositions = viewportKey ? loadStoredNodePositions(viewportKey) : null;
        const effectivePositions = localPositions ?? defaultLayout ?? null;
        const positionedNodes = applyPositions(parsedNodes, effectivePositions);

        setNodes(positionedNodes);
        setEdges(parsedEdges);
        setAvailableNodeTypes(getUniqueNodeTypes(parsedNodes));
        reportPositions(toStoredPositions(positionedNodes));
    }, [
        parsed,
        setNodes,
        setEdges,
        setAvailableNodeTypes,
        viewportKey,
        defaultLayout,
        layoutEpoch,
        awaitingDefaultLayout,
        reportPositions,
    ]);

    // Search & filter
    const isSearchActive = searchTerm !== '' || typeFilter !== '';
    const isDecisionActive = isDecisionFilterActive(decisionSelections);

    useEffect(() => {
        if (!isSearchActive && !isDecisionActive) {
            setNodes((nds) => nds.map((n) => ({ ...n, style: { ...n.style, opacity: undefined } })));
            setEdges((eds) => eds.map((e) => ({ ...e, style: { ...e.style, opacity: undefined } })));
            return;
        }

        const srcNodes = sourceNodesRef.current;
        const srcEdges = sourceEdgesRef.current;

        const searchVisibleNodeIds = isSearchActive ? getMatchingNodeIds(srcNodes, searchTerm, typeFilter) : null;
        const decisionVisibleNodeIds = getVisibleNodeIds(srcNodes, decisionPoints, decisionSelections);

        // Intersect: a node is visible if it passes both filters (null = no constraint)
        const finalVisibleNodeIds = new Set<string>();
        for (const node of srcNodes) {
            const inSearch = searchVisibleNodeIds === null || searchVisibleNodeIds.has(node.id);
            const inDecision = decisionVisibleNodeIds === null || decisionVisibleNodeIds.has(node.id);
            if (inSearch && inDecision) {
                finalVisibleNodeIds.add(node.id);
            }
        }

        setNodes((nds) =>
            nds.map((n) => ({
                ...n,
                style: { ...n.style, opacity: finalVisibleNodeIds.has(n.id) ? 1 : 0.15 },
            }))
        );

        const decisionVisibleEdgeIds = isDecisionActive && decisionVisibleNodeIds
            ? getVisibleEdgeIds(srcEdges, decisionVisibleNodeIds, decisionPoints, decisionSelections)
            : null;

        setEdges((eds) =>
            eds.map((e) => {
                const searchVisible = searchVisibleNodeIds === null || isEdgeVisible(e, searchVisibleNodeIds);
                const decisionVisible = decisionVisibleEdgeIds === null || decisionVisibleEdgeIds.has(e.id);
                return {
                    ...e,
                    style: { ...e.style, opacity: searchVisible && decisionVisible ? 1 : 0.1 },
                };
            })
        );
    }, [searchTerm, typeFilter, isSearchActive, isDecisionActive, decisionSelections, decisionPoints, setNodes, setEdges]);

    const handleDecisionSelectionChange = useCallback(
        (groupId: string, selectedIndices: number[]) => {
            setDecisionSelections((prev) => {
                const next = new Map(prev);
                if (selectedIndices.length === 0) {
                    next.delete(groupId);
                } else {
                    next.set(groupId, selectedIndices);
                }
                return next;
            });
        },
        []
    );

    const handleDecisionReset = useCallback(() => {
        setDecisionSelections(new Map());
    }, []);

    if (parsed.failed) {
        return <EmptyGraphState message="This pattern could not be drawn. See the JSON view for its schema." />;
    }

    if (parsed.nodes.length === 0) {
        return hasPatternRules(rules) ? (
            <PatternRulesState rules={rules} />
        ) : (
            <EmptyGraphState message="This pattern defines no nodes or relationships to draw." />
        );
    }

    if (awaitingDefaultLayout) {
        return <EmptyGraphState message="Loading saved layout…" />;
    }

    return (
        <div style={{ height: '100%', width: '100%' }}>
            <ReactFlow
                key={viewportKey}
                nodes={nodes}
                edges={edges}
                nodeTypes={nodeTypes}
                edgeTypes={edgeTypes}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onNodeClick={handleNodeClick}
                onNodeMouseEnter={handleNodeMouseEnter}
                onNodeMouseLeave={handleNodeMouseLeave}
                onEdgeClick={handleEdgeClick}
                snapToGrid={snapToGrid}
                snapGrid={[GRID_SIZE, GRID_SIZE]}
                // A click that moves a pixel or two must not snap a node and save the move.
                nodeDragThreshold={DRAG_THRESHOLD}
                onMove={(_, viewport) => {
                    if (viewportKey) saveViewportForKey(viewportKey, viewport);
                }}
                fitView={!savedViewport}
                defaultViewport={savedViewport}
                fitViewOptions={{ padding: 0.2 }}
                attributionPosition="bottom-left"
                style={{ background: THEME.colors.background }}
            >
                {/* Dot colour lives in index.css — see ArchitectureGraph. */}
                <Background gap={GRID_SIZE} offset={0.5} />
                {!isMobile && (
                    <Controls
                        style={{
                            background: THEME.colors.card,
                            border: `1px solid ${THEME.colors.border}`,
                            borderRadius: '8px',
                        }}
                    >
                        <MotionToggleButton />
                        <TextSizeButtons />
                        <SnapToGridButton snapToGrid={snapToGrid} onToggle={toggleSnapToGrid} />
                        <ExportButton diagramKey={viewportKey} />
                    </Controls>
                )}
                {isMobile && (
                    // The same touch-sized controls as ArchitectureGraph on mobile.
                    <Controls className="calm-mobile-controls" position="bottom-right" showInteractive={false} fitViewOptions={{ padding: 0.2 }}>
                        <SnapToGridButton snapToGrid={snapToGrid} onToggle={toggleSnapToGrid} />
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
                <Panel position="top-left">
                    <DecisionSelectorPanel
                        decisionPoints={decisionPoints}
                        selections={decisionSelections}
                        onSelectionChange={handleDecisionSelectionChange}
                        onReset={handleDecisionReset}
                    />
                </Panel>
                {!externalSearch && (
                <Panel position="top-right">
                    <SearchBar
                        searchTerm={searchTerm}
                        onSearchChange={setSearchTerm}
                        typeFilter={typeFilter}
                        onTypeFilterChange={setTypeFilter}
                        nodeTypes={availableNodeTypes}
                    />
                </Panel>
                )}
            </ReactFlow>
        </div>
    );
}
