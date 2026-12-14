import { useCallback, useEffect, useRef } from 'react';
import { Node, Edge, NodeChange } from '@xyflow/react';
import { reflowContainersToFitChildren } from '../utils/layoutUtils.js';
import { saveStoredPositions, toStoredPositions, type StoredNodePosition } from '../../../services/node-position-service.js';
import { useDiagramTextScale } from '../../../../theme/useDiagramTextScale.js';
import { usePresentationMode } from '../../../../theme/usePresentationMode.js';

interface UseGraphInteractionsOptions {
    /** The graph's current nodes; the drag-end report fires on the commit that changes them. */
    nodes: Node[];
    setNodes: React.Dispatch<React.SetStateAction<Node[]>>;
    onNodesChangeBase: (changes: NodeChange[]) => void;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    onNodeClick?: (data: any) => void;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    onEdgeClick?: (data: any) => void;
    groupNodeTypes: string[];
    // Key (namespace/id) under which to persist the layout on drag-end; when
    // absent, layout changes are not persisted.
    persistKey?: string;
    /** Reports the post-reflow positions upward at drag-end (see ArchitectureGraph). */
    onPositionsChange?: (positions: StoredNodePosition[]) => void;
    /** Adds the positions of the nodes that are not drawn, such as those a fold hides, to the drawn ones. */
    withHidden?: (positions: StoredNodePosition[]) => StoredNodePosition[];
    /** Where the layout is persisted; defaults to `localStorage`. */
    storage?: Storage;
}

