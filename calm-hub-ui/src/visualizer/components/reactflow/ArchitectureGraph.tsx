import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
    ReactFlow,
    Node,
    type Edge,
    type EdgeChange,
    type NodeChange,
    Background,
    Controls,
    ControlButton,
    MiniMap,
    Panel,
    useNodesState,
    useEdgesState,
    getViewportForBounds,
    getNodesBounds,
    type FitViewOptions,
    type ReactFlowInstance,
    type Viewport,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Gavel, Map as MapIcon, Presentation as PresentationIcon } from 'lucide-react';
import { MotionToggleButton } from './MotionToggleButton.js';
import { TextSizeButtons } from './TextSizeButtons.js';
import { SnapToGridButton } from './SnapToGridButton.js';
import { readViewportForKey, saveViewportForKey } from './utils/viewportStore.js';
import { FloatingEdge } from './FloatingEdge.js';
import { CustomNode } from './CustomNode.js';
import { SystemGroupNode } from './SystemGroupNode.js';
import { SearchBar } from './SearchBar.js';
import { presentParam, usePresentationMode } from '../../../theme/usePresentationMode.js';
import { DecisionOverlayContext, useCalloutSizes, type CalloutSize } from '../../context/DecisionOverlayContext.js';
import { subjectLabelsFor } from './utils/decisionSummary.js';
import { diagramBounds } from './utils/diagramExport.js';
import { ExportButton } from './ExportButton.js';
import { THEME } from './theme.js';
import { colors } from '../../../theme/colors.js';
import { EmptyGraphState } from './EmptyGraphState.js';
import { OverlayLegend } from './overlay/OverlayLegend.js';
import { useDecoratorOverlays } from '../../context/DecoratorOverlayContext.js';
import { parseCALMData } from './utils/calmTransformer.js';
import { getNodeHeight, getNodeWidth } from './utils/layoutUtils.js';
import { useElkLayout, withGeometry } from './hooks/useElkLayout.js';
import { defaultFolded, FOLD_MS, foldFrame, foldGraph, makeRoom, onDrawn, shownAs } from './utils/fold.js';
import { GROUP_LABEL_HEIGHT, keepRoutes } from './utils/reroute.js';
import { useEdgeRerouting } from './hooks/useEdgeRerouting.js';
import { useDiagramTextScale } from '../../../theme/useDiagramTextScale.js';
import { getMatchingNodeIds, isEdgeVisible, isNodeMatch, getUniqueNodeTypes } from './utils/searchUtils.js';
import { useGraphInteractions } from './hooks/useGraphInteractions.js';
import { applyPositions, loadFolds, loadStoredNodePositions, saveFolds, saveStoredPositions, toStoredPositions, type StoredNodePosition } from '../../services/node-position-service.js';
import { useIsMobile } from '../../../hooks/useMediaQuery.js';
import { useMotion } from '../../../theme/useMotion.js';
import { DRAG_THRESHOLD, GRID_SIZE, useSnapToGrid } from '../../../theme/useSnapToGrid.js';
import { useNodeSearch } from './node-search-context.js';
import type { ArchitectureGraphProps } from '../../contracts/contracts.js';

const edgeTypes = { custom: FloatingEdge };
const nodeTypes = { custom: CustomNode, group: SystemGroupNode };
const GROUP_NODE_TYPES = ['group'];

/**
 * fitView floors the zoom so a dense graph doesn't shrink nodes below the point
 * where their labels are legible (redesign problem #6); the user can still pinch
 * out past this via the pane-level minZoom. maxZoom caps fit-to-view so a sparse
 * graph doesn't render its few nodes oversized. padding leaves breathing room.
 * A dense graph can therefore load with some nodes off-screen; the default-on
 * minimap is the off-screen cue (pan/pinch reveal the rest), so keep it default
 * visible — a future change that hides it by default would silently regress #6.
 */
const FIT_VIEW_OPTIONS = { padding: 0.2, minZoom: 0.6, maxZoom: 1.2 } as const;

/**
 * Contain-first fit: the whole graph must fit the pane. It sets no floor, so a fit
 * goes down to the pane-level minZoom, 0.1 or lower, far below the desktop 0.6. The desktop value is a
 * legibility guard for a pane that owns the full window.
 *
 * Used on mobile, where the seeded TraderX architecture fits 390px only at about
 * 0.16, and by `fitToPane`, where sibling UI narrows the pane. At 0.6 the graph
 * cannot shrink more and overflows to the left and right. Tighter padding gives
 * back width. maxZoom matches desktop, so a sparse graph is not enlarged.
 */
const CONTAIN_FIT_VIEW_OPTIONS = { padding: 0.1, maxZoom: FIT_VIEW_OPTIONS.maxZoom } as const;

const NO_CALLOUTS: ReadonlyMap<string, CalloutSize> = new Map();

/** Whether a move landed on a fit's viewport: within half a pixel, as the pane's size is measured in whole pixels. */
const sameViewport = (a: Viewport, b: Viewport) =>
    Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.zoom - b.zoom) < 0.001;

/**
 * Above this many edges, the diagram starts with its edge animation paused. A GPU draws 387 animated edges at
 * 60 fps but 484 at 30 fps, and software raster, as on a remote desktop, slows from about 80 (#3953).
 */
const ANIMATED_EDGE_LIMIT = 200;

/**
 * The pane's zoom range, which also bounds a fit that sets no range of its own. A large layout fits the pane only
 * below MIN_ZOOM, so the floor drops to half that fit (#3953).
 */
const MIN_ZOOM = 0.1;

/** How long the view takes to bring a folded or opened container back into the pane. */
const RECENTRE_MS = 900;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/**
 * The viewport that centres the node in the pane, at the current zoom or lower, or undefined when the node is
 * already wholly in view.
 */
