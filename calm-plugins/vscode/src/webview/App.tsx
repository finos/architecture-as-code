import React, { useEffect, useCallback, useRef, useState } from 'react';
import ReactFlow, {
    ReactFlowProvider,
    Background,
    Controls,
    MiniMap,
    MarkerType,
    useNodesState,
    useEdgesState,
    useReactFlow,
    addEdge,
    updateEdge,
    getRectOfNodes,
    type Node,
    type Edge,
    type Connection,
    type NodeChange,
    type EdgeChange,
} from 'reactflow';
import 'reactflow/dist/style.css';
import { toSvg } from 'html-to-image';
import { useCanvasStore } from './stores/canvas-store';
import {
    initBridge,
    setModelUpdateCallback,
    setPatternsLoadedCallback,
    setStandardNodesLoadedCallback,
    setHubLoadingCallback,
    setDrillResultCallback,
    setDefinitionResolvedCallback,
    setDefinitionResolutionFailedCallback,
    setControlsChangedCallback,
    notifyCanvasChanged,
    notifyDrillInto,
    notifyDrillUp,
    notifySaveStandardNode,
    notifyRequestImportSvg,
    requestControlResolve,
} from './stores/sync-bridge';
import { postMessage } from './vscode-api';
import {
    flowToCalm,
    relayoutByPath,
    setLastParsedArch,
    applyLayoutFromMetadata,
    type CalmArchitecture,
} from './transforms/calm-editor-transformer';
import { parseCALMData } from './transforms/calm-parser';
import { updateInstances, hasSharedDrawings, pathOf } from './transforms/node-instances';
import { resolveLiveSelectedNode } from './utils/live-selected-node';
import { deleteDrawings, unparentDrawing, withIssueCounts, pastedNode, originalsOf } from './transforms/canvas-edits';
import { NodePalette } from './panels/NodePalette';
import { EdgeProperties, hasSeparateReverseEdge } from './panels/EdgeProperties';
import { InterfaceList } from './panels/InterfaceList';
import { ControlsList } from './panels/ControlsList';
import { CustomMetadata } from './panels/CustomMetadata';
import { NodeAppearance } from './panels/NodeAppearance';
import { getNodeStyleOverride } from './utils/standard-node-style';
import { applyStandardToNode } from './utils/standard-drop';
import { defaultNodeColours } from './canvas/node-colours';
import { PatternPicker } from './panels/PatternPicker';
import { StandardNodeCreator } from './panels/StandardNodeCreator';
import { ControlPicker } from './panels/ControlPicker';
import { ControlCreator } from './panels/ControlCreator';
import {
    type ControlEntry,
    buildControlEntry,
    enrichControlWithRequirement,
    getRequirementUrl,
    needsEnrichment,
    requirementCacheKey,
} from './panels/control-metadata';
import { isControlRef, isLocalControlPath, makeControlMapKey, parseControlCurie } from '../extension/services/control-curie';
import {
    findStandardNode,
    persistedStandardIdentity,
    STANDARD_IDENTITY_METADATA_KEY,
} from '../extension/services/standard-identity';
import type { ParsedRequirement } from '../extension/services/requirement-parser';
import type { ControlIdentity, StandardIdentity } from '../extension/types/messages';
import { ToolbarMenu } from './panels/ToolbarMenu';
import { nodeTypes } from './canvas/nodeTypes';
import { edgeTypes } from './canvas/edgeTypes';
import { minimapNodeClassName } from './canvas/minimap';
import { makeContainment, getAbsolutePosition, containerAt } from './utils/containment';
import { validateArchitecture } from './utils/validation';
import { isEmptyDocument } from './utils/empty-document';

const SUPPRESS_ECHO_MS = 1200;
const CORE_NODE_TYPES = new Set(['actor', 'ecosystem', 'system', 'service', 'database', 'network', 'ldap', 'webclient', 'data-asset']);

function resolveFlowNodeType(calmType: string): string {
    if (CORE_NODE_TYPES.has(calmType)) return calmType;
    return 'extension';
}

function isInputDOMNode(e: KeyboardEvent): boolean {
    const tag = (e.target as HTMLElement)?.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement)?.isContentEditable === true;
}

function getInitialCalmJson(): string | undefined {
    return (window as unknown as { __INITIAL_CALM_JSON__?: string }).__INITIAL_CALM_JSON__;
}