export function useGraphInteractions({
    nodes,
    setNodes,
    onNodesChangeBase,
    onNodeClick,
    onEdgeClick,
    groupNodeTypes,
    persistKey,
    onPositionsChange,
    withHidden,
    storage,
}: UseGraphInteractionsOptions) {
    // Positions computed at drag-end inside the setNodes updater, reported after
    // the render that applies them. Calling onPositionsChange from the updater
    // made DiagramSection set its own state while ArchitectureGraph was
    // rendering, which React reports as "Cannot update a component
    // (DiagramSection) while rendering a different component
    // (ArchitectureGraph)" (issue #3503).
    const pendingReport = useRef<StoredNodePosition[] | null>(null);

    // Cards size themselves to the viewer's text size and presentation mode, and the reflow fits containers to them.
    // Away from 100% text size, or in presentation mode, a drag drops the cards' width, height and measured sizes and
    // fits the containers to the standard node size again, so a saved layout does not carry the viewer's sizes. In
    // React Flow 12 the measured size lives on `node.measured`, and a spread that only clears width/height would leave
    // it in place. Positions do not depend on sizes, so they do not move. On screen the containers keep fitting the
    // cards until the layout loads again.
    const { scale } = useDiagramTextScale();
    const { presenting } = usePresentationMode();
    const keepSizes = scale === 1 && !presenting;

    // Only ever called from the effect below, never from the updater: React
    // reports "Cannot update a component while rendering a different component"
    // when a parent setState runs from inside one.
    const flushReport = useCallback(() => {
        const positions = pendingReport.current;
        if (!positions) return;
        pendingReport.current = null;
        onPositionsChange?.(positions);
    }, [onPositionsChange]);

    // The only report path. React runs the updater during the render — eagerly
    // only when its queue is empty, which it never is here because
    // onNodesChangeBase queued a change on the same state first — so the report
    // lands here, after the commit that applied the reflowed nodes, and never
    // while a component renders. Keying the effect to `nodes` keeps it off
    // renders that cannot produce a report.
    useEffect(() => {
        flushReport();
    }, [nodes, flushReport]);

    const isGroupType = useCallback(
        (type: string | undefined) => type != null && groupNodeTypes.includes(type),
        [groupNodeTypes]
    );

    const nodesRef = useRef(nodes);
    useEffect(() => {
        nodesRef.current = nodes;
    }, [nodes]);

    const onNodesChange = useCallback(
        (incoming: NodeChange[]) => {
            // At drag-end React Flow repeats the last position of the drag, relative to the parent as it was before
            // the reflow of that frame moved it, so the node would jump. The node already stands at its last position.
            const changes = incoming.map((change) => {
                if (change.type !== 'position' || change.dragging !== false || !change.position) return change;
                if (!nodesRef.current.find((node) => node.id === change.id)?.dragging) return change;
                return { ...change, position: undefined };
            });
            onNodesChangeBase(changes);

            // Reflow on every position change (during the drag, not just at the
            // end) so containers resize live to keep their children enclosed on
            // all sides. ReactFlow recomputes the dragged node's parent-relative
            // position each frame, so shifting a container's origin mid-drag
            // stays consistent with the pointer.
            const hasPositionChanges = changes.some((change) => change.type === 'position');
            // A drag has finished when ReactFlow reports a position change with
            // dragging explicitly false — the moment to persist the new layout.
            const dragEnded = changes.some(
                (change) => change.type === 'position' && change.dragging === false
            );

            if (hasPositionChanges) {
                setNodes((currentNodes) => {
                    const reflowed = reflowContainersToFitChildren(currentNodes);
                    const toKeep = keepSizes
                        ? reflowed
                        : reflowContainersToFitChildren(
                              reflowed.map((node) => (node.type === 'custom' ? { ...node, width: undefined, height: undefined, measured: undefined } : node))
                          );
                    // Persist the post-reflow positions and container sizes so a
                    // restore needs no further reflow. Writing in the updater reads the
                    // latest state; the write is idempotent so StrictMode's
                    // double-invoke is harmless.
                    const positions = dragEnded ? (withHidden?.(toStoredPositions(toKeep)) ?? toStoredPositions(toKeep)) : undefined;
                    if (positions && persistKey) saveStoredPositions(persistKey, positions, storage);
                    // Report at drag-end only (not every position change during
                    // the drag) so "Save as default layout" always reflects the
                    // latest settled arrangement without re-rendering on every
                    // frame. The call itself happens in the effect above, after
                    // this updater has finished.
                    if (positions) pendingReport.current = positions;
                    return reflowed;
                });
            }
        },
        [onNodesChangeBase, setNodes, persistKey, keepSizes, withHidden, storage]
    );

    const handleNodeClick = useCallback(
        (_event: React.MouseEvent, node: Node) => {
            if (onNodeClick) {
                onNodeClick(node.data);
            }
        },
        [onNodeClick]
    );

    const handleEdgeClick = useCallback(
        (_event: React.MouseEvent, edge: Edge) => {
            if (onEdgeClick) {
                // The route is drawing state, not part of the relationship.
                const relationship = { ...edge.data };
                delete relationship.route;
                // A merged edge of a folded container shows its first relationship, with its own description.
                if (relationship.relationshipIds) {
                    delete relationship.relationshipIds;
                    delete relationship.description;
                    if (relationship.ownDescription !== undefined) relationship.description = relationship.ownDescription;
                }
                delete relationship.ownDescription;
                onEdgeClick(relationship);
            }
        },
        [onEdgeClick]
    );

    const handleNodeMouseEnter = useCallback(
        (_event: React.MouseEvent, node: Node) => {
            setNodes((nds) =>
                nds.map((n) => {
                    const zIndex = n.id === node.id && !isGroupType(n.type) ? 1000
                        : isGroupType(n.type) ? -1
                        : 1;
                    // Return the untouched node as-is: ReactFlow's memoised
                    // NodeWrapper compares `style` by reference, so a fresh
                    // object here re-renders every node on each hover.
                    if (n.style?.zIndex === zIndex) return n;
                    return { ...n, style: { ...n.style, zIndex } };
                })
            );
        },
        [setNodes, isGroupType]
    );

    const handleNodeMouseLeave = useCallback(() => {
        setNodes((nds) =>
            nds.map((n) => {
                const zIndex = isGroupType(n.type) ? -1 : 1;
                if (n.style?.zIndex === zIndex) return n;
                return { ...n, style: { ...n.style, zIndex } };
            })
        );
    }, [setNodes, isGroupType]);

    return {
        onNodesChange,
        handleNodeClick,
        handleEdgeClick,
        handleNodeMouseEnter,
        handleNodeMouseLeave,
    };
}