function viewportToShow(nodes: Node[], id: string, viewport: Viewport, pane: { width: number; height: number }, minZoom: number): Viewport | undefined {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const target = byId.get(id);
    if (!target) return undefined;
    let x = 0;
    let y = 0;
    for (let node: Node | undefined = target; node; node = node.parentId ? byId.get(node.parentId) : undefined) {
        x += node.position.x;
        y += node.position.y;
    }
    const width = target.width ?? target.measured?.width ?? 0;
    const height = target.height ?? target.measured?.height ?? 0;
    const { x: panX, y: panY, zoom } = viewport;
    const left = x * zoom + panX;
    const top = y * zoom + panY;
    if (left >= 0 && top >= 0 && left + width * zoom <= pane.width && top + height * zoom <= pane.height) return undefined;
    return getViewportForBounds({ x, y, width, height }, pane.width, pane.height, minZoom, zoom, 0.1);
}
const MAX_ZOOM = 2;

/** Persist the minimap show/hide choice so it survives a refresh. */
const MINIMAP_HIDDEN_KEY = 'calmHub.diagramMinimapHidden';

function readMinimapHidden(): boolean {
    try {
        return sessionStorage.getItem(MINIMAP_HIDDEN_KEY) === '1';
    } catch {
        return false;
    }
}

/** Persist the decision overlay choice for the session. With no choice made, the overlay follows presentation mode. */
const DECISIONS_SHOWN_KEY = 'calmHub.diagramDecisionsShown';

/** Reading the `sessionStorage` global itself throws when site data is blocked. */
function defaultSessionStorage(): Storage | undefined {
    try {
        return sessionStorage;
    } catch {
        return undefined;
    }
}

function readDecisionsShown(storage: Storage | undefined): boolean | undefined {
    try {
        const value = storage?.getItem(DECISIONS_SHOWN_KEY);
        return value === '1' ? true : value === '0' ? false : undefined;
    } catch {
        return undefined;
    }
}

function writeDecisionsShown(storage: Storage | undefined, on: boolean | undefined) {
    try {
        if (on === undefined) storage?.removeItem(DECISIONS_SHOWN_KEY);
        else storage?.setItem(DECISIONS_SHOWN_KEY, on ? '1' : '0');
    } catch {
        /* ignore unavailable storage */
    }
}