function CanvasApp() {
    const containerRef = useRef<HTMLDivElement>(null);
    const store = useCanvasStore();
    const reactFlowInstance = useReactFlow();
    const [nodes, setNodes, onNodesChangeBase] = useNodesState([]);
    const [edges, setEdges, onEdgesChangeBase] = useEdgesState([]);
    const [initialized, setInitialized] = useState(() => !!getInitialCalmJson());
    const [selectedNode, setSelectedNode] = useState<Node | null>(null);
    const [selectedEdge, setSelectedEdge] = useState<Edge | null>(null);
    // Where the selected drawing is. A load can give the drawing at that place another id, or give its id to another drawing.
    const [selectedPlace, setSelectedPlace] = useState<string | null>(null);
    const selectDrawing = useCallback((node: Node) => {
        setSelectedNode(node);
        setSelectedPlace(pathOf(node, new Map(reactFlowInstance.getNodes().map((n) => [n.id, n]))));
    }, [reactFlowInstance]);
    const [panelWidth, setPanelWidth] = useState(280);
    const [panelCollapsed, setPanelCollapsed] = useState(false);
    const [showPatternPicker, setShowPatternPicker] = useState(false);
    const [showStandardNodeCreator, setShowStandardNodeCreator] = useState(false);
    const [showControlCreator, setShowControlCreator] = useState(false);
    const [showControlPicker, setShowControlPicker] = useState(false);
    const [controlPickerTarget, setControlPickerTarget] = useState<
        | { type: 'node'; nodeId: string }
        | { type: 'document' }
        | { type: 'standard-node-draft'; onAttach: (ref: string, parsed: ParsedRequirement, identity?: ControlIdentity) => void; existingKeys?: Set<string> }
        | null
    >(null);
    const [expandControlKey, setExpandControlKey] = useState<string | null>(null);
    const [showClearConfirm, setShowClearConfirm] = useState(false);

    // Undo/redo
    const undoStack = useRef<string[]>([]);
    const redoStack = useRef<string[]>([]);
    const lastEmittedJson = useRef<string | null>(null);
    const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const positionDebounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const suppressFileUpdatesUntil = useRef(0);
    const syncingRef = useRef(false);
    const undoingOrRedoing = useRef(false);
    const loadGeneration = useRef(0);
    const pendingNodesRef = useRef<Node[] | null>(null);
    // React Flow calls onEdgesChange for the edges of deleted drawings, then onNodesDelete, then onNodesChange
    // with a remove change for each deleted drawing. A delete that reloads the canvas saves the file itself,
    // and the drawings it keeps must not be removed.
    const reloadPending = useRef(false);
    const keptOnDelete = useRef<Set<string> | null>(null);

    // Copy/paste
    const clipboardNode = useRef<Node | null>(null);


    // --- Core: emit change ---
    const emitChange = useCallback((immediate = false, forReload = false) => {
        if (syncingRef.current || store.readonlyMode || undoingOrRedoing.current) return;
        if (debounceTimer.current) clearTimeout(debounceTimer.current);

        const generation = loadGeneration.current;
        const flush = () => {
            if (generation !== loadGeneration.current) return;
            const currentState = useCanvasStore.getState();
            if (currentState.readonlyMode) return;
            // Push undo state
            if (lastEmittedJson.current !== null) {
                undoStack.current.push(lastEmittedJson.current);
                if (undoStack.current.length > 50) undoStack.current.shift();
                redoStack.current = [];
            }
            const currentNodes = pendingNodesRef.current ?? reactFlowInstance.getNodes();
            pendingNodesRef.current = null;
            const currentEdges = reactFlowInstance.getEdges();
            const arch = flowToCalm(currentNodes, currentEdges, currentState.documentControls);
            if (forReload) (arch.metadata as Record<string, unknown>)._layout = relayoutByPath(arch, currentNodes);
            const json = JSON.stringify(arch, null, 2);
            lastEmittedJson.current = json;
            notifyCanvasChanged(json);
            suppressFileUpdatesUntil.current = Date.now() + SUPPRESS_ECHO_MS;
        };

        if (immediate) flush();
        else debounceTimer.current = setTimeout(flush, 300);
    }, [reactFlowInstance, store.readonlyMode]);

    // --- Control enrichment (webview-driven) ---
    // Resolve each control's requirement into canvas state and seed base identity
    // constants. Local refs always re-resolve (the file may have changed); Hub refs
    // only when not yet resolved. All updates are guarded by
    // the load generation so stale resolves from a prior document are discarded.
    const updateNodeControl = useCallback((nodeId: string, ckey: string, enrich: (c: ControlEntry) => ControlEntry) => {
        setNodes((nds) => updateInstances(nds, nodeId, (n) => {
            const data = n.data as Record<string, unknown>;
            const existing = (data.controls as Record<string, ControlEntry>) ?? {};
            const target = existing[ckey];
            if (!target) return n;
            return { ...n, data: { ...data, controls: { ...existing, [ckey]: enrich(target) } } };
        }));
    }, [setNodes]);

    const updateDocControl = useCallback((ckey: string, enrich: (c: ControlEntry) => ControlEntry) => {
        const latest = (useCanvasStore.getState().documentControls as Record<string, ControlEntry>) ?? {};
        const target = latest[ckey];
        if (!target) return;
        useCanvasStore.setState({ documentControls: { ...latest, [ckey]: enrich(target) } });
    }, []);

    const resolveAndEnrich = useCallback((
        controls: Record<string, ControlEntry>,
        generation: number,
        apply: (ckey: string, enrich: (c: ControlEntry) => ControlEntry) => void
    ) => {
        for (const [ckey, ctrl] of Object.entries(controls)) {
            const ref = getRequirementUrl(ctrl);
            if (!ref || !isControlRef(ref)) continue;
            const local = isLocalControlPath(ref);
            if (!needsEnrichment(ctrl, useCanvasStore.getState().resolvedRequirements) && !local) continue;
            requestControlResolve(ref, (result) => {
                if (generation !== loadGeneration.current) {
                    console.warn(`[CALM] Control resolve for ${ref} discarded: generation ${generation} !== ${loadGeneration.current}`);
                    return;
                }
                if (!result.ok) {
                    console.warn(`[CALM] Control resolve failed for ${ref}: ${result.error}`);
                    return;
                }
                console.log(`[CALM] Control resolved for ${ref}: ${Object.keys(result.parsed.properties).length} properties`);
                useCanvasStore.getState().setResolvedRequirement(requirementCacheKey(ref, ctrl.hubIdentity), result.parsed);
                apply(ckey, (c) => enrichControlWithRequirement(c, result.parsed));
            }, ctrl.hubIdentity);
        }
    }, []);

    const enrichNodeControls = useCallback((nodeList: Node[], generation: number) => {
        for (const node of nodeList) {
            const controls = (node.data as Record<string, unknown>)?.controls as Record<string, ControlEntry> | undefined;
            if (controls && Object.keys(controls).length > 0) {
                resolveAndEnrich(controls, generation, (ckey, enrich) => updateNodeControl(node.id, ckey, enrich));
            }
        }
    }, [resolveAndEnrich, updateNodeControl]);

    const enrichAllControls = useCallback((nodeList: Node[], generation: number) => {
        enrichNodeControls(nodeList, generation);
        const docControls = (useCanvasStore.getState().documentControls as Record<string, ControlEntry>) ?? {};
        resolveAndEnrich(docControls, generation, (ckey, enrich) => updateDocControl(ckey, enrich));
    }, [enrichNodeControls, resolveAndEnrich, updateDocControl]);

    // --- Load architecture ---
    const loadArchitecture = useCallback((json: string) => {
        // Invalidate any in-flight setTimeout callbacks from prior interactions
        loadGeneration.current++;
        // Cancel any pending emit timers to prevent stale data from overwriting the file
        if (debounceTimer.current) { clearTimeout(debounceTimer.current); debounceTimer.current = null; }
        if (positionDebounceTimer.current) { clearTimeout(positionDebounceTimer.current); positionDebounceTimer.current = null; }
        pendingNodesRef.current = null;

        // A blank/whitespace file means "no architecture" — clear the canvas instead of
        // keeping the previously loaded diagram (JSON.parse('') would otherwise throw and the
        // stale nodes would linger).
        if (!json || json.trim() === '') {
            setNodes([]); setEdges([]); setLastParsedArch(null);
            useCanvasStore.setState({ documentControls: {}, copiesLimited: false });
            lastEmittedJson.current = json;
            return;
        }
        try {
            const arch = JSON.parse(json) as CalmArchitecture;
            if (!arch || !arch.nodes || arch.nodes.length === 0) {
                // Keep the document, so that the first node added does not remove its other fields
                setNodes([]); setEdges([]);
                setLastParsedArch(arch);
                useCanvasStore.setState({ documentControls: (arch as Record<string, unknown>)?.controls as Record<string, unknown> ?? {}, copiesLimited: false });
                lastEmittedJson.current = json;
                return;
            }
            setLastParsedArch(arch);
            const { nodes: parsedNodes, edges: parsedEdges, copiesLimited } = parseCALMData(arch);
            useCanvasStore.setState({ documentControls: (arch as Record<string, unknown>).controls as Record<string, unknown> ?? {}, copiesLimited });
            const metadata = (arch as Record<string, unknown>).metadata as Record<string, unknown> | undefined;
            const layoutedNodes = applyLayoutFromMetadata(parsedNodes, metadata);
            setNodes(layoutedNodes);
            setEdges(parsedEdges);
            lastEmittedJson.current = json;
            // Request resolution for any nodes with definition-id references, once per CALM node:
            // the result is applied to every drawing of it
            const originals = originalsOf(layoutedNodes);
            for (const node of originals) {
                const data = node.data as Record<string, unknown>;
                const defId = data['definition-id'] as string | undefined;
                if (defId) {
                    postMessage({
                        type: 'resolveDefinitionId',
                        nodeId: node.id,
                        curie: defId,
                        ...(persistedStandardIdentity(data) ?? {}),
                    });
                }
            }
            // Enrich controls with resolved requirement metadata (covers initial
            // load, drill, file-watcher, SVG import, undo/redo). Both node-level and
            // document-level controls are scanned; local refs always re-resolve.
            const generation = loadGeneration.current;
            setTimeout(() => enrichAllControls(originals, generation), 0);
        } catch (err) {
            console.error('[CALM Canvas] Failed to load architecture:', err);
        }
    }, [setNodes, setEdges, enrichAllControls]);

    // After an edit that changes which drawings a node has, rebuild the canvas from the file,
    // so every drawing of a container shows the same members
    const emitAndReload = useCallback(() => {
        const before = lastEmittedJson.current;
        emitChange(true, true);
        if (lastEmittedJson.current && lastEmittedJson.current !== before) loadArchitecture(lastEmittedJson.current);
    }, [emitChange, loadArchitecture]);

    // --- Bridge setup ---
    useEffect(() => {
        setModelUpdateCallback((json, source) => {
            if (source === 'file' && Date.now() < suppressFileUpdatesUntil.current) return;
            loadArchitecture(json);
            setInitialized(true);
        });
        setPatternsLoadedCallback((p) => useCanvasStore.setState({ loadedPatterns: p as any }));
        setHubLoadingCallback((loading) => useCanvasStore.setState({ hubLoading: loading }));
        setStandardNodesLoadedCallback((n) => useCanvasStore.setState({ standardNodes: n as any }));
        setDrillResultCallback((json, label, _filePath, readonly) => {
            undoStack.current = [];
            redoStack.current = [];
            setSelectedNode(null);
            setSelectedEdge(null);
            store.selectNode(null);
            store.selectEdge(null);
            store.setValidationIssues([]);
            store.setShowValidation(false);
            store.pushDrill({ label, filePath: _filePath, readonly });
            store.setReadonlyMode(readonly ?? false);
            loadArchitecture(json);
        });
        setDefinitionResolvedCallback((nodeId, controls) => {
            setNodes((nds) => updateInstances(nds, nodeId, (n) => {
                const data = n.data as Record<string, unknown>;
                // Only set controls if node doesn't already have them (from saved file)
                const existingControls = data.controls as Record<string, unknown> | undefined;
                const hasExisting = existingControls && Object.keys(existingControls).length > 0;
                return { ...n, data: { ...data, controls: hasExisting ? existingControls : controls, _resolvedControls: controls } };
            }));
            // Enrich the freshly-resolved controls once React has committed them.
            const generation = loadGeneration.current;
            setTimeout(() => {
                if (generation !== loadGeneration.current) return;
                const n = reactFlowInstance.getNodes().find((x) => x.id === nodeId);
                if (n) enrichNodeControls([n], generation);
            }, 0);
        });
        setDefinitionResolutionFailedCallback((nodeId, error) => {
            console.warn(`[CALM Canvas] Failed to resolve definition for node ${nodeId}: ${error}`);
        });
        setControlsChangedCallback(() => {
            // A local requirement file changed — re-resolve all controls.
            const generation = loadGeneration.current;
            enrichAllControls(reactFlowInstance.getNodes(), generation);
        });
        initBridge();

        const initialJson = getInitialCalmJson();
        if (initialJson) loadArchitecture(initialJson);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loadArchitecture, setNodes]);

    // --- Unparent ---
    const unparentNode = useCallback((nodeId: string) => {
        const edit = unparentDrawing(nodes, edges, nodeId);
        setNodes(edit.nodes);
        setEdges(edit.edges);
        setTimeout(() => (edit.reload ? emitAndReload() : emitChange(true)), 0);
    }, [nodes, edges, setNodes, setEdges, emitChange, emitAndReload]);

    // --- Undo/Redo ---
    useEffect(() => {
        const handleKeydown = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey && !isInputDOMNode(e)) {
                if (store.readonlyMode) return;
                e.preventDefault();
                if (undoStack.current.length === 0 || undoingOrRedoing.current) return;
                const prev = undoStack.current.pop()!;
                if (lastEmittedJson.current) redoStack.current.push(lastEmittedJson.current);
                lastEmittedJson.current = prev;
                undoingOrRedoing.current = true;
                loadArchitecture(prev);
                notifyCanvasChanged(prev);
                suppressFileUpdatesUntil.current = Date.now() + SUPPRESS_ECHO_MS;
                setTimeout(() => { undoingOrRedoing.current = false; }, 100);
            }
            if ((e.ctrlKey || e.metaKey) && ((e.shiftKey && e.key.toLowerCase() === 'z') || (!e.shiftKey && e.key === 'y')) && !isInputDOMNode(e)) {
                if (store.readonlyMode) return;
                e.preventDefault();
                if (redoStack.current.length === 0 || undoingOrRedoing.current) return;
                const next = redoStack.current.pop()!;
                if (lastEmittedJson.current) undoStack.current.push(lastEmittedJson.current);
                lastEmittedJson.current = next;
                undoingOrRedoing.current = true;
                loadArchitecture(next);
                notifyCanvasChanged(next);
                suppressFileUpdatesUntil.current = Date.now() + SUPPRESS_ECHO_MS;
                setTimeout(() => { undoingOrRedoing.current = false; }, 100);
            }
            if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'u' && !isInputDOMNode(e)) {
                if (store.readonlyMode) return;
                e.preventDefault();
                const live = resolveLiveSelectedNode(selectedNode, nodes, selectedPlace);
                if (live?.parentId) unparentNode(live.id);
            }
            // Copy
            if ((e.ctrlKey || e.metaKey) && e.key === 'c' && !e.shiftKey && !isInputDOMNode(e)) {
                const live = resolveLiveSelectedNode(selectedNode, nodes, selectedPlace);
                if (live) {
                    clipboardNode.current = live;
                }
            }
            // Paste
            if ((e.ctrlKey || e.metaKey) && e.key === 'v' && !e.shiftKey && !isInputDOMNode(e)) {
                if (store.readonlyMode || !clipboardNode.current) return;
                e.preventDefault();
                const src = clipboardNode.current;
                const calmType = ((src.data as Record<string, unknown>)?.calmType as string) ?? 'system';
                const newId = `${calmType.replace(/[^a-zA-Z0-9]/g, '-')}-${Date.now()}`;
                const newNode = pastedNode(src, newId);
                setNodes((nds) => [...nds, newNode]);
                selectDrawing(newNode);
                store.selectNode(newId);
                setTimeout(() => emitChange(true), 0);
            }
        };
        window.addEventListener('keydown', handleKeydown);
        return () => window.removeEventListener('keydown', handleKeydown);
    }, [loadArchitecture, selectedNode, selectedPlace, selectDrawing, nodes, setNodes, emitChange, store, unparentNode]);

    // --- Node changes (position, dimension, remove) ---
    const onNodesChange = useCallback((changes: NodeChange[]) => {
        if (store.readonlyMode) {
            const safe = changes.filter((c) => c.type === 'select' || c.type === 'dimensions');
            if (safe.length > 0) onNodesChangeBase(safe);
            return;
        }
        const kept = keptOnDelete.current;
        keptOnDelete.current = null;
        onNodesChangeBase(kept ? changes.filter((c) => c.type !== 'remove' || !kept.has(c.id)) : changes);

        let structural = false;
        let positionOnly = true;
        let hasDimensions = false;
        for (const c of changes) {
            if (c.type === 'remove') structural = true;
            if (c.type === 'dimensions') hasDimensions = true;
            if (c.type !== 'position') positionOnly = false;
        }

        if (positionOnly && changes.some((c) => c.type === 'position')) {
            if (positionDebounceTimer.current) clearTimeout(positionDebounceTimer.current);
            positionDebounceTimer.current = setTimeout(() => emitChange(true), 800);
            return;
        }
        if (structural) setTimeout(() => { if (!reloadPending.current) emitChange(true); }, 0);
        else if (hasDimensions) {
            if (positionDebounceTimer.current) clearTimeout(positionDebounceTimer.current);
            positionDebounceTimer.current = setTimeout(() => emitChange(true), 800);
        }
    }, [onNodesChangeBase, emitChange, store.readonlyMode]);

    const onEdgesChange = useCallback((changes: EdgeChange[]) => {
        if (store.readonlyMode) return;
        onEdgesChangeBase(changes);
        if (changes.some((c) => c.type === 'remove')) {
            // Delay emit to allow ReactFlow's internal store to sync the removal. A delete that
            // reloads the canvas saves the file itself.
            setTimeout(() => { if (!reloadPending.current) emitChange(true); }, 0);
        }
    }, [onEdgesChangeBase, emitChange, store.readonlyMode]);

    // --- Connect ---
    const onConnect = useCallback((connection: Connection) => {
        if (store.readonlyMode) return;
        const id = `rel-${Date.now()}`;
        setEdges((eds) => addEdge({
            ...connection,
            id,
            type: 'tooltip',
            label: '',
            markerEnd: { type: MarkerType.ArrowClosed, width: 15, height: 15 },
            style: { strokeWidth: 1.5 },
            data: { calmRelId: id, calmVariant: 'connects', protocol: '', description: '', direction: 'source-to-target', lineStyle: 'solid' },
        }, eds));
        setTimeout(() => emitChange(true), 0);
    }, [setEdges, emitChange, store.readonlyMode]);

    // --- Delete ---
    const onNodesDelete = useCallback((deletedNodes: Node[]) => {
        if (store.readonlyMode) return;
        const edit = deleteDrawings(nodes, edges, deletedNodes);
        const deletedIds = new Set(deletedNodes.map((n) => n.id));
        keptOnDelete.current = new Set(edit.nodes.map((n) => n.id));
        const selected = resolveLiveSelectedNode(selectedNode, nodes, selectedPlace);
        if (selected && !edit.nodes.some((n) => n.id === selected.id)) setSelectedNode(null);
        setNodes(edit.nodes);
        // React Flow has already removed the picked edges and the edges of the deleted drawings.
        // The edit decides on the edges of the drawings only: some stay, or move to another drawing.
        // A box selection also selects those edges, so a selected edge is not always a picked one.
        const decided = new Set(edges.filter((e) => deletedIds.has(e.source) || deletedIds.has(e.target)).map((e) => e.id));
        setEdges((eds) => {
            const live = new Set(eds.map((e) => e.id));
            return edit.edges.filter((e) => live.has(e.id) || decided.has(e.id));
        });
        if (!edit.reload) {
            setTimeout(() => emitChange(true), 0);
            return;
        }
        reloadPending.current = true;
        setTimeout(() => {
            emitAndReload();
            // After the saves that React Flow's change callbacks queued for this delete
            setTimeout(() => { reloadPending.current = false; }, 0);
        }, 0);
    }, [nodes, edges, selectedNode, selectedPlace, setNodes, setEdges, emitChange, emitAndReload, store.readonlyMode]);

    // --- Node click (select) ---
    const handleNodeClick = useCallback((_event: React.MouseEvent, node: Node) => {
        selectDrawing(node);
        setSelectedEdge(null);
        store.selectNode(node.id);
    }, [store, selectDrawing]);

    // --- Node double-click (drill-in or select+focus) ---
    const handleNodeDoubleClick = useCallback((_event: React.MouseEvent, node: Node) => {
        const data = node.data as Record<string, unknown>;
        const details = data?.details as { 'detailed-architecture'?: string } | undefined;
        const calmType = (data?.calmType as string) ?? '';
        const label = (data?.label as string) || node.id;

        if (details?.['detailed-architecture'] || calmType.includes(':')) {
            loadGeneration.current++;
            if (debounceTimer.current) { clearTimeout(debounceTimer.current); debounceTimer.current = null; }
            if (positionDebounceTimer.current) { clearTimeout(positionDebounceTimer.current); positionDebounceTimer.current = null; }
            pendingNodesRef.current = null;
            if (details?.['detailed-architecture']) {
                notifyDrillInto(label, details['detailed-architecture'], calmType);
            } else {
                const safeName = calmType.replace(/^standard-node:/, '');
                notifyDrillInto(label, `standard-nodes/${safeName}.calm.json`, calmType);
            }
        } else {
            // No drill target — select and focus the name field for editing
            selectDrawing(node);
            store.selectNode(node.id);
        }
    }, [store, selectDrawing]);

    const handleEdgeClick = useCallback((_event: React.MouseEvent, edge: Edge) => {
        setSelectedEdge(edge);
        setSelectedNode(null);
        store.selectEdge(edge.id);
    }, [store]);

    const handlePaneClick = useCallback(() => {
        setSelectedNode(null); setSelectedEdge(null);
        store.selectNode(null); store.selectEdge(null);
    }, [store]);

    // --- Node drag stop (containment detection) ---
    const handleNodeDragStop = useCallback((_event: React.MouseEvent, draggedNode: Node) => {
        if (store.readonlyMode) return;
        if (draggedNode.type === 'container' || draggedNode.parentId) {
            if (positionDebounceTimer.current) clearTimeout(positionDebounceTimer.current);
            positionDebounceTimer.current = setTimeout(() => emitChange(true), 0);
            return;
        }

        const container = containerAt(getAbsolutePosition(draggedNode, nodes), nodes);
        if (container) setNodes((nds) => makeContainment(container.id, draggedNode.id, nds));
        // A new member of a container with several drawings is drawn in each after a rebuild
        if (positionDebounceTimer.current) clearTimeout(positionDebounceTimer.current);
        positionDebounceTimer.current = setTimeout(() => (container && hasSharedDrawings(nodes) ? emitAndReload() : emitChange(true)), 0);
    }, [nodes, setNodes, emitChange, emitAndReload, store.readonlyMode]);

    // --- Node update (from properties panel) ---
    const onNodeUpdate = useCallback((nodeId: string, field: string, value: unknown) => {
        setNodes((nds) => {
            const result = updateInstances(nds, nodeId, (n) => {
                const data = { ...(n.data as Record<string, unknown>) };
                switch (field) {
                    case 'name': data.label = value; break;
                    case 'description': data.description = value; break;
                    case 'node-type': data.calmType = value; break;
                    case 'interfaces': data.interfaces = value; break;
                    case 'controls': data.controls = value; break;
                    case 'metadata': data.metadata = { ...((data.metadata as Record<string, unknown>) ?? {}), ...(value as Record<string, unknown>) }; break;
                    case 'containerRole': data.containerRole = value; break;
                }
                const updated = { ...n, data };
                if (field === 'node-type') updated.type = resolveFlowNodeType(value as string);
                if (n.id === nodeId) setSelectedNode(updated);
                return updated;
            });
            pendingNodesRef.current = result;
            return result;
        });
        setTimeout(() => emitChange(field !== 'name' && field !== 'description'), 0);
    }, [setNodes, emitChange]);

    // --- Drop from palette ---
    const handleDragOver = useCallback((e: React.DragEvent) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }, []);

    const handleDrop = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (store.readonlyMode) return;

        const standardNodeId = e.dataTransfer.getData('application/standard-node-id');
        const rawIdentity = e.dataTransfer.getData('application/standard-node-identity');
        let identity: StandardIdentity | undefined;
        if (rawIdentity) {
            try { identity = JSON.parse(rawIdentity) as StandardIdentity; } catch { /* ignore malformed drag data */ }
        }
        const behaviour = e.dataTransfer.getData('application/standard-node-behaviour');
        const nodeType = e.dataTransfer.getData('application/calm-node-type');
        const nodeLabel = e.dataTransfer.getData('application/calm-node-label');
        const isContainer = e.dataTransfer.getData('application/calm-container') === 'true';

        const position = reactFlowInstance.screenToFlowPosition({ x: e.clientX, y: e.clientY });

        if (standardNodeId && behaviour) {
            // Standard node / standard drop
            const standardNode = findStandardNode(store.standardNodes as any[], standardNodeId, identity) as any;
            if (!standardNode) return;
            const isHubSourced = !!standardNode.namespace;
            const controlsCopy = JSON.parse(JSON.stringify(standardNode.controls ?? {})) as Record<string, unknown>;

            if (behaviour === 'apply-controls-on-drop') {
                // Find the node under the drop point.
                // Try DOM-based detection first, fall back to coordinate hit-test.
                let targetId: string | null = null;
                const elements = document.elementsFromPoint(e.clientX, e.clientY);
                for (const el of elements) {
                    const nodeEl = el.closest('.react-flow__node');
                    if (nodeEl) { targetId = nodeEl.getAttribute('data-id'); break; }
                }
                // Fallback: check flow coordinates against node bounds
                if (!targetId) {
                    const flowPos = reactFlowInstance.screenToFlowPosition({ x: e.clientX, y: e.clientY });
                    for (const n of nodes) {
                        if (n.type === 'container') continue;
                        const w = n.width ?? 150;
                        const h = n.height ?? 40;
                        const absX = n.positionAbsolute?.x ?? n.position.x;
                        const absY = n.positionAbsolute?.y ?? n.position.y;
                        if (flowPos.x >= absX && flowPos.x <= absX + w
                            && flowPos.y >= absY && flowPos.y <= absY + h) {
                            targetId = n.id;
                            break;
                        }
                    }
                }
                if (targetId) {
                    setNodes((nds) => applyStandardToNode(nds, targetId!, controlsCopy));
                    setTimeout(() => emitChange(true), 0);
                    setTimeout(() => enrichAllControls(originalsOf(reactFlowInstance.getNodes()), loadGeneration.current), 0);
                }
                return;
            }

            const id = `${standardNode.nodeType}-${Date.now()}`;
            const hasCustomId = standardNode.id && /[a-zA-Z]/.test(standardNode.id);
            const newNode: Node = {
                id,
                type: resolveFlowNodeType(standardNode.nodeType),
                position,
                data: {
                    label: standardNode.name,
                    calmId: id,
                    calmType: standardNode.nodeType,
                    description: standardNode.description ?? '',
                    interfaces: [],
                    controls: controlsCopy,
                    ...(identity ? {
                        metadata: {
                            ...((standardNode.metadata as Record<string, unknown>) ?? {}),
                            [STANDARD_IDENTITY_METADATA_KEY]: identity,
                        },
                    } : {}),
                    ...(isHubSourced && hasCustomId && standardNode.sha ? { 'definition-id': `${standardNode.namespace}:standards:${standardNode.id}@${standardNode.sha}` } : {}),
                },
            };
            setNodes((nds) => [...nds, newNode]);
            // Request resolution for Hub-sourced blocks so the webview can render controls
            if (isHubSourced) {
                postMessage({
                    type: 'resolveDefinitionId',
                    nodeId: id,
                    curie: newNode.data['definition-id'] as string,
                    ...(identity ?? {}),
                });
            }
            setTimeout(() => emitChange(true), 0);
            setTimeout(() => enrichNodeControls(reactFlowInstance.getNodes(), loadGeneration.current), 0);
            return;
        }

        if (!nodeType) return;
        const id = `${nodeType.replace(/[^a-zA-Z0-9]/g, '-')}-${Date.now()}`;

        if (isContainer) {
            setNodes((nds) => [...nds, {
                id, type: 'container', position, width: 400, height: 300,
                data: { label: nodeLabel || 'Container', calmId: id, calmType: nodeType, description: '', containerRole: 'default', containmentType: 'deployed-in' },
            } as Node]);
        } else {
            setNodes((nds) => [...nds, {
                id, type: resolveFlowNodeType(nodeType), position,
                data: { label: nodeLabel || nodeType, calmId: id, calmType: nodeType, description: '', interfaces: [], metadata: {} },
            }]);
        }
        setTimeout(() => emitChange(true), 0);
    }, [nodes, setNodes, setEdges, emitChange, reactFlowInstance, store.readonlyMode, store.standardNodes, enrichAllControls, enrichNodeControls]);

    // --- Validate ---
    const handleValidate = useCallback(() => {
        const arch = flowToCalm(nodes, edges, store.documentControls);
        const issues = validateArchitecture(arch, store.resolvedRequirements);
        // Count controls actually present so the result makes it clear whether there was
        // anything to validate (a common confusion: plain node-type nodes have no controls).
        const archNodes = arch.nodes ?? [];
        let controlCount = Object.keys((arch.controls as Record<string, unknown>) ?? {}).length;
        for (const n of archNodes) {
            const c = n.controls as Record<string, unknown> | undefined;
            if (c) controlCount += Object.keys(c).length;
        }
        if (issues.length === 0) {
            issues.push({
                severity: 'info',
                message: controlCount === 0
                    ? `Valid — ${archNodes.length} node(s), but 0 controls found. Drop a standard node that defines controls (e.g. "Microservice") onto a node, then Validate.`
                    : `Valid — checked ${archNodes.length} node(s) and ${controlCount} control(s); all requirements satisfied.`,
            });
        }
        store.setValidationIssues(issues);
        store.setShowValidation(true);
        // Annotate nodes with error/warning counts so validation badges appear on them.
        setNodes(withIssueCounts(nodes, issues));
    }, [nodes, edges, store, setNodes]);

    // --- Layout ---
    const handleLayout = useCallback((direction: 'DOWN' | 'RIGHT') => {
        if (!lastEmittedJson.current) return;
        try {
            const arch = JSON.parse(lastEmittedJson.current) as CalmArchitecture;
            if (!arch?.nodes?.length) return;
            const { nodes: laid, edges: parsedEdges, copiesLimited } = parseCALMData(arch, direction);
            setNodes(laid); setEdges(parsedEdges);
            useCanvasStore.setState({ copiesLimited });
            setTimeout(() => emitChange(true), 0);
        } catch { /* */ }
    }, [setNodes, setEdges, emitChange]);

    // --- Export SVG ---
    const handleExportSvg = useCallback(async () => {
        const viewport = containerRef.current?.querySelector('.react-flow__viewport') as HTMLElement | null;
        if (!viewport) return;
        const bounds = getRectOfNodes(nodes);
        if (!bounds.width || !bounds.height) return;
        const margin = 40;
        const imageWidth = Math.ceil(bounds.width + margin * 2);
        const imageHeight = Math.ceil(bounds.height + margin * 2);
        try {
            const dataUrl = await toSvg(viewport, {
                width: imageWidth,
                height: imageHeight,
                style: {
                    width: `${imageWidth}px`,
                    height: `${imageHeight}px`,
                    transform: `translate(${margin - bounds.x}px, ${margin - bounds.y}px)`,
                },
            });
            // html-to-image returns a URI-encoded `data:image/svg+xml` URL; decode to raw SVG.
            let svgText = decodeURIComponent(dataUrl.slice(dataUrl.indexOf(',') + 1));
            // Inject a full-cover background rect at the SVG root (unaffected by the inner
            // viewport transform) so the diagram has a solid backdrop and the light node
            // labels stay legible. Using html-to-image's `backgroundColor` gets transformed
            // with the content and produces a misplaced black box.
            const bgColor = getComputedStyle(document.documentElement).getPropertyValue('--calm-bg').trim() || '#1e1e1e';
            svgText = svgText.replace(/(<svg[^>]*>)/, `$1<rect x="0" y="0" width="100%" height="100%" fill="${bgColor}"/>`);
            postMessage({ type: 'exportDiagram', format: 'svg', data: svgText });
        } catch (err) {
            console.error('SVG export failed', err);
        }
    }, [nodes]);

    // --- Issue click ---
    const handleIssueClick = useCallback((issue: { nodeId?: string; controlId?: string }) => {
        if (issue.nodeId) {
            const node = nodes.find((n) => n.id === issue.nodeId);
            if (node) {
                selectDrawing(node);
                setSelectedEdge(null);
                store.selectNode(node.id);
            }
        } else {
            // Architecture-level control — surface the architecture controls panel.
            setSelectedNode(null);
            setSelectedEdge(null);
            store.selectNode(null);
        }
        if (issue.controlId) setExpandControlKey(issue.controlId);
    }, [nodes, store, selectDrawing]);

    // --- Panel resize ---
    const handlePanelResizeStart = useCallback((e: React.MouseEvent) => {
        e.preventDefault();
        const startX = e.clientX;
        const startWidth = panelWidth;
        const onMove = (ev: MouseEvent) => setPanelWidth(Math.max(220, Math.min(500, startWidth + (startX - ev.clientX))));
        const onUp = () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
    }, [panelWidth]);

    // --- Breadcrumb ---
    const handleBreadcrumbNavigate = useCallback((index: number) => {
        // index 0 = Root (editable); index N = the Nth drilled entry.
        // Read the target before popping so we can restore its file + readonly.
        const target = index > 0 ? store.drillStack[index - 1] : undefined;
        const readonly = target?.readonly ?? false;
        loadGeneration.current++;
        if (debounceTimer.current) { clearTimeout(debounceTimer.current); debounceTimer.current = null; }
        if (positionDebounceTimer.current) { clearTimeout(positionDebounceTimer.current); positionDebounceTimer.current = null; }
        pendingNodesRef.current = null;
        undoStack.current = [];
        redoStack.current = [];
        setSelectedNode(null);
        setSelectedEdge(null);
        store.selectNode(null);
        store.selectEdge(null);
        store.setValidationIssues([]);
        store.setShowValidation(false);
        store.popDrill(index);
        store.setReadonlyMode(readonly);
        // Clear echo suppression so the returning model update gets through
        suppressFileUpdatesUntil.current = 0;
        notifyDrillUp(index, target?.filePath, readonly);
    }, [store]);

    // --- Edge update ---
    const onEdgeUpdate = useCallback((edgeId: string, field: string, value: unknown) => {
        setEdges((eds) => eds.map((e) => {
            if (e.id !== edgeId) return e;
            const data = { ...((e.data ?? {}) as Record<string, unknown>) };
            switch (field) {
                case 'calmVariant': data.calmVariant = value; break;
                case 'protocol': data.protocol = value; break;
                case 'description': data.description = value; break;
                case 'controls': data.controls = value; break;
                case 'direction': data.direction = value; break;
                case 'lineStyle': data.lineStyle = value; break;
                case 'routing': data.routing = value; break;
                case 'edgeMetadata': data.edgeMetadata = value; break;
            }
            const variant = (data.calmVariant as string) ?? 'connects';
            const STANDARD_VARIANTS = new Set(['connects', 'interacts', 'deployed-in', 'composed-of', 'options']);
            const customVariantLabel = !STANDARD_VARIANTS.has(variant) ? variant : '';
            const label = (data.protocol as string) || (data.description as string) || customVariantLabel;
            const direction = (data.direction as string) ?? 'source-to-target';
            const markerEnd = direction !== 'none'
                ? { type: MarkerType.ArrowClosed, width: 15, height: 15 }
                : undefined;
            const markerStart = direction === 'bidirectional'
                ? { type: MarkerType.ArrowClosed, width: 15, height: 15 }
                : undefined;
            const updated = { ...e, data, label, markerEnd, markerStart };
            setSelectedEdge(updated);
            return updated;
        }));
        setTimeout(() => emitChange(true), 0);
    }, [setEdges, emitChange]);

    // --- Edge reconnect (drag a wire endpoint onto a different handle to re-route) ---
    const handleEdgeReconnect = useCallback((oldEdge: Edge, newConnection: Connection) => {
        if (store.readonlyMode) return;
        setEdges((els) => updateEdge(oldEdge, newConnection, els));
        setTimeout(() => emitChange(true), 0);
    }, [setEdges, emitChange, store.readonlyMode]);

    // --- Pattern handlers ---
    const handleApplyPattern = useCallback(() => { setShowPatternPicker(true); }, []);

    const handlePatternMerge = useCallback((arch: any, patternId: string) => {
        const current = flowToCalm(nodes, edges, store.documentControls) as Record<string, unknown>;
        const currentNodes = (current.nodes as Array<Record<string, unknown>>) ?? [];
        const currentRels = (current.relationships as Array<Record<string, unknown>>) ?? [];
        const incomingNodes = (arch.nodes ?? []) as Array<Record<string, unknown>>;
        const incomingRels = (arch.relationships ?? []) as Array<Record<string, unknown>>;

        const existingNodeIds = new Set(currentNodes.map((n) => n['unique-id']));
        const existingRelIds = new Set(currentRels.map((r) => r['unique-id']));

        for (const n of incomingNodes) { if (!existingNodeIds.has(n['unique-id'])) currentNodes.push(n); }
        for (const r of incomingRels) { if (!existingRelIds.has(r['unique-id'])) currentRels.push(r); }

        current.nodes = currentNodes;
        current.relationships = currentRels;
        const metadata = (current.metadata ?? {}) as Record<string, unknown>;
        const patterns = (metadata.patterns as string[]) ?? [];
        if (!patterns.includes(patternId)) patterns.push(patternId);
        metadata.patterns = patterns;
        current.metadata = metadata;

        const json = JSON.stringify(current, null, 2);
        loadArchitecture(json);
        notifyCanvasChanged(json);
    }, [nodes, edges, store.documentControls, loadArchitecture]);

    // --- Control focused (standards panel) ---

    // --- Control picker attach ---
    const handleControlAttach = useCallback((ref: string, parsed: ParsedRequirement, identity?: ControlIdentity) => {
        const key = makeControlMapKey(ref, identity);
        const entry = buildControlEntry(ref, parsed, identity);
        if (parsed.schema) useCanvasStore.getState().setResolvedRequirement(requirementCacheKey(ref, identity), parsed);
        const target = controlPickerTarget;
        setShowControlPicker(false);
        setControlPickerTarget(null);
        if (!target) return;
        const generation = loadGeneration.current;
        if (target.type === 'node') {
            setNodes((nds) => updateInstances(nds, target.nodeId, (n) => {
                const data = n.data as Record<string, unknown>;
                const existing = (data.controls as Record<string, ControlEntry>) ?? {};
                const prev = existing[key];
                if (prev && getRequirementUrl(prev) === getRequirementUrl(entry)) return n;
                return { ...n, data: { ...data, controls: { ...existing, [key]: entry } } };
            }));
            setTimeout(() => {
                emitChange(true);
                const n = reactFlowInstance.getNodes().find((x) => x.id === target.nodeId);
                if (n) enrichNodeControls([n], generation);
            }, 0);
        } else if (target.type === 'document') {
            const existing = (useCanvasStore.getState().documentControls as Record<string, ControlEntry>) ?? {};
            const prev = existing[key];
            if (prev && getRequirementUrl(prev) === getRequirementUrl(entry)) return;
            useCanvasStore.setState({ documentControls: { ...existing, [key]: entry } });
            setTimeout(() => {
                emitChange(true);
                enrichAllControls(reactFlowInstance.getNodes(), generation);
            }, 0);
        } else if (target.type === 'standard-node-draft') {
            target.onAttach(ref, parsed, identity);
        }
    }, [controlPickerTarget, setNodes, emitChange, reactFlowInstance, enrichNodeControls, enrichAllControls]);

    const existingControlKeys = React.useMemo(() => {
        const target = controlPickerTarget;
        if (!target) return new Set<string>();
        let controls: Record<string, unknown> | undefined;
        if (target.type === 'node') {
            const node = nodes.find((n) => n.id === target.nodeId);
            controls = (node?.data as Record<string, unknown>)?.controls as Record<string, unknown> | undefined;
        } else if (target.type === 'document') {
            controls = store.documentControls as Record<string, unknown> | undefined;
        } else {
            return target.existingKeys ?? new Set<string>();
        }
        const keys = new Set(Object.keys(controls ?? {}));
        for (const ctrl of Object.values(controls ?? {})) {
            const reqs = (ctrl as Record<string, unknown>)?.requirements as Array<Record<string, unknown>> | undefined;
            const url = reqs?.[0]?.['requirement-url'];
            if (typeof url === 'string') {
                keys.add(makeControlMapKey(url, (ctrl as { hubIdentity?: ControlIdentity })?.hubIdentity));
                const parsed = parseControlCurie(url);
                if (parsed) keys.add(parsed.controlName);
            }
        }
        return keys;
    }, [controlPickerTarget, nodes, store.documentControls]);

    // --- Export as Pattern ---
    const handleExportAsPattern = useCallback(() => {
        const currentNodes = reactFlowInstance.getNodes();
        const currentEdges = reactFlowInstance.getEdges();
        const doc = flowToCalm(currentNodes, currentEdges, useCanvasStore.getState().documentControls);
        postMessage({ type: 'requestExportPattern', doc: JSON.stringify(doc) });
    }, [reactFlowInstance]);

    // --- Clear canvas ---
    const confirmClear = useCallback(() => {
        setShowClearConfirm(false);
        if (isEmptyDocument(lastEmittedJson.current)) return;
        if (lastEmittedJson.current !== null) {
            undoStack.current.push(lastEmittedJson.current);
            if (undoStack.current.length > 50) undoStack.current.shift();
            redoStack.current = [];
        }
        const emptyJson = '{}';
        loadArchitecture(emptyJson);
        notifyCanvasChanged(emptyJson);
        suppressFileUpdatesUntil.current = Date.now() + SUPPRESS_ECHO_MS;
    }, [loadArchitecture]);

    useEffect(() => {
        if (!showClearConfirm) return;
        const handleEscape = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setShowClearConfirm(false);
        };
        window.addEventListener('keydown', handleEscape);
        return () => window.removeEventListener('keydown', handleEscape);
    }, [showClearConfirm]);

    if (!initialized) {
        return <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', color: 'var(--calm-fg-muted)' }}>Loading CALM architecture...</div>;
    }

    const liveSelectedNode = resolveLiveSelectedNode(selectedNode, nodes, selectedPlace);
    const data = liveSelectedNode ? (liveSelectedNode.data as Record<string, unknown>) : null;

    return (
        <div ref={containerRef} style={{ width: '100vw', height: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--calm-bg)', fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif", color: 'var(--calm-fg)' }}>
            {/* Toolbar */}
            <div style={toolbarStyle}>
                <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--calm-fg)', marginRight: '12px', flex: '0 0 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>CALM Canvas</span>
                <div style={{ display: 'flex', gap: '2px', alignItems: 'center', flexShrink: 0 }}>
                    <button onClick={() => handleLayout('DOWN')} className="calm-toolbar-btn" title="Top-to-bottom layout">↓ Layout</button>
                    <button onClick={() => handleLayout('RIGHT')} className="calm-toolbar-btn" title="Left-to-right layout">→ Layout</button>
                    <span className="calm-toolbar-sep" />
                    <button onClick={handleValidate} className="calm-toolbar-btn calm-toolbar-btn--validate">Validate</button>
                    {!store.readonlyMode && (
                        <button onClick={handleApplyPattern} className="calm-toolbar-btn calm-toolbar-btn--apply" title="Apply a pattern to the canvas">Apply Pattern</button>
                    )}
                    <button onClick={handleExportSvg} className="calm-toolbar-btn" title="Export the canvas as an SVG">Export SVG</button>
                    {!store.readonlyMode && (
                        <ToolbarMenu items={[
                            { label: 'Import SVG', onClick: () => notifyRequestImportSvg() },
                            { label: 'Create Node', onClick: () => setShowStandardNodeCreator(true) },
                            { label: 'Create Control', onClick: () => setShowControlCreator(true) },
                            { label: 'Export as Pattern', onClick: handleExportAsPattern },
                        ]} />
                    )}
                    {!store.readonlyMode && (
                        <>
                            <span className="calm-toolbar-sep" />
                            <button
                                onClick={() => setShowClearConfirm(true)}
                                className="calm-toolbar-btn calm-toolbar-btn--danger"
                                title="Clear the whole document"
                            >
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                    <line x1="10" y1="3" x2="16" y2="17" fill="none" />
                                    <path d="M12.5 17l-1 4h11l-1-4z" fill="none" />
                                    <line x1="5" y1="1" x2="5" y2="7" fill="none" />
                                    <line x1="2" y1="4" x2="8" y2="4" fill="none" />
                                    <circle cx="1.5" cy="11" r="1" stroke="none" />
                                </svg>
                            </button>
                        </>
                    )}
                </div>
            </div>

            {/* Breadcrumb */}
            {store.drillStack.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '4px 12px', fontSize: '11px', background: 'var(--calm-bg-secondary)', borderBottom: '1px solid var(--calm-border)' }}>
                    <button onClick={() => handleBreadcrumbNavigate(0)} style={crumbStyle}>Root</button>
                    {store.drillStack.map((entry, idx) => (
                        <span key={idx} style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <span style={{ color: 'var(--calm-fg-muted)' }}>/</span>
                            <button onClick={() => handleBreadcrumbNavigate(idx + 1)} style={{ ...crumbStyle, ...(idx === store.drillStack.length - 1 ? { color: 'var(--calm-fg)', fontWeight: 600 } : {}) }}>{entry.label}</button>
                        </span>
                    ))}
                </div>
            )}

            {/* Banners */}
            {store.readonlyMode && <div style={{ background: 'var(--vscode-editorWarning-foreground, #fbbf24)', color: 'var(--calm-bg)', textAlign: 'center', padding: '4px', fontSize: '11px', fontWeight: 600 }}>Standard Node — Read Only</div>}
            {store.copiesLimited && <div role="status" style={{ background: 'var(--vscode-editorWarning-foreground, #fbbf24)', color: 'var(--calm-bg)', textAlign: 'center', padding: '4px', fontSize: '11px' }}>This diagram is too large to draw a node in each of its containers. Each node is drawn in one container only.</div>}

            {/* Main area */}
            <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
                {!store.readonlyMode && <NodePalette standardNodes={store.standardNodes as any[]} hubLoading={store.hubLoading} />}

                <div style={{ flex: 1, position: 'relative' }} onDragOver={handleDragOver} onDrop={handleDrop}>
                    <ReactFlow
                        nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
                        onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
                        onConnect={onConnect} onNodesDelete={onNodesDelete}
                        onEdgeUpdate={store.readonlyMode ? undefined : handleEdgeReconnect}
                        edgeUpdaterRadius={20}
                        onNodeClick={handleNodeClick} onNodeDoubleClick={handleNodeDoubleClick}
                        onEdgeClick={handleEdgeClick}
                        onPaneClick={handlePaneClick} onNodeDragStop={handleNodeDragStop}
                        onDragOver={handleDragOver} onDrop={handleDrop}
                        fitView minZoom={0.1} maxZoom={4} panOnDrag
                        connectionMode={'loose' as any}
                        deleteKeyCode={store.readonlyMode ? null : ['Backspace', 'Delete']}
                        selectionKeyCode="Shift"
                    >
                        <Background />
                        <Controls />
                        <MiniMap nodeClassName={minimapNodeClassName} style={{ transform: 'scale(0.8)', transformOrigin: 'bottom right' }} />
                    </ReactFlow>

                    {/* Validation Panel */}
                    {store.showValidation && (
                        <div style={validationPanelStyle}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 14px', borderBottom: '1px solid var(--calm-border)' }}>
                                <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--calm-fg)' }}>Validation Results</span>
                                <button onClick={() => store.setShowValidation(false)} style={{ border: 'none', background: 'transparent', color: 'var(--calm-fg)', cursor: 'pointer', fontSize: '16px' }}>&times;</button>
                            </div>
                            <div style={{ flex: 1, overflowY: 'auto' }}>
                                {store.validationIssues.length === 0 && <div style={{ padding: '12px 14px', color: 'var(--vscode-testing-iconPassed, #4ec9b0)', fontSize: '12px' }}>Architecture is valid</div>}
                                {store.validationIssues.map((issue, idx) => (
                                    <div key={idx} onClick={() => handleIssueClick(issue)} style={{ display: 'flex', gap: '8px', padding: '6px 14px', borderBottom: '1px solid var(--calm-border)', cursor: issue.nodeId ? 'pointer' : 'default' }}>
                                        <span style={{ color: issue.severity === 'error' ? 'var(--vscode-editorError-foreground, #f14c4c)' : issue.severity === 'warning' ? 'var(--vscode-editorWarning-foreground, #cca700)' : 'var(--vscode-testing-iconPassed, #4ec9b0)', fontSize: '12px' }}>{issue.severity === 'error' ? '⊘' : issue.severity === 'warning' ? '⚠' : '✓'}</span>
                                        <div><div style={{ fontSize: '11px', color: 'var(--calm-fg)' }}>{issue.message}</div>{issue.nodeId && <div style={{ fontSize: '10px', color: 'var(--calm-fg-muted)', fontFamily: 'monospace' }}>Node: {issue.nodeId}</div>}</div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                    {/* Collapsed properties tab */}
                    {panelCollapsed && (
                        <div onClick={() => setPanelCollapsed(false)} title="Show properties panel" role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') setPanelCollapsed(false); }} style={collapsedPanelStyle}>
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <rect x="3" y="3" width="18" height="18" rx="2" />
                                <line x1="15" y1="3" x2="15" y2="21" />
                                <polyline points="10 8 7 12 10 16" />
                            </svg>
                        </div>
                    )}
                </div>

                {/* Properties panel */}
                {!panelCollapsed && (
                    <div style={{ width: `${panelWidth}px`, minWidth: `${panelWidth}px`, display: 'flex', flexDirection: 'row', maxHeight: '100%', overflow: 'hidden' }}>
                        <div onMouseDown={handlePanelResizeStart} className="calm-resize-handle" title="Drag to resize" />
                        <div style={{ flex: 1, overflowY: 'auto', borderLeft: '1px solid var(--calm-border)', background: 'var(--calm-bg)' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', borderBottom: '1px solid var(--calm-border)' }}>
                                <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--calm-fg)' }}>PROPERTIES</span>
                                <button onClick={() => setPanelCollapsed(true)} title="Collapse panel" style={collapseToggleStyle}>›</button>
                            </div>
                            {selectedEdge && !liveSelectedNode ? (
                                <EdgeProperties edge={selectedEdge} hasReverseEdge={hasSeparateReverseEdge(selectedEdge, edges)} readonlyMode={store.readonlyMode} onEdgeUpdate={onEdgeUpdate} />
                            ) : liveSelectedNode && data ? (
                                <>
                                    <div style={{ padding: '12px' }}>
                                        <Field label="ID"><span style={{ fontFamily: 'monospace', fontSize: '11px', opacity: 0.8 }}>{data.calmId as string ?? liveSelectedNode.id}</span></Field>
                                        <Field label="Name">
                                            <input type="text" defaultValue={String(data.label ?? '')} key={`${liveSelectedNode.id}-name`}
                                                onBlur={(e) => onNodeUpdate(liveSelectedNode.id, 'name', e.target.value)} style={inputStyle} readOnly={store.readonlyMode} />
                                        </Field>
                                        <Field label="Type"><span style={{ fontSize: '12px', color: 'var(--calm-fg)' }}>{data.calmType as string ?? 'system'}</span></Field>
                                        <Field label="Description">
                                            <textarea defaultValue={String(data.description ?? '')} key={`${liveSelectedNode.id}-desc`}
                                                onBlur={(e) => onNodeUpdate(liveSelectedNode.id, 'description', e.target.value)} rows={3} style={{ ...inputStyle, resize: 'vertical', minHeight: '60px' }} readOnly={store.readonlyMode} />
                                        </Field>
                                        {liveSelectedNode.parentId && !store.readonlyMode && (
                                            <button onClick={() => unparentNode(liveSelectedNode.id)} style={unparentBtnStyle}>Remove from Container</button>
                                        )}
                                    </div>
                                    <InterfaceList
                                        interfaces={(data.interfaces as any[]) ?? []}
                                        onUpdate={(ifaces) => onNodeUpdate(liveSelectedNode.id, 'interfaces', ifaces)}
                                        readonly={store.readonlyMode}
                                    />
                                    <ControlsList
                                        controls={data.controls as any}
                                        onUpdate={(ctrls) => onNodeUpdate(liveSelectedNode.id, 'controls', ctrls)}
                                        readonly={store.readonlyMode}
                                        expandControl={expandControlKey}
                                        onBrowseControls={() => { setControlPickerTarget({ type: 'node', nodeId: liveSelectedNode.id }); setShowControlPicker(true); }}
                                    />
                                    <NodeAppearance
                                        key={`${liveSelectedNode.id}-appearance`}
                                        style={getNodeStyleOverride(data as Record<string, unknown>)}
                                        defaults={defaultNodeColours(liveSelectedNode.type)}
                                        onUpdate={(style) => {
                                            const meta = { ...((data.metadata as Record<string, unknown>) ?? {}) };
                                            if (style) {
                                                meta['standard-node-style'] = style;
                                            } else {
                                                delete meta['standard-node-style'];
                                            }
                                            onNodeUpdate(liveSelectedNode.id, 'metadata', meta);
                                        }}
                                        readonly={store.readonlyMode}
                                    />
                                    <CustomMetadata
                                        metadata={(data.metadata as Record<string, string>) ?? {}}
                                        onUpdate={(meta) => onNodeUpdate(liveSelectedNode.id, 'metadata', meta)}
                                        readonly={store.readonlyMode}
                                    />
                                </>
                            ) : (
                                <div style={{ padding: '12px' }}>
                                    <div style={{ fontSize: '10px', fontWeight: 600, textTransform: 'uppercase', color: 'var(--calm-fg-muted)', marginBottom: '8px' }}>Architecture Controls</div>
                                    <ControlsList
                                        controls={store.documentControls as any}
                                        onUpdate={(ctrls) => { useCanvasStore.setState({ documentControls: ctrls }); setTimeout(() => emitChange(true), 0); }}
                                        readonly={store.readonlyMode}
                                        expandControl={expandControlKey}
                                        onBrowseControls={() => { setControlPickerTarget({ type: 'document' }); setShowControlPicker(true); }}
                                    />
                                    {(!store.documentControls || Object.keys(store.documentControls).length === 0) && (
                                        <p style={{ fontSize: '11px', color: 'var(--calm-fg-muted)', textAlign: 'center', padding: '20px 0' }}>No architecture-level controls. Select a node or drop a standard here.</p>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </div>


            {/* Pattern Picker */}
            <PatternPicker
                visible={showPatternPicker}
                patterns={store.loadedPatterns as any[]}
                onApply={handlePatternMerge}
                onClose={() => setShowPatternPicker(false)}
            />

            {/* Standard Node Creator */}
            <StandardNodeCreator
                visible={showStandardNodeCreator}
                onClose={() => setShowStandardNodeCreator(false)}
                onSave={(json, fileName) => notifySaveStandardNode(fileName, json)}
                onRequestBrowseControls={(onAttach, existingKeys) => {
                    setControlPickerTarget({ type: 'standard-node-draft', onAttach, existingKeys });
                    setShowControlPicker(true);
                }}
            />

            {/* Control Picker */}
            <ControlPicker
                visible={showControlPicker}
                onClose={() => { setShowControlPicker(false); setControlPickerTarget(null); }}
                onAttach={handleControlAttach}
                existingControlKeys={existingControlKeys}
            />

            {/* Control Creator */}
            <ControlCreator
                visible={showControlCreator}
                onClose={() => setShowControlCreator(false)}
            />

            {/* Clear confirmation dialog */}
            {showClearConfirm && (
                <div style={clearOverlayStyle} role="dialog" aria-label="Clear architecture">
                    <div style={clearModalStyle}>
                        <div style={{ padding: '20px 24px 12px' }}>
                            <h3 style={{ margin: '0 0 8px', fontSize: '14px', fontWeight: 600, color: 'var(--calm-fg)' }}>Clear Architecture</h3>
                            <p style={{ margin: 0, fontSize: '12px', color: 'var(--calm-fg-muted)', lineHeight: 1.5 }}>
                                This clears the whole document, including the schema, name, description and metadata. You can undo with Ctrl+Z / Cmd+Z while the canvas is open.
                            </p>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', padding: '12px 24px 16px' }}>
                            <button onClick={() => setShowClearConfirm(false)} style={clearCancelBtnStyle}>Cancel</button>
                            <button onClick={confirmClear} style={clearConfirmBtnStyle}>Clear</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
    return <div style={{ marginBottom: '12px' }}><div style={{ fontSize: '10px', fontWeight: 600, textTransform: 'uppercase', color: 'var(--calm-fg-muted)', marginBottom: '4px' }}>{label}</div>{children}</div>;
}

const toolbarStyle: React.CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'flex-start', padding: '6px 12px', background: 'var(--calm-bg-secondary)', borderBottom: '1px solid var(--calm-border)', flexShrink: 0 };
const inputStyle: React.CSSProperties = { width: '100%', padding: '5px 8px', fontSize: '12px', color: 'var(--calm-fg)', background: 'var(--calm-bg-input)', border: '1px solid var(--calm-border-input)', borderRadius: '3px', outline: 'none', fontFamily: 'inherit' };
const validationPanelStyle: React.CSSProperties = { position: 'absolute', bottom: 0, left: 0, right: 0, maxHeight: '40%', display: 'flex', flexDirection: 'column', background: 'var(--calm-bg)', borderTop: '1px solid var(--calm-border-heavy)', zIndex: 100, boxShadow: '0 -2px 8px var(--vscode-widget-shadow, rgba(0, 0, 0, 0.36))' };
const collapsedPanelStyle: React.CSSProperties = { position: 'absolute', top: '8px', right: '8px', padding: '6px', color: 'var(--calm-fg)', background: 'var(--calm-bg-secondary)', border: '1px solid var(--calm-border)', borderRadius: '6px', cursor: 'pointer', zIndex: 10, display: 'flex', alignItems: 'center', justifyContent: 'center' };
const collapseToggleStyle: React.CSSProperties = { border: '1px solid var(--calm-border)', background: 'var(--calm-bg-secondary)', color: 'var(--calm-fg)', cursor: 'pointer', fontSize: '16px', lineHeight: 1, padding: '2px 8px', borderRadius: '4px', flexShrink: 0 };
const crumbStyle: React.CSSProperties = { background: 'none', border: 'none', cursor: 'pointer', color: 'var(--calm-link)', fontSize: '11px', padding: '2px 4px' };
const unparentBtnStyle: React.CSSProperties = { marginTop: '8px', padding: '4px 10px', fontSize: '11px', color: 'var(--calm-link)', background: 'none', border: '1px solid var(--calm-link)', borderRadius: '4px', cursor: 'pointer' };
const clearOverlayStyle: React.CSSProperties = { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 };
const clearModalStyle: React.CSSProperties = { width: '380px', maxWidth: '90vw', background: 'var(--calm-bg)', border: '1px solid var(--calm-border-heavy)', borderRadius: '8px', boxShadow: '0 8px 32px rgba(0,0,0,0.3)' };
const clearCancelBtnStyle: React.CSSProperties = { fontSize: '12px', padding: '6px 14px', cursor: 'pointer', background: 'var(--calm-bg-secondary)', color: 'var(--calm-fg)', border: '1px solid var(--calm-border)', borderRadius: '4px' };
const clearConfirmBtnStyle: React.CSSProperties = { fontSize: '12px', fontWeight: 600, padding: '6px 14px', cursor: 'pointer', background: 'var(--vscode-editorError-foreground, #f14c4c)', color: 'var(--vscode-button-foreground, #fff)', border: 'none', borderRadius: '4px' };

export function App() {
    return <ReactFlowProvider><CanvasApp /></ReactFlowProvider>;
}