export function ArchitectureGraph({
    jsonData,
    onNodeClick,
    onEdgeClick,
    selectedElement,
    viewportKey,
    defaultLayout,
    layoutEpoch,
    onPositionsChange,
    initialFolded,
    fitToPane,
    presentationStore,
    storage = defaultSessionStorage(),
    layoutStorage,
    motionStore,
    snapToGridStore,
}: ArchitectureGraphProps) {
    const isMobile = useIsMobile();

    // The parse effect below calls onPositionsChange on every apply, not just
    // drag-end, so it must not itself re-run merely because the caller passed a
    // new function identity — that would re-parse and re-apply positions for no
    // data reason, and any future caller passing an inline arrow (rather than
    // DiagramSection's viewportKey-keyed useCallback) would loop forever: the
    // effect calls the callback, the callback triggers a parent render, the new
    // identity re-runs the effect. Hold the latest value in a ref, updated by a
    // post-commit effect (never during render — that would break under
    // StrictMode/concurrent rendering), and call through a stable wrapper so the
    // parse effect's dependency stays honest without an eslint-disable.
    const onPositionsChangeRef = useRef(onPositionsChange);
    useEffect(() => {
        onPositionsChangeRef.current = onPositionsChange;
    });
    const reportPositions = useCallback((positions: StoredNodePosition[]) => {
        onPositionsChangeRef.current?.(positions);
    }, []);

    // The viewport store key is namespaced by device. Mobile fits to a far lower zoom
    // floor (0.1 vs desktop's 0.6), so a viewport saved while mobile must not be
    // restored raw on desktop — defaultViewport bypasses fitViewOptions, so it would
    // silently defeat the desktop floor. Separate keys keep each device's view to itself.
    const storageKey = viewportKey ? `${isMobile ? 'mobile' : 'desktop'}:${viewportKey}` : undefined;

    // Restore the saved viewport for this diagram (so a refresh keeps the zoom/pan);
    // a different diagram has no saved viewport for its key, so it fits to view.
    const savedViewport = useMemo<Viewport | undefined>(
        () => (storageKey ? readViewportForKey(storageKey) : undefined),
        [storageKey]
    );

    const [nodes, setNodes, onNodesChangeBase] = useNodesState([]);
    const [edges, setEdges, onEdgesChangeBase] = useEdgesState([]);

    // A large diagram starts paused. Its button applies to this diagram only and does not change the motion store,
    // so other diagrams keep the stored choice. A dropped file has no viewportKey, so its document is its key.
    const { motion, toggleMotion } = useMotion(motionStore);
    const { snapToGrid, toggleSnapToGrid } = useSnapToGrid(snapToGridStore);
    const motionRef = useRef(motion);
    useEffect(() => {
        motionRef.current = motion;
    });
    const [motionOverride, setMotionOverride] = useState<{ key: unknown; running: boolean }>();
    const diagramKey: unknown = viewportKey ?? jsonData;
    const largeDiagram = edges.length > ANIMATED_EDGE_LIMIT;
    const motionPaused = largeDiagram && motionOverride?.key === diagramKey ? !motionOverride.running : motion === 'reduced' || largeDiagram;
    const toggleDiagramMotion = largeDiagram
        ? () => setMotionOverride({ key: diagramKey, running: motionPaused })
        : toggleMotion;
    const { searchTerm, setSearchTerm, typeFilter, setTypeFilter, availableNodeTypes, setAvailableNodeTypes, external: externalSearch } =
        useNodeSearch();

    // Ref holds the structural node data from parsing.
    // Filter effect reads from this instead of reactive state to avoid
    // re-triggering when setNodes/setEdges update styles.
    const sourceNodesRef = useRef<Node[]>([]);

    // Holds the React Flow instance so a viewport resize (rotation, browser-chrome
    // show/hide) or a desktop→mobile breakpoint crossing can re-fit the graph.
    // Captured via onInit on both devices so the ref exists even if the app started
    // on desktop and only later crossed into mobile.
    const flowInstanceRef = useRef<ReactFlowInstance | null>(null);

    // The pane element, watched by the optional refit-on-resize observer below.
    const containerRef = useRef<HTMLDivElement | null>(null);

    // The zoom floor follows the layout and the pane size. A change to it does not fit the diagram again: only a load,
    // a resize or a breakpoint crossing does, and each reads the floor when it fits.
    const [minZoom, setMinZoom] = useState(MIN_ZOOM);
    const minZoomRef = useRef(MIN_ZOOM);
    const nodesRef = useRef(nodes);
    const updateMinZoom = useCallback(() => {
        const container = containerRef.current;
        const bounds = getNodesBounds(nodesRef.current.filter((node) => !node.parentId));
        if (container?.clientWidth && container.clientHeight && bounds.width && bounds.height) {
            const fit = Math.min(container.clientWidth / bounds.width, container.clientHeight / bounds.height);
            minZoomRef.current = Math.min(MIN_ZOOM, fit / 2);
            setMinZoom(minZoomRef.current);
        }
        return minZoomRef.current;
    }, []);
    // Before paint, so that React Flow's fit on load uses the floor of this layout.
    useLayoutEffect(() => {
        nodesRef.current = nodes;
        updateMinZoom();
    }, [nodes, updateMinZoom]);
    const containFit = useCallback(() => ({ ...CONTAIN_FIT_VIEW_OPTIONS, minZoom: updateMinZoom() }), [updateMinZoom]);

    // Minimap is a help on dense graphs but clutter on sparse ones, so let the
    // user hide it; the choice persists for the session. Desktop-only — mobile
    // hides the minimap entirely (Phase 5 owns the mobile diagram).
    const [minimapHidden, setMinimapHidden] = useState<boolean>(() => readMinimapHidden());

    const toggleMinimap = () => {
        setMinimapHidden((prev) => {
            const next = !prev;
            try {
                sessionStorage.setItem(MINIMAP_HIDDEN_KEY, next ? '1' : '0');
            } catch {
                /* ignore unavailable storage */
            }
            return next;
        });
    };

    // `?present=1` in a link turns presentation mode on, and `?present=0` off. It is saved for the session, because a
    // switch between diagram tabs rewrites the query.
    const { presenting, setPresenting } = usePresentationMode(presentationStore);
    const hasOverlays = useDecoratorOverlays().overlays.length > 0;

    // The decision overlay draws each element's latest decision on the diagram. It follows presentation mode until it
    // is switched on its own, and switching presentation mode hands it back.
    // A `present` query in the link hands the overlay back to presentation mode.
    const [decisionsShown, setDecisionsShownState] = useState<boolean | undefined>(() =>
        presentParam() === undefined ? readDecisionsShown(storage) : undefined
    );
    const setDecisionsShown = useCallback((on: boolean | undefined) => {
        writeDecisionsShown(storage, on);
        setDecisionsShownState(on);
    }, [storage]);
    const showDecisions = decisionsShown ?? presenting;
    const switchPresentation = (on: boolean) => {
        setPresenting(on);
        setDecisionsShown(undefined);
    };
    // Parsed during render, as in PatternGraph. Labels come from the parsed graph, not from
    // node state, which changes on every drag.
    const parsed = useMemo(() => parseCALMData(jsonData, onNodeClick), [jsonData, onNodeClick]);
    // The model, without what a fold changes. Another model forgets the drags and the folds.
    const modelKey = useMemo(
        () => JSON.stringify([parsed.nodes.map((node) => [node.id, node.parentId ?? null]), parsed.edges.map((edge) => [edge.id, edge.source, edge.target])]),
        [parsed],
    );
    // The folded containers: those the user last left folded on this diagram, else `initialFolded`, else the default
    // rule. Another model, or a reset to the default layout, starts again. A reset also forgets the user's folds.
    const initialKey = initialFolded?.join('\u0000');
    const foldScope = JSON.stringify([viewportKey ?? null, layoutEpoch ?? null, initialKey ?? null, modelKey]);
    const [foldState, setFoldState] = useState<{ scope: string; folded: ReadonlySet<string> }>();
    let folded = foldState?.folded;
    if (!folded || foldState?.scope !== foldScope) {
        folded = (viewportKey ? loadFolds(viewportKey, layoutStorage) : null)
            ?? (initialKey === undefined ? defaultFolded(parsed) : new Set(initialKey ? initialKey.split('\u0000') : []));
        setFoldState({ scope: foldScope, folded });
    }
    // The containers opened since the diagram was last drawn. In a layout that keeps its positions, they push away
    // the nodes they now cover.
    const justOpened = useRef(new Set<string>());
    // The container last folded or opened, and then the one to keep in view once the diagram is drawn with it.
    const toggled = useRef<string>(undefined);
    const toDisclose = useRef<string>(undefined);
    // The frame of a fold or open in progress. While it runs, the edges are hidden, nothing is routed again and the
    // view does not move: the drawn positions are not the ones the routes fit.
    const folding = useRef<number>(undefined);
    // Where a fold or open in progress puts the nodes. A layout during the move takes the positions from here.
    const foldTarget = useRef<Node[]>([]);
    const [foldingShown, setFoldingShown] = useState(false);
    const foldedRef = useRef(folded);
    useEffect(() => {
        foldedRef.current = folded;
    });
    const toggleFold = useCallback((id: string) => {
        toggled.current = id;
        setFoldState((state) => {
            if (!state) return state;
            const next = new Set(state.folded);
            if (next.delete(id)) justOpened.current.add(id);
            else next.add(id);
            if (viewportKey) saveFolds(viewportKey, next, layoutStorage);
            return { scope: state.scope, folded: next };
        });
    }, [viewportKey, setFoldState, layoutStorage]);
    const drawn = useMemo(() => {
        const graph = foldGraph(parsed, folded);
        const containers = new Set(graph.nodes.flatMap((node) => (node.parentId ? [node.parentId] : [])));
        return {
            ...graph,
            nodes: graph.nodes.map((node) =>
                containers.has(node.id) || folded.has(node.id) ? { ...node, data: { ...node.data, onToggleFold: () => toggleFold(node.id) } } : node),
        };
    }, [parsed, folded, toggleFold]);
    // The automatic layout runs in a worker. Card sizes follow presentation mode and the text size, so either one
    // lays the diagram out again. A reset to the default layout reuses the last result.
    const { scale } = useDiagramTextScale();
    // True while the cards stand where the automatic layout put them.
    const followsLayout = useRef(false);
    const { geometry, ready, structure } = useElkLayout(drawn, presenting, scale, nodes, followsLayout);
    const subjectLabels = useMemo(() => subjectLabelsFor(parsed.nodes, parsed.edges), [parsed]);
    const modelIds = useMemo(() => new Set(parsed.nodes.map((node) => node.id)), [parsed]);
    // Where each node of the model was last drawn or stored, so that a node a fold hides keeps its place in a drag, a
    // save and the positions reported upward.
    const remembered = useRef(new Map<string, StoredNodePosition>());
    const withHidden = useCallback((positions: StoredNodePosition[]) => {
        const shown = new Set(positions.map((position) => position.id));
        const hidden = [...remembered.current.values()].filter((position) => !shown.has(position.id) && modelIds.has(position.id));
        return hidden.length === 0 ? positions : [...positions, ...hidden];
    }, [modelIds]);
    const { calloutSizes, reportCalloutSize, currentCalloutSizes } = useCalloutSizes();
    const decisionOverlay = useMemo(
        () => ({ showDecisions, subjectLabels, calloutSizes, reportCalloutSize }),
        [showDecisions, subjectLabels, calloutSizes, reportCalloutSize],
    );

    useLayoutEffect(() => {
        const param = presentParam();
        if (param === undefined) return;
        setPresenting(param);
        writeDecisionsShown(storage, undefined);
    }, [setPresenting, storage]);

    const {
        onNodesChange: onGraphNodesChange,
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
        withHidden,
        storage: layoutStorage,
    });

    // Still fetching the server default for this diagram: hold off applying
    // positions rather than flashing the auto-layout and then jumping to the
    // restored one. Only a resource type useDefaultLayout supports (currently
    // architectures and patterns — see its SUPPORTED_TYPES — ever has
    // `viewportKey` set by DiagramSection while `defaultLayout` is still
    // `undefined`; dropped files resolve it to `null` immediately, and so does
    // any caller that never sets `viewportKey` in the first place.
    const awaitingDefaultLayout = !!viewportKey && defaultLayout === undefined;

    // A drag keeps its positions when the diagram is drawn again, for example after a new layout for presentation
    // mode or a fold, also before the drag ends and is saved. A reset or another model forgets it.
    const dragged = useRef(false);
    // While the details panel owns the selection (`selectedElement` is given), React Flow's own selection changes,
    // such as Escape or the selection of a dragged node, are dropped, so the bold element is always the one shown.
    const selectionControlled = selectedElement !== undefined;
    const onNodesChange = useCallback((changes: NodeChange[]) => {
        if (changes.some((change) => change.type === 'position' && change.dragging)) {
            dragged.current = true;
            followsLayout.current = false;
        }
        if (!selectionControlled) return onGraphNodesChange(changes);
        onGraphNodesChange(changes.filter((change) => change.type !== 'select'));
        // React Flow clears `selected` on its own copy of a node before it reports the change, as on Escape. A new
        // object for the selected node makes it read `selected` from this state again.
        if (changes.some((change) => change.type === 'select')) setNodes((current) => current.map((node) => (node.selected ? { ...node } : node)));
    }, [onGraphNodesChange, selectionControlled, setNodes]);
    const onEdgesChange = useCallback((changes: EdgeChange[]) => {
        onEdgesChangeBase(selectionControlled ? changes.filter((change) => change.type !== 'select') : changes);
    }, [onEdgesChangeBase, selectionControlled]);

    // The latest search and selection, so that a diagram drawn again keeps them.
    const searchRef = useRef({ searchTerm, typeFilter, selectedElement });
    useEffect(() => {
        searchRef.current = { searchTerm, typeFilter, selectedElement };
    });

    useEffect(() => {
        if (selectedElement === undefined) return;
        setNodes((current) => withSelection(current, selectedElement));
        setEdges((current) => withSelection(current, selectedElement));
    }, [selectedElement, setNodes, setEdges]);

    const drawnScope = useRef<string>(undefined);
    // The top-level nodes that a new model of the same diagram added, such as a change from the chat, to bring into view.
    const added = useRef<string[]>([]);
    useEffect(() => {
        if (awaitingDefaultLayout || !ready) return;
        const scope = JSON.stringify([viewportKey, layoutEpoch, modelKey]);
        const sameScope = drawnScope.current === scope;
        const sameDiagram = drawnScope.current !== undefined && JSON.parse(drawnScope.current)[0] === (viewportKey ?? null);
        if (!sameScope) {
            drawnScope.current = scope;
            dragged.current = false;
            remembered.current = new Map();
        }
        const { nodes: parsedNodes, edges: parsedEdges } = withGeometry(drawn, geometry);
        // Search matches against the model, so that it finds a node that a fold hides.
        sourceNodesRef.current = parsed.nodes;

        // Precedence: the viewer's drags, then a provided default layout (from document _layout or
        // server-saved) over stale localStorage scratch, so the document's
        // authoritative positions are always applied on page load. Scratch only
        // applies when there is no default — i.e. a fresh architecture with
        // neither a document _layout nor a server-saved layout.
        const localPositions = viewportKey ? loadStoredNodePositions(viewportKey, layoutStorage) : null;
        const effectivePositions = dragged.current
            ? withHidden(toStoredPositions(folding.current === undefined ? nodesRef.current : foldTarget.current))
            : localPositions ?? defaultLayout ?? null;
        effectivePositions?.forEach((position) => remembered.current.set(position.id, position));
        followsLayout.current = !effectivePositions;
        const userOpened = justOpened.current;
        justOpened.current = new Set();
        const opened = new Set(userOpened);
        toDisclose.current = toggled.current;
        toggled.current = undefined;
        const placed = applyPositions(parsedNodes, effectivePositions);
        const measured = new Map(nodesRef.current.flatMap((node) =>
            node.measured?.width && node.measured.height ? [[node.id, { width: node.measured.width, height: node.measured.height }] as const] : []));
        // A container stored without a size, as one saved while it was folded, opens at the size of its nodes, so it
        // makes room as a container that the viewer opens does.
        const stored = new Map(effectivePositions?.map((position) => [position.id, position]));
        const containers = new Set(parsedNodes.flatMap((node) => (node.parentId ? [node.parentId] : [])));
        for (const id of containers) {
            const position = stored.get(id);
            if (position && (position.width == null || position.height == null)) opened.add(id);
        }
        const positionedNodes = effectivePositions && opened.size > 0 ? makeRoom(placed, opened, measured) : placed;
        const positions = withHidden(toStoredPositions(positionedNodes));
        positions.forEach((position) => remembered.current.set(position.id, position));
        // The nodes that an open by the viewer pushed stay where they went, as after a drag. A push for a container that
        // the stored layout holds without a size is not saved: a saved layout must not turn into local positions.
        if (positionedNodes !== placed && userOpened.size > 0 && viewportKey) saveStoredPositions(viewportKey, positions, layoutStorage);
        const matches = () => searchMatches(parsed.nodes, folded, searchRef.current.searchTerm, searchRef.current.typeFilter);
        const shown = dimmedBySearch(positionedNodes, parsedEdges, matches());

        const selected = searchRef.current.selectedElement;
        const finalNodes = selected === undefined ? shown.nodes : withSelection(shown.nodes, selected);
        if (folding.current !== undefined) cancelAnimationFrame(folding.current);
        folding.current = undefined;
        const from = nodesRef.current;
        if (sameDiagram && !sameScope && from.length > 0) {
            const before = new Set(from.map((node) => node.id));
            added.current = finalNodes.filter((node) => !node.parentId && !before.has(node.id)).map((node) => node.id);
        }
        if (toDisclose.current && from.length > 0 && motionRef.current !== 'reduced') {
            // When the container would land outside the pane, the view moves with the nodes, over the same time and
            // with the same easing, so that the container stays in sight.
            const instance = flowInstanceRef.current;
            const pane = containerRef.current;
            const view = instance && pane
                ? viewportToShow(finalNodes, toDisclose.current, instance.getViewport(), { width: pane.clientWidth, height: pane.clientHeight }, minZoomRef.current)
                : undefined;
            const duration = view ? RECENTRE_MS : FOLD_MS;
            const ease = view ? easeInOut : undefined;
            toDisclose.current = undefined;
            // The clock starts once the first frame is drawn: drawing the cards an open shows can take longer than
            // the animation.
            // Each frame lands on the nodes as they are drawn, so a selection or a search made meanwhile stays. A drag
            // ends the animation, and the dragged node stays under the pointer.
            let start: number | undefined;
            const step = (now: number) => {
                if (start === undefined) {
                    start = now;
                    if (view) void instance!.setViewport(view, { duration, ease: easeInOut, interpolate: 'linear' });
                }
                const t = nodesRef.current.some((node) => node.dragging) ? 1 : Math.min(1, (now - start) / duration);
                folding.current = t < 1 ? requestAnimationFrame(step) : undefined;
                // The search can change while the nodes move, so each frame takes the dimming of the search now.
                const target = withSearchOpacity(finalNodes, matches());
                const frame = t < 1 ? foldFrame(from, target, t, ease) : target;
                setNodes((drawnNodes) => onDrawn(drawnNodes, frame));
                if (t === 1) setFoldingShown(false);
            };
            foldTarget.current = finalNodes;
            setFoldingShown(true);
            folding.current = requestAnimationFrame(() => (folding.current = requestAnimationFrame(step)));
            const first = foldFrame(from, finalNodes, 0, ease);
            setNodes((drawnNodes) => onDrawn(drawnNodes, first));
        } else {
            setFoldingShown(false);
            setNodes(finalNodes);
        }
        const nextEdges = selected === undefined ? shown.edges : withSelection(shown.edges, selected);
        // Where the cards do not stand at the layout's places, the layout's routes do not fit them, so the edges keep
        // the routes they were given after a drag.
        setEdges((drawnEdges) => (sameScope && effectivePositions ? keepRoutes(drawnEdges, nextEdges) : nextEdges));
        setAvailableNodeTypes(getUniqueNodeTypes(parsed.nodes));
        reportPositions(positions);
        // layoutEpoch has no direct use in the body — it exists purely as a
        // dependency so "reset to default layout" (which bumps it) forces this
        // effect to re-run and cleanly re-apply positions. reportPositions is a
        // real dependency that happens to be identity-stable (see its definition
        // above), so a fresh onPositionsChange from the caller never re-runs this.
    }, [
        parsed,
        folded,
        drawn,
        geometry,
        ready,
        structure,
        setNodes,
        setEdges,
        setAvailableNodeTypes,
        viewportKey,
        defaultLayout,
        layoutEpoch,
        awaitingDefaultLayout,
        reportPositions,
        modelKey,
        withHidden,
        layoutStorage,
    ]);

    // Without the fold animation, as with reduced motion, a container that a fold or an open moved out of the pane
    // comes back into view at once.
    useEffect(() => {
        const id = toDisclose.current;
        const instance = flowInstanceRef.current;
        const pane = containerRef.current;
        if (!id || !instance || !pane || folding.current !== undefined || !nodes.some((node) => node.id === id)) return;
        toDisclose.current = undefined;
        const view = viewportToShow(nodes, id, instance.getViewport(), { width: pane.clientWidth, height: pane.clientHeight }, minZoomRef.current);
        if (view) void instance.setViewport(view);
    }, [nodes]);

    // The edges get new routes once the nodes stand still, not while a fold moves them.
    useEdgeRerouting(nodes, edges, setEdges, folding, presenting ? GROUP_LABEL_HEIGHT.presenting : GROUP_LABEL_HEIGHT.normal);
    useEffect(() => () => {
        if (folding.current !== undefined) cancelAnimationFrame(folding.current);
    }, []);

    // Search & filter
    const isSearchActive = searchTerm !== '' || typeFilter !== '';

    useEffect(() => {
        if (!isSearchActive) {
            setNodes((nds) => nds.map((n) => ({ ...n, style: { ...n.style, opacity: undefined } })));
            setEdges((eds) => eds.map((e) => ({ ...e, style: { ...e.style, opacity: undefined } })));
            return;
        }
        const matchingIds = searchMatches(sourceNodesRef.current, foldedRef.current, searchTerm, typeFilter) ?? new Set<string>();
        setNodes((nds) =>
            nds.map((n) => ({
                ...n,
                style: { ...n.style, opacity: matchingIds.has(n.id) ? 1 : 0.15 },
            }))
        );
        setEdges((eds) =>
            eds.map((e) => ({
                ...e,
                style: { ...e.style, opacity: isEdgeVisible(e, matchingIds) ? 1 : 0.1 },
            }))
        );
    }, [searchTerm, typeFilter, isSearchActive, setNodes, setEdges]);

    // The viewport that takes in the shown nodes and the given callouts, as fitView would for the nodes alone.
    // Undefined until React Flow hands over its instance.
    const viewportToFit = useCallback((options: FitViewOptions, callouts: ReadonlyMap<string, CalloutSize>) => {
        const instance = flowInstanceRef.current;
        const container = containerRef.current;
        if (!instance || !container) return undefined;
        return getViewportForBounds(
            diagramBounds(instance.getNodes().map((n) => instance.getInternalNode(n.id) ?? n), callouts),
            container.clientWidth,
            container.clientHeight,
            options.minZoom ?? minZoomRef.current,
            options.maxZoom ?? MAX_ZOOM,
            options.padding ?? 0.1,
        );
    }, []);

    // Where the fits that take in callouts last sent the viewport. setViewport lands on a later tick, so a move is
    // matched against these to tell a fit from the viewer.
    const calloutFitTargets = useRef<Viewport[]>([]);

    // fitView takes in React Flow's node bounds only. The decision callouts hang below the nodes, outside those bounds,
    // so while any are drawn a fit takes in their area too. False when there are none, as fitView alone is then right.
    const fitWithCallouts = useCallback((options: FitViewOptions = {}) => {
        const callouts = currentCalloutSizes();
        const viewport = callouts.size > 0 ? viewportToFit(options, callouts) : undefined;
        if (!viewport) return false;
        calloutFitTargets.current = [...calloutFitTargets.current.slice(-3), viewport];
        flowInstanceRef.current?.setViewport(viewport);
        return true;
    }, [currentCalloutSizes, viewportToFit]);
    const refit = useCallback((options: FitViewOptions) => {
        if (!fitWithCallouts(options)) flowInstanceRef.current?.fitView(options);
    }, [fitWithCallouts]);

    // A node that a new model added and that is outside the pane comes into view: the whole diagram is fitted.
    useEffect(() => {
        if (added.current.length === 0) return;
        // Taken in the frame, not here: a newer render cancels this frame, and its own frame must still see them.
        const frame = requestAnimationFrame(() => {
            const instance = flowInstanceRef.current;
            const pane = containerRef.current;
            if (!instance || !pane) return;
            const ids = new Set(added.current);
            added.current = [];
            const { x, y, zoom } = instance.getViewport();
            const outside = nodesRef.current.some((node) => ids.has(node.id) && (
                node.position.x * zoom + x < 0 || node.position.y * zoom + y < 0
                || (node.position.x + getNodeWidth(node)) * zoom + x > pane.clientWidth
                || (node.position.y + getNodeHeight(node)) * zoom + y > pane.clientHeight));
            if (outside) refit(containFit());
        });
        return () => cancelAnimationFrame(frame);
    }, [nodes, refit, containFit]);

    // One derived config, so the fit props stay in agreement. Mobile and an embedded
    // pane always fit on load and ignore a persisted viewport, because the user does
    // not size either one. Desktop restores its saved viewport, or fits if it has none.
    const flowConfig = fitToPane || isMobile
        ? { fitView: true, defaultViewport: undefined, fitViewOptions: CONTAIN_FIT_VIEW_OPTIONS }
        : { fitView: !savedViewport, defaultViewport: savedViewport, fitViewOptions: FIT_VIEW_OPTIONS };

    // React Flow's fit on load takes in the nodes only, and control evaluations can arrive after it. Fit the decision
    // callouts in when React Flow hands over its instance and as they come and go, until the viewer moves the diagram.
    // A restored viewport is left as it was. Like the fit button, a fit that takes in callouts may zoom out past the
    // desktop floor: on a small screen the callouts would otherwise stay cut off.
    const followsFit = useRef(flowConfig.fitView);
    useEffect(() => {
        followsFit.current = flowConfig.fitView;
    }, [viewportKey, flowConfig.fitView]);
    const { fitViewOptions } = flowConfig;
    const calloutFitOptions = useMemo(
        () => ({ ...fitViewOptions, minZoom: undefined }),
        [fitViewOptions],
    );
    useEffect(() => {
        if (followsFit.current && !fitWithCallouts(calloutFitOptions)) flowInstanceRef.current?.fitView(fitViewOptions);
    }, [calloutSizes, calloutFitOptions, fitViewOptions, fitWithCallouts]);

    // React Flow reports every move through onMove: its own fits, and the moves the controls, the minimap and auto-pan
    // make as well as the viewer's drags. A fit lands where React Flow fits the nodes with the load options, or where a
    // callout fit was sent; a move anywhere else is the viewer's. Before React Flow hands over its instance, only its
    // own fit moves the diagram.
    const isFitMove = (viewport: Viewport) => {
        const nodesFit = viewportToFit(fitViewOptions, NO_CALLOUTS);
        return !nodesFit || [nodesFit, ...calloutFitTargets.current].some((fit) => sameViewport(fit, viewport));
    };

    // Mobile: re-fit the graph on a viewport resize (rotation, iOS chrome collapsing)
    // AND immediately when the app first crosses into mobile — fitView only auto-runs
    // on ReactFlow's initial mount, so a discrete breakpoint crossing (window snap,
    // foldable, DevTools toggle) without a later resize would otherwise leave the
    // graph un-fit (redesign problem #10). refit() is a no-op until onInit has run.
    useEffect(() => {
        if (!isMobile) return;
        const fit = () => refit(containFit());
        fit();
        window.addEventListener('resize', fit);
        return () => window.removeEventListener('resize', fit);
    }, [isMobile, refit, containFit]);

    // fitView otherwise runs only at ReactFlow's initial mount. An embedded pane that
    // sibling UI resizes later then keeps a viewport scaled for its old size. Watch
    // the container, not window 'resize', to catch a change to the pane alone. The
    // callback is rAF-batched, because a synchronous fitView re-triggers the observer.
    // Every pane also keeps its zoom floor in step with its size.
    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;

        let frame = 0;
        const observer = new ResizeObserver(() => {
            updateMinZoom();
            if (!fitToPane) return;
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => {
                refit(containFit());
            });
        });
        observer.observe(container);
        return () => {
            cancelAnimationFrame(frame);
            observer.disconnect();
        };
    }, [fitToPane, nodes.length, refit, containFit, updateMinZoom]);

    if (awaitingDefaultLayout) {
        return <EmptyGraphState message="Loading saved layout…" />;
    }

    if (nodes.length === 0 && parsed.nodes.length > 0) {
        return <EmptyGraphState message="Laying out the diagram…" />;
    }

    if (nodes.length === 0) {
        return <EmptyGraphState message="No architecture data to display. Load a CALM architecture to visualize." />;
    }

    return (
        <div
            ref={containerRef}
            style={{ height: '100%', width: '100%' }}
            data-diagram-motion={motionPaused ? 'paused' : 'running'}
            data-diagram-folding={foldingShown}
        >
            <DecisionOverlayContext.Provider value={decisionOverlay}>
                <ReactFlow
                    // Remount when the diagram (resource) changes so a new architecture fits
                    // afresh; switching versions/moments keeps the same key and preserves the
                    // view. layoutEpoch is deliberately NOT folded in here — it used to be, to
                    // force a remount on "reset to default layout", but savedViewport is only
                    // recomputed from storageKey (unchanged by an epoch bump), so a remount
                    // restored defaultViewport from whatever was read at mount time rather than
                    // the user's current pan/zoom: pan, zoom, drag a node, Save, and the canvas
                    // snapped back to the load-time view (worse on mobile, which re-fits
                    // unconditionally). The remount was never load-bearing for reset — the parse
                    // effect below already has layoutEpoch in its deps and re-applies positions
                    // on its own, which is all reset needs.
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
                    // Only the viewer's view is saved, so a refresh fits afresh until they move the diagram.
                    onMove={(_, viewport) => {
                        if (followsFit.current && !isFitMove(viewport)) followsFit.current = false;
                        if (!followsFit.current && storageKey) saveViewportForKey(storageKey, viewport);
                    }}
                    // Capture the instance on both devices so a later desktop→mobile
                    // crossing can re-fit (the effect above), then spread the device-derived
                    // fit config so the props always agree. Callouts are drawn once the nodes are measured, after
                    // React Flow's own fit, and may be drawn by now, so the fit takes them in.
                    onInit={(instance) => {
                        flowInstanceRef.current = instance;
                        if (followsFit.current) fitWithCallouts(calloutFitOptions);
                    }}
                    {...flowConfig}
                    // A saved zoom below the floor is allowed, as React Flow clamps it on mount, before the floor is known.
                    minZoom={Math.min(minZoom, flowConfig.defaultViewport?.zoom ?? minZoom)}
                    maxZoom={MAX_ZOOM}
                    attributionPosition="bottom-left"
                    style={{ background: THEME.colors.background }}
                >
                    {/* The dot colour is set in index.css, not here: ReactFlow writes this
                        prop into an SVG `fill` presentation attribute, where `var()` does
                        not resolve. The offset of half the 1 px dot puts each dot on a grid point. */}
                    <Background gap={GRID_SIZE} offset={0.5} />
                    {!isMobile && (
                        <Controls
                            // The button's own fit runs first, and this one replaces it while callouts are drawn.
                            onFitView={() => fitWithCallouts()}
                            style={{
                                background: THEME.colors.card,
                                border: `1px solid ${THEME.colors.border}`,
                                borderRadius: '8px',
                            }}
                        >
                            <ControlButton
                                onClick={toggleMinimap}
                                title={minimapHidden ? 'Show minimap' : 'Hide minimap'}
                                aria-label={minimapHidden ? 'Show minimap' : 'Hide minimap'}
                                aria-pressed={!minimapHidden}
                            >
                                <MapIcon
                                    size={14}
                                    color={minimapHidden ? THEME.colors.muted : colors.redesign.primaryText}
                                />
                            </ControlButton>
                            <MotionToggleButton paused={motionPaused} onToggle={toggleDiagramMotion} />
                            <TextSizeButtons />
                            <SnapToGridButton snapToGrid={snapToGrid} onToggle={toggleSnapToGrid} />
                            <ControlButton
                                onClick={() => switchPresentation(!presenting)}
                                title="Presentation mode"
                                aria-label="Presentation mode"
                                aria-pressed={presenting}
                            >
                                <PresentationIcon
                                    size={14}
                                    color={presenting ? colors.redesign.primaryText : THEME.colors.muted}
                                />
                            </ControlButton>
                            <ControlButton
                                onClick={() => setDecisionsShown(!showDecisions)}
                                title="Show decisions"
                                aria-label="Show decisions"
                                aria-pressed={showDecisions}
                            >
                                <Gavel
                                    size={14}
                                    color={showDecisions ? colors.redesign.primaryText : THEME.colors.muted}
                                />
                            </ControlButton>
                            <ExportButton diagramKey={viewportKey} />
                        </Controls>
                    )}
                    {isMobile && (
                        // Mobile gets visible zoom controls (redesign problem #11) —
                        // larger touch cells, bottom-right per Frame F, no minimap
                        // toggle (mobile has no minimap) and no lock cell. Sized via the
                        // scoped `calm-mobile-controls` CSS class so the desktop Controls
                        // styling above is untouched.
                        <Controls
                            className="calm-mobile-controls"
                            position="bottom-right"
                            showInteractive={false}
                            // Match the on-load fit cap so the "fit" button doesn't
                            // over-zoom a sparse graph (reactflow's default maxZoom is 2).
                            fitViewOptions={CONTAIN_FIT_VIEW_OPTIONS}
                            onFitView={() => fitWithCallouts(CONTAIN_FIT_VIEW_OPTIONS)}
                        >
                            <SnapToGridButton snapToGrid={snapToGrid} onToggle={toggleSnapToGrid} />
                        </Controls>
                    )}
                    {/* Presentation mode hides the minimap: on a projector it is clutter. */}
                    {!isMobile && !minimapHidden && !presenting && (
                        <MiniMap
                            data-testid="diagram-minimap"
                            className="calm-minimap-mask-surface"
                            pannable
                            zoomable
                            // Fixed compact panel so the minimap can't overflow the canvas
                            // or collide with the drawer/timeline (redesign problem #5). The
                            // bottom offset clears the timeline bar pinned below the canvas.
                            style={{
                                width: 132,
                                height: 84,
                                bottom: 16,
                                background: colors.redesign.surface,
                                border: `1px solid ${colors.redesign.borderStrong}`,
                                borderRadius: 8,
                                overflow: 'hidden',
                                boxShadow: '0 2px 6px rgba(16,24,40,.06)',
                            }}
                            // Faint tinted node chips so the map reads as a soft field,
                            // not solid accent on every node.
                            nodeColor={`color-mix(in srgb, ${colors.redesign.primary} 25%, transparent)`}
                            nodeStrokeColor={`color-mix(in srgb, ${colors.redesign.primary} 40%, transparent)`}
                            // The ~25% mask that keeps the surrounding field faint is applied
                            // in index.css via `.calm-minimap-mask-surface`: `maskColor` lands
                            // in an SVG `fill` attribute, which `var()` cannot reach.
                            maskStrokeColor={colors.redesign.primary}
                            maskStrokeWidth={1.5}
                        />
                    )}
                    {parsed.copiesLimited && (
                        <Panel position="top-left">
                            <div
                                role="status"
                                className="max-w-xs px-3 py-2 rounded-md text-[12px]"
                                style={{
                                    color: colors.redesign.primaryText,
                                    border: `1px solid ${THEME.colors.border}`,
                                    backgroundColor: colors.redesign.surface,
                                }}
                            >
                                This diagram is too large to draw a node in each of its containers. Each node is drawn in one container only.
                            </div>
                        </Panel>
                    )}
                    {hasOverlays && (
                        <Panel position="bottom-center">
                            <OverlayLegend />
                        </Panel>
                    )}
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
            </DecisionOverlayContext.Provider>
        </div>
    );
}

/** The nodes and edges with the search applied: those that do not match are dimmed. */
/** The elements with the selected one marked, so React Flow draws it bold. An unchanged element keeps its object. */
function withSelection<T extends Node | Edge>(elements: T[], selected: string | null): T[] {
    return elements.map((element) => {
        const data = element.data as { 'unique-id'?: string; relationshipIds?: string[] } | undefined;
        const on = selected !== null && (data?.['unique-id'] === selected || !!data?.relationshipIds?.includes(selected));
        return !!element.selected === on ? element : { ...element, selected: on };
    });
}

/**
 * The drawn nodes that show a match of the search: each match, or the folded container that hides it. An open container
 * always matches, so that its matches stay readable. A folded one matches on its own label, id and type, as a card
 * does, or for a node that it hides. Undefined with no search.
 */
function searchMatches(model: Node[], folded: ReadonlySet<string>, searchTerm: string, typeFilter: string): Set<string> | undefined {
    if (searchTerm === '' && typeFilter === '') return undefined;
    const matches = getMatchingNodeIds(model.filter((node) => node.type !== 'group'), searchTerm, typeFilter);
    // isNodeMatch passes every group, so a folded container is matched as a card.
    model.filter((node) => folded.has(node.id) && isNodeMatch({ ...node, type: 'custom' }, searchTerm, typeFilter))
        .forEach((node) => matches.add(node.id));
    const ids = new Set(model.map((node) => node.id));
    const openContainers = model.filter((node) => node.type === 'group' && shownAs(model, folded, new Set([node.id])).has(node.id) && !folded.has(node.id));
    return new Set([...shownAs(model, folded, matches), ...openContainers.map((node) => node.id)].filter((id) => ids.has(id)));
}

function withSearchOpacity(nodes: Node[], matches: ReadonlySet<string> | undefined): Node[] {
    return nodes.map((n) => ({ ...n, style: { ...n.style, opacity: matches ? (matches.has(n.id) ? 1 : 0.15) : undefined } }));
}

function dimmedBySearch(nodes: Node[], edges: Edge[], matches: ReadonlySet<string> | undefined) {
    if (!matches) return { nodes, edges };
    return {
        nodes: withSearchOpacity(nodes, matches),
        edges: edges.map((e) => ({ ...e, style: { ...e.style, opacity: isEdgeVisible(e, matches as Set<string>) ? 1 : 0.1 } })),
    };
}
