import React, { useEffect, useCallback, useMemo, useRef, useState } from 'react';
import { definitionLink, isHubDefinition } from '../core/definition-link';
import { flushSync } from 'react-dom';
import ReactFlow, {
    Panel,
    ReactFlowProvider,
    Background,
    Controls,
    MiniMap,
    useNodesState,
    useEdgesState,
    useReactFlow,
    useStoreApi,
    addEdge,
    type Node,
    type Edge,
    type Connection,
    type NodeChange,
    type EdgeChange,
    type XYPosition,
} from 'reactflow';
import 'reactflow/dist/style.css';
import { useCanvasStore, refuseEdit } from './stores/canvas-store';
import {
    initBridge,
    setModelUpdateCallback,
    setPatternsLoadedCallback,
    setStandardNodesLoadedCallback,
    setHubLoadingCallback,
    setDrillResultCallback,
    setSelectElementCallback,
    setDefinitionResolvedCallback,
    setDefinitionResolutionFailedCallback,
    setControlsChangedCallback,
    setSaveRequestedCallback,
    notifySaveDocument,
    notifyDrillInto,
    notifyDrillUp,
    requestControlResolve,
} from './stores/sync-bridge';
import { postMessage } from './vscode-api';
import {
    flowToCalm,
    relayoutByPath,
    setLastParsedArch,
    applyLayoutFromMetadata,
    type CalmArchitecture,
    stripResolvedNoise,
} from './transforms/calm-editor-transformer';
import { applyCanvasEdit } from './transforms/document-edit';
import { SyncedInput, SyncedTextarea } from './panels/SyncedField';
import { refreshDocumentSchemas, whenSchemasKnown } from './stores/document-schemas';
import { ContainerHandleHoles } from './canvas/handle-holes';
import { stackForClicks } from './utils/stacking';
import { attachLines, freeAutomaticEnds } from './utils/line-ends';
import { markComposed } from './transforms/containment-membership';
import { keepSelectedNodes, keepSelectedEdges } from './transforms/keep-selection';
import { MembershipField } from './panels/MembershipField';
import { withoutUncheckedLayout } from './transforms/unchecked-layout';
import { acceptEdit } from './stores/schema-guard';
import { findIdProblems, idsIn } from '../core/ids';
import { IdField } from './panels/IdField';
import { nameRefusal } from './panels/name-refusal';
import { controlsThatLeave, idsThatLeave, removeReferences, withoutReferences, type FlowChange } from './transforms/remove-references';
import { DeleteFlowsPrompt } from './panels/DeleteFlowsPrompt';
import { renameId, renamedDrawings } from './transforms/rename-id';
import { interactsLineId } from './transforms/fallback-ids';
import { addMissingIds } from './transforms/add-ids';
import { IdProblemsBanner } from './panels/IdProblemsBanner';
import { createCanvasDocument } from './stores/canvas-document';
import { fileValue, isComplex } from './transforms/value-text';
import { withMetadataKey } from './transforms/metadata-key';
import { migrateNodeStyle, withNodeStyle, type NodeStyleOverride } from './utils/standard-node-style';
import { RejectedEditNotice } from './panels/RejectedEditNotice';
import { ProblemSummary } from './canvas/ProblemSummary';
import { parseCALMData } from './transforms/calm-parser';
import { updateInstances, pathOf, calmIdOf, withDescendants } from './transforms/node-instances';
import { resolveLiveSelectedNode } from './utils/live-selected-node';
import { deleteDrawings, unparentDrawing, pastedNode, originalsOf, usedIdsOf, asContainer } from './transforms/canvas-edits';
import { NodePalette } from './panels/NodePalette';
import { Sidebar } from './panels/Sidebar';
import { ModelPane } from './panels/ModelPane';
import { modelKey, parseModelKey, resolveModelTarget, selectedModelKeys } from './panels/model-selection';
import { buildModelTree, type ModelGroup, type ModelItem } from './panels/model-tree';
import type { ModelElement } from '../extension/types/messages';
import { EdgeProperties, type EdgeEnd } from './panels/EdgeProperties';
import { RelationshipPrompt, type PromptKind, type PromptChoice } from './panels/RelationshipPrompt';
import {
    changeType,
    combine,
    combineCandidates,
    drawn,
    interfaceIdsOf,
    isActor,
    decisionNaming,
    isSameNode,
    labelOf,
    newRelationshipId,
    reconnect,
    repointFlows,
    reverseFlows,
    usedInterfaces,
} from './transforms/relationship-type';
import { InterfaceList } from './panels/InterfaceList';
import { CustomMetadata } from './panels/CustomMetadata';
import {
    type ControlEntry,
    enrichControlWithRequirement,
    getRequirementUrl,
    needsEnrichment,
    requirementCacheKey,
} from './panels/control-metadata';
import { isControlRef, isLocalControlPath } from '../extension/services/control-curie';
import { persistedStandardIdentity } from '../extension/services/standard-identity';
import { nodeTypes } from './canvas/nodeTypes';
import { edgeTypes } from './canvas/edgeTypes';
import { minimapNodeClassName } from './canvas/minimap';
import { getAbsolutePosition, pointerOf } from './utils/containment';
import { planDrop, applyDrop, fitIn, keptInside, makeRoom, type DropPlan } from './utils/drag-drop';
import { ContainerField } from './panels/ContainerField';
import { dropMarks, type DropMarks, type DropRefusal } from './utils/drop-marks';
import { createPaletteNodeFromDrop, resolveFlowNodeType, CALM_NODE_TYPE_MIME } from './canvas/node-drop';
import { CanvasToolbar } from './features/CanvasToolbar';
import { dispatchFeatureDrop, getEnabledFeatureDefinitions, getEnabledNodeTypes, notifyRelationshipsDeleted, resolveEnabledFeatures, transformCanvasView } from './features/registry';
import type { CanvasFeatureDropContext } from './features/types';
import { CanvasFeatureSlot } from './features/CanvasFeatureSlot';
import { useFeatureRuntimeRevision } from './features/runtime-invalidation';
import { isEmptyDocument } from './utils/empty-document';
import { createPendingWrite } from './utils/pending-write';

const isEmptyObject = (value: unknown) => JSON.stringify(value) === '{}';

function isInputDOMNode(e: KeyboardEvent): boolean {
    const tag = (e.target as HTMLElement)?.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement)?.isContentEditable === true;
}

function getInitialCalmJson(): string | undefined {
    return (window as unknown as { __INITIAL_CALM_JSON__?: string }).__INITIAL_CALM_JSON__;
}

const DELETE_KEYS = ['Backspace', 'Delete'];
/** The flow nodes and lines that a delete is for */
type Picked = { nodes: Set<string>; edges: Set<string> };
/** What the change from `text` to `after` removes from the file, and why a decision refuses it. */
function removal(text: string, after: string, verb: 'deleted' | 'removed'): { gone: Set<string>; refusal?: string } {
    const gone = idsThatLeave(text, after);
    for (const id of gone) {
        const decision = decisionNaming(text, id);
        if (decision !== undefined) return { gone, refusal: `the decision "${decision}" names "${id}", so it cannot be ${verb} here` };
    }
    // A decision names a control by its name only, so any control of that name counts
    for (const { holder, name } of controlsThatLeave(JSON.parse(text), withoutReferences(JSON.parse(after), gone).document)) {
        const decision = decisionNaming(text, name, ['controls']);
        if (decision !== undefined) return { gone, refusal: `the decision "${decision}" names the control "${name}" of "${holder}", so it cannot be ${verb} here` };
    }
    return { gone };
}

/** The canvas keys do nothing while a dialog is open: they would change what is behind it. */
const dialogOpen = () => document.querySelector('[role="dialog"], [role="alertdialog"]') !== null;

function CanvasApp() {
    const containerRef = useRef<HTMLDivElement>(null);
    const store = useCanvasStore();
    useFeatureRuntimeRevision();
    const [enabledCanvasFeatures] = useState(() => resolveEnabledFeatures(
        (window as unknown as { __CALM_ENABLED_FEATURES__?: string[] }).__CALM_ENABLED_FEATURES__
    ));
    const activeNodeTypes = useMemo(
        () => getEnabledNodeTypes(enabledCanvasFeatures, nodeTypes),
        [enabledCanvasFeatures],
    );
    const reactFlowInstance = useReactFlow();
    const { deleteElements } = reactFlowInstance;
    // The view fits a new arrangement of the whole diagram, not an edit
    const fitWanted = useRef(false);
    const goingUp = useRef(false);
    useEffect(() => {
        // ReactFlow has the new nodes: its effects run before this one. A node has no width until it is
        // measured, and the measurement renders this again.
        if (!fitWanted.current || reactFlowInstance.getNodes().some((node) => !node.width)) return;
        fitWanted.current = false;
        reactFlowInstance.fitView();
    });
    const [nodes, setNodes, onNodesChangeBase] = useNodesState([]);
    const [edges, setEdges, onEdgesChangeBase] = useEdgesState([]);
    const [initialized, setInitialized] = useState(() => !!getInitialCalmJson());
    const [selectedNode, setSelectedNode] = useState<Node | null>(null);
    const [selectedEdge, setSelectedEdge] = useState<Edge | null>(null);
    // Where the selected drawing is. A load can give the drawing at that place another id, or give its id to another drawing.
    const [selectedPlace, setSelectedPlace] = useState<string | null>(null);
    /** The picked Model pane row that has nothing to select on the canvas. */
    const [highlighted, setHighlighted] = useState<ModelElement | null>(null);
    const selectDrawing = useCallback((node: Node) => {
        setSelectedNode(node);
        setSelectedPlace(pathOf(node, new Map(reactFlowInstance.getNodes().map((n) => [n.id, n]))));
    }, [reactFlowInstance]);
    const [panelWidth, setPanelWidth] = useState(280);
    const [panelCollapsed, setPanelCollapsed] = useState(false);
    const [expandControlKey, setExpandControlKey] = useState<string | null>(null);
    const [showClearConfirm, setShowClearConfirm] = useState(false);
    // The line that a question is about, as it was asked. The answer must not change another one.
    const [prompt, setPrompt] = useState<{ kind: PromptKind; edgeId: string; source: string; target: string } | null>(null);

    // Undo/redo
    const [doc] = useState(createCanvasDocument);
    // The document as the canvas builds it from the drawing of doc.text. An edit is what differs from this.
    const baseline = useRef<CalmArchitecture>({});
    const [pendingWrite] = useState(() => createPendingWrite(whenSchemasKnown));
    const syncingRef = useRef(false);
    const undoingOrRedoing = useRef(false);
    const loadGeneration = useRef(0);
    // Counts the documents that the host sends, such as after a change in the text editor
    const hostLoads = useRef(0);
    const pendingNodesRef = useRef<Node[] | null>(null);
    // React Flow calls onEdgesChange for the edges of deleted drawings, then onNodesDelete, then onNodesChange
    // with a remove change for each deleted drawing. A delete that reloads the canvas saves the file itself,
    // and the drawings it keeps must not be removed.
    const reloadPending = useRef(false);
    // The outlines of what a drop would do, and the cursor for it
    const [drop, setDrop] = useState<DropMarks | null>(null);
    const lastDrag = useRef<{ event: React.MouseEvent; dragged: Node[] } | null>(null);
    // Where the dragged nodes were, for a drop that is refused
    const dragStart = useRef(new Map<string, XYPosition>());
    // Where the pointer was when the drag started, on the canvas
    const dragFrom = useRef<XYPosition | undefined>(undefined);
    const dropRefusals = useRef(new Map<string, string | undefined>());
    // From key events only: while the canvas pans, ReactFlow sends the last mouse event again, with its old Shift state
    const shiftHeld = useRef(false);
    const keptOnDelete = useRef<Set<string> | null>(null);
    const pendingNodeDelete = useRef(false);
    // What the user is deleting. The next write removes the references to what of it leaves the file.
    const pendingRemoval = useRef(new Set<string>());
    const [deleteWarning, setDeleteWarning] = useState<{ flows: FlowChange[]; picked: Picked } | null>(null);

    // Fresh refs for nodes/edges, used while ReactFlow state updates are pending.
    const nodesRef = useRef(nodes);
    const edgesRef = useRef(edges);
    useEffect(() => {
        nodesRef.current = nodes;
        edgesRef.current = edges;
        // The canvas has drawn each pending edit, and can have moved on since
        pendingNodesRef.current = null;
    }, [nodes, edges]);

    // Copy/paste
    const clipboardNode = useRef<Node | null>(null);


    const loadArchitectureRef = useRef<((json: string) => void) | null>(null);
    /** Draws the document again as it was, without the edit that was refused. */
    const restoreDocument = useCallback(() => {
        setSelectedNode(null); setSelectedEdge(null);
        useCanvasStore.getState().selectNode(null); useCanvasStore.getState().selectEdge(null);
        loadArchitectureRef.current?.(doc.text ?? '');
    }, [doc]);

    /** As `afterWrite`, for a change that must not reach a document that the user did not choose it for. */
    const changeAfterWrite = useCallback((change: () => void) => {
        const chosenFor = hostLoads.current;
        pendingWrite.after(() => {
            if (hostLoads.current === chosenFor) change();
        });
    }, [pendingWrite]);

    /** Says later whether the canvas still shows the document that it shows now. */
    const holdDocument = useCallback(() => {
        const loads = hostLoads.current;
        const { drillStack } = useCanvasStore.getState();
        return () => loads === hostLoads.current && drillStack === useCanvasStore.getState().drillStack;
    }, []);

    // --- Core: emit change ---
    /** Writes the canvas to the file: at once, or after a pause for an edit that the user can still be making. */
    const emitChange = useCallback((immediate = false, forReload = false, delayMs = 300) => {
        if (syncingRef.current || store.readonlyMode || undoingOrRedoing.current) return;
        const write = (reload: boolean) => {
            const currentState = useCanvasStore.getState();
            if (currentState.readonlyMode) return;
            const currentNodes = pendingNodesRef.current ?? nodesRef.current;
            pendingNodesRef.current = null;
            const currentEdges = edgesRef.current;
            let arch = flowToCalm(currentNodes, currentEdges, currentState.documentControls, currentState.flows);
            if (reload) arch.metadata = withMetadataKey(arch.metadata, '_layout', relayoutByPath(arch, currentNodes));
            let json = applyCanvasEdit(doc.text ?? '', baseline.current, arch);
            const checked = withoutUncheckedLayout(doc.text, json);
            if (checked !== json) {
                json = checked;
                useCanvasStore.setState({ layoutNotSaved: true });
            }
            const gone = pendingRemoval.current.size > 0
                ? new Set([...idsThatLeave(doc.text || '{}', json)].filter((id) => pendingRemoval.current.has(id)))
                : new Set<string>();
            pendingRemoval.current.clear();
            json = removeReferences(json, gone);
            if (json === doc.text) {
                baseline.current = arch;
                return;
            }
            if (!acceptEdit(doc.text, json)) {
                // A pattern can reject `_layout`. Then write the model edit without it.
                const model = removeReferences(applyCanvasEdit(doc.text ?? '', baseline.current, {
                    ...arch,
                    metadata: baseline.current.metadata,
                }), gone);
                if (model === json || !acceptEdit(doc.text, model)) {
                    restoreDocument();
                    return;
                }
                json = model;
                useCanvasStore.setState({ layoutNotSaved: true });
                if (json === doc.text) {
                    baseline.current = arch;
                    return;
                }
            }
            doc.changeDocument(json);
            if (gone.size > 0) {
                // The canvas drops the references too, so that a later write does not put them back.
                // It is not drawn again, which would move the nodes of a file with no saved positions.
                arch = withoutReferences(arch, gone).document;
                useCanvasStore.getState().setFlows(arch.flows ?? []);
                const without = (end: unknown) => withoutReferences(
                    { relationships: [{ 'relationship-type': { connects: { source: end } } }] }, gone,
                ).document.relationships[0]!['relationship-type'].connects.source;
                setEdges((current) => current.map((e) => (e.data?.sourceEnd || e.data?.destinationEnd
                    ? { ...e, data: { ...e.data, sourceEnd: without(e.data.sourceEnd), destinationEnd: without(e.data.destinationEnd) } }
                    : e)));
            }
            baseline.current = arch;
            // The write can come after the schema reply, so the redraw follows the write and not the call
            if (reload) loadArchitectureRef.current?.(json);
        };

        if (immediate) pendingWrite.now(write, forReload);
        else pendingWrite.later(write, delayMs, forReload);
    }, [doc, pendingWrite, store.readonlyMode, restoreDocument, setEdges]);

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
        apply: (ckey: string, enrich: (c: ControlEntry) => ControlEntry) => void,
        /** The controls of the baseline, when what is resolved is not an edit. */
        unedited?: () => unknown,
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
                const controls = unedited?.() as Record<string, ControlEntry> | undefined;
                if (controls?.[ckey]) controls[ckey] = enrichControlWithRequirement(controls[ckey], result.parsed);
            }, ctrl.hubIdentity);
        }
    }, []);

    const baselineNode = useCallback(
        (nodeId: string) => (baseline.current.nodes ?? []).find((n) => n['unique-id'] === nodeId),
        [],
    );

    const enrichNodeControls = useCallback((nodeList: Node[], generation: number, onLoad = false) => {
        for (const node of nodeList) {
            const controls = (node.data as Record<string, unknown>)?.controls as Record<string, ControlEntry> | undefined;
            if (controls && Object.keys(controls).length > 0) {
                resolveAndEnrich(controls, generation, (ckey, enrich) => updateNodeControl(node.id, ckey, enrich),
                    onLoad ? () => baselineNode(node.id)?.controls : undefined);
            }
        }
    }, [resolveAndEnrich, updateNodeControl, baselineNode]);

    const enrichAllControls = useCallback((nodeList: Node[], generation: number, onLoad = false) => {
        enrichNodeControls(nodeList, generation, onLoad);
        const docControls = (useCanvasStore.getState().documentControls as Record<string, ControlEntry>) ?? {};
        resolveAndEnrich(docControls, generation, (ckey, enrich) => updateDocControl(ckey, enrich),
            onLoad ? () => baseline.current.controls : undefined);
    }, [enrichNodeControls, resolveAndEnrich, updateDocControl]);

    // --- Load architecture ---
    const loadArchitecture = useCallback((json: string) => {
        // Invalidate any in-flight setTimeout callbacks from prior interactions
        loadGeneration.current++;
        // A waiting write is of the document that this one replaces
        pendingWrite.cancel();
        pendingNodesRef.current = null;
        pendingRemoval.current.clear();

        // A blank/whitespace file means "no architecture" — clear the canvas instead of
        // keeping the previously loaded diagram (JSON.parse('') would otherwise throw and the
        // stale nodes would linger).
        if (!json || json.trim() === '') {
            setNodes([]); setEdges([]); setLastParsedArch(null);
            void refreshDocumentSchemas();
            useCanvasStore.setState({ documentControls: {}, copiesLimited: false });
            useCanvasStore.getState().setIdProblems(null);
            useCanvasStore.getState().setFlows([]);
            doc.show(json);
            baseline.current = flowToCalm([], [], {}, []);
            return;
        }
        try {
            const arch = JSON.parse(json) as CalmArchitecture;
            const idProblems = findIdProblems(arch);
            useCanvasStore.getState().setIdProblems(idProblems);
            if (!arch || !arch.nodes || arch.nodes.length === 0) {
                // Keep the document, so that the first node added does not remove its other fields
                setNodes([]); setEdges([]);
                setLastParsedArch(arch);
                void refreshDocumentSchemas();
                useCanvasStore.setState({ documentControls: (arch as Record<string, unknown>)?.controls as Record<string, unknown> ?? {}, copiesLimited: false });
                useCanvasStore.getState().setFlows(arch?.flows ?? []);
                doc.show(json);
                const { documentControls, flows } = useCanvasStore.getState();
                // A document with ID problems is read-only, and the writer takes none
                baseline.current = idProblems ? {} : flowToCalm([], [], documentControls, flows);
                return;
            }
            setLastParsedArch(arch);
            void refreshDocumentSchemas();

            const { nodes: parsedNodes, edges: parsedEdges, copiesLimited } = parseCALMData(arch);
            useCanvasStore.setState({ documentControls: (arch as Record<string, unknown>).controls as Record<string, unknown> ?? {}, copiesLimited });
            const parsedFlows = arch.flows ?? [];
            const metadata = (arch as Record<string, unknown>).metadata;
            const layoutedNodes = applyLayoutFromMetadata(parsedNodes, metadata);
            setNodes((current) => keepSelectedNodes(layoutedNodes, current));
            setEdges((current) => keepSelectedEdges(parsedEdges, current));
            useCanvasStore.getState().setFlows(parsedFlows);
            doc.show(json);
            baseline.current = idProblems
                ? {}
                : flowToCalm(layoutedNodes, parsedEdges, useCanvasStore.getState().documentControls, parsedFlows);
            // Request resolution for any nodes with definition-id references, once per CALM node:
            // the result is applied to every drawing of it
            const originals = originalsOf(layoutedNodes);
            for (const node of originals) {
                const data = node.data as Record<string, unknown>;
                const defId = data['definition-id'];
                if (isHubDefinition(defId)) {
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
            setTimeout(() => enrichAllControls(originals, generation, true), 0);
        } catch (err) {
            console.error('[CALM Canvas] Failed to load architecture:', err);
        }
    }, [doc, pendingWrite, setNodes, setEdges, enrichAllControls]);
    useEffect(() => { loadArchitectureRef.current = loadArchitecture; }, [loadArchitecture]);

    // The fields of the panel are keyed by element. An element with a new ID keeps its key, so that its
    // fields are not built again, which would drop the focus and let Backspace delete the element.
    const [keptKeys, setKeptKeys] = useState<ReadonlyMap<string, string>>(new Map());
    const panelKey = (id: string) => keptKeys.get(id) ?? id;
    const keepPanelKeys = useCallback((renamed: [string, string][]) => setKeptKeys((keys) => {
        const next = new Map(keys);
        for (const [id, newId] of renamed) {
            const key = keys.get(id) ?? id;
            next.set(newId, key);
            // Another element can take the old ID, and must not get the same key
            next.set(id, `after ${key}`);
        }
        return next;
    }), []);

    /** Gives the selection the new ID, so that it is still selected once the canvas is drawn again. */
    const renameSelection = useCallback((from: string, to: string, drawings: Map<string, string>) => {
        const node = (n: Node) => (calmIdOf(n) === from ? { ...n, data: { ...n.data, calmId: to } } : n);
        const edge = (e: Edge) => {
            if (e.data?.calmRelId !== from) return e;
            const target = nodesRef.current.find((n) => n.id === e.target);
            const id = e.data.calmVariant === 'interacts' && target ? interactsLineId(to, calmIdOf(target)) : to;
            return { ...e, id, data: { ...e.data, calmRelId: to } };
        };
        const lines = edgesRef.current.filter((e) => e.data?.calmRelId === from).map((e): [string, string] => [e.id, edge(e).id]);
        keepPanelKeys([...drawings, ...lines.filter(([id, newId]) => id !== newId)]);
        setNodes((current) => current.map(node));
        setEdges((current) => current.map(edge));
        setSelectedNode((current) => current && node(current));
        setSelectedEdge((current) => current && edge(current));
        setSelectedPlace((place) => place && JSON.stringify((JSON.parse(place) as string[]).map((id) => (id === from ? to : id))));
    }, [setNodes, setEdges, keepPanelKeys]);

    // A new unique-id changes the file in each place that has it, and the canvas is drawn from the file
    const renameElement = useCallback((from: string, to: string) => changeAfterWrite(() => {
        // Checked against the file, once it has each edit made before this one
        const ids = idsIn(JSON.parse(doc.text || '{}'));
        if (useCanvasStore.getState().readonlyMode || !ids.has(from)) return;
        const decision = decisionNaming(doc.text ?? '', from);
        const refusal = nameRefusal(to, Object.fromEntries([...ids].map((id) => [id, true])), [], 'unique-id')
            ?? (decision !== undefined ? `the decision "${decision}" names "${from}", so its unique-id cannot change here` : undefined);
        if (refusal) {
            refuseEdit(refusal);
            return;
        }
        const text = doc.text ?? '';
        const json = renameId(text, from, to);
        if (!doc.changeDocument(json, { check: true })) return;
        renameSelection(from, to, renamedDrawings(text, json));
        loadArchitecture(json);
    }), [doc, changeAfterWrite, renameSelection, loadArchitecture]);
    const idRename = store.readonlyMode ? undefined : renameElement;

    // After an edit that changes which drawings a node has, rebuild the canvas from the file,
    // so every drawing of a container shows the same members
    const emitAndReload = useCallback(() => emitChange(true, true), [emitChange]);

    /** Runs `task` once the schemas of the document are known. It does not run if the document reloads first. */
    const afterSchemas = useCallback((task: () => void) => {
        const schemas = whenSchemasKnown();
        if (!schemas) return task();
        const generation = loadGeneration.current;
        void schemas.then(() => {
            if (generation === loadGeneration.current) task();
        });
    }, []);

    // --- Bridge setup ---
    useEffect(() => {
        setModelUpdateCallback((json, source, drillLevel) => {
            if (drillLevel !== undefined) {
                // Not always the breadcrumb that the user clicked: its file can be missing, or another file opened after the click
                store.popDrill(drillLevel);
                store.setReadonlyMode(useCanvasStore.getState().drillStack[drillLevel - 1]?.readonly ?? false);
                doc.expectFile();
            }
            if (source !== 'import') {
                if (source === 'file' && doc.isEcho()) return;
                if (doc.text !== null && json === doc.text) return;
                // Undo would write an older text over the change made outside the canvas
                doc.forgetSteps();
            } else if (json !== doc.text) {
                // The host has written the file. The import is one step for undo.
                doc.addUndoStep();
            }
            if (goingUp.current || source === 'import') fitWanted.current = true;
            goingUp.current = false;
            hostLoads.current++;
            // A warning is of the file that this one replaces
            setDeleteWarning(null);
            useCanvasStore.setState({ rejectedEdit: null, layoutNotSaved: false });
            loadArchitecture(json);
            setInitialized(true);
        });
        setSaveRequestedCallback((requestId) => pendingWrite.after(() => notifySaveDocument(requestId)));
        setPatternsLoadedCallback((p) => useCanvasStore.setState({ loadedPatterns: p }));
        setHubLoadingCallback((loading) => useCanvasStore.setState({ hubLoading: loading }));
        setStandardNodesLoadedCallback((n) => useCanvasStore.setState({ standardNodes: n }));
        setDrillResultCallback((json, label, _filePath, readonly) => {
            doc.forgetSteps();
            setSelectedNode(null);
            setSelectedEdge(null);
            store.selectNode(null);
            store.selectEdge(null);
            setHighlighted(null);
            store.pushDrill({ label, filePath: _filePath, readonly });
            store.setReadonlyMode(readonly ?? false);
            setNodes([]); setEdges([]);
            fitWanted.current = true;
            loadArchitecture(json);
        });
        setDefinitionResolvedCallback((nodeId, controls) => {
            const unedited = baselineNode(nodeId);
            if (unedited && !Object.keys((unedited.controls as object | undefined) ?? {}).length
                && Object.keys(controls).length) {
                unedited.controls = stripResolvedNoise(controls);
            }
            setNodes((nds) => updateInstances(nds, nodeId, (n) => {
                const data = n.data as Record<string, unknown>;
                // Only set controls if node doesn't already have them (from saved file)
                const existingControls = data.controls as Record<string, unknown> | undefined;
                const hasExisting = existingControls && Object.keys(existingControls).length > 0;
                return { ...n, data: { ...data, controls: hasExisting ? existingControls : stripResolvedNoise(controls), _resolvedControls: controls } };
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
    /** Why an edit of the drawings cannot be made: what it removes from the file is named by a decision. */
    const refusalOf = useCallback((edit: { nodes: Node[]; edges: Edge[] }): string | undefined => {
        const { documentControls, flows } = useCanvasStore.getState();
        const text = doc.text || '{}';
        const after = applyCanvasEdit(text, baseline.current, flowToCalm(edit.nodes, edit.edges, documentControls, flows));
        return removal(text, after, 'removed').refusal;
    }, [doc]);

    // The file also has IDs that are not drawn, such as those of containment relationships
    const allUsedIds = useCallback(
        () => [...usedIdsOf(nodesRef.current, edgesRef.current), ...idsIn(JSON.parse(doc.text || '{}'))],
        [doc],
    );

    const unparentNode = useCallback((nodeId: string) => {
        const edit = unparentDrawing(nodes, edges, nodeId);
        const refusal = refusalOf(edit);
        if (refusal) {
            refuseEdit(refusal);
            return;
        }
        setNodes(edit.nodes);
        setEdges(edit.edges);
        setTimeout(() => (edit.reload ? emitAndReload() : emitChange(true)), 0);
    }, [nodes, edges, refusalOf, setNodes, setEdges, emitChange, emitAndReload]);

    // --- Undo/Redo ---
    useEffect(() => {
        const handleKeydown = (e: KeyboardEvent) => {
            if (dialogOpen()) return;
            if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey && !isInputDOMNode(e)) {
                if (useCanvasStore.getState().drillReadonly) return;
                e.preventDefault();
                pendingWrite.after(() => {
                    if (undoingOrRedoing.current) return;
                    const prev = doc.undo();
                    if (prev === null) return;
                    undoingOrRedoing.current = true;
                    loadArchitecture(prev);
                    setTimeout(() => { undoingOrRedoing.current = false; }, 100);
                });
            }
            if ((e.ctrlKey || e.metaKey) && ((e.shiftKey && e.key.toLowerCase() === 'z') || (!e.shiftKey && e.key === 'y')) && !isInputDOMNode(e)) {
                if (useCanvasStore.getState().drillReadonly) return;
                e.preventDefault();
                pendingWrite.after(() => {
                    if (undoingOrRedoing.current) return;
                    const next = doc.redo();
                    if (next === null) return;
                    undoingOrRedoing.current = true;
                    loadArchitecture(next);
                    setTimeout(() => { undoingOrRedoing.current = false; }, 100);
                });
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
                // A placeholder is no part of an ID
                const srcData = src.data as Record<string, unknown>;
                const calmType = isComplex(fileValue(srcData, 'calmType')) ? 'node' : (srcData?.calmType as string) ?? 'system';
                const newId = `${calmType.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${Date.now()}`;
                const newNode = pastedNode(src, newId, allUsedIds());
                setNodes((nds) => [...nds, newNode]);
                selectDrawing(newNode);
                store.selectNode(newId);
                setTimeout(() => emitChange(true), 0);
            }
        };
        window.addEventListener('keydown', handleKeydown);
        return () => window.removeEventListener('keydown', handleKeydown);
    }, [doc, pendingWrite, loadArchitecture, selectedNode, selectedPlace, selectDrawing, nodes, edges, setNodes, emitChange, store, unparentNode, allUsedIds]);

    // --- Node changes (position, dimension, remove) ---
    const onNodesChange = useCallback((changes: NodeChange[]) => {
        if (store.readonlyMode) {
            const safe = changes.filter((c) => c.type === 'select' || c.type === 'dimensions');
            if (safe.length > 0) onNodesChangeBase(safe);
            return;
        }
        const kept = keptOnDelete.current;
        keptOnDelete.current = null;
        const live = kept ? changes.filter((c) => c.type !== 'remove' || !kept.has(c.id)) : changes;
        onNodesChangeBase(live.map((c) => {
            // The arrow keys move a node with no drop, so a member stays in its container
            const node = c.type === 'position' && c.position && !c.dragging ? nodesRef.current.find((n) => n.id === c.id) : undefined;
            if (!node || c.type !== 'position') return c;
            return { ...c, position: keptInside({ ...node, position: c.position! }, nodesRef.current).position };
        }));

        let structural = false;
        let positionOnly = true;
        // React Flow also reports the size of each node that it measures. Only a resize by the user is an edit.
        let resized = false;
        for (const c of changes) {
            if (c.type === 'remove') structural = true;
            if (c.type === 'dimensions' && c.resizing !== undefined) resized = true;
            if (c.type !== 'position') positionOnly = false;
        }

        if (positionOnly && changes.some((c) => c.type === 'position')) {
            emitChange(false, false, 800);
            return;
        }
        if (structural) setTimeout(() => {
            if (pendingNodeDelete.current) {
                pendingNodeDelete.current = false;
                return;
            }
            if (!reloadPending.current) emitChange(true);
        }, 0);
        else if (resized) emitChange(false, false, 800);
    }, [onNodesChangeBase, emitChange, store.readonlyMode]);

    const onEdgesChange = useCallback((changes: EdgeChange[]) => {
        if (store.readonlyMode) {
            const safe = changes.filter((c) => c.type === 'select');
            if (safe.length > 0) onEdgesChangeBase(safe);
            return;
        }
        onEdgesChangeBase(changes);
        const removals = changes.filter((c) => c.type === 'remove');
        if (removals.length > 0) {
            const removedEdgeIds = new Set(removals.map(c => c.id));
            const removedEdges = edgesRef.current.filter((edge) => removedEdgeIds.has(edge.id));
            setTimeout(() => {
                if (pendingNodeDelete.current) return;
                const remainingRelIds = new Set(edgesRef.current.flatMap((edge) => {
                    const data = (edge.data ?? {}) as Record<string, unknown>;
                    return typeof data.calmRelId === 'string' ? [data.calmRelId] : [];
                }));
                const deletedRelIds = new Set<string>();
                for (const edge of removedEdges) {
                    const data = (edge.data ?? {}) as Record<string, unknown>;
                    const id = data.calmRelId;
                    if (typeof id === 'string' && !remainingRelIds.has(id)) deletedRelIds.add(id);
                }
                if (deletedRelIds.size > 0) notifyRelationshipsDeleted(enabledCanvasFeatures, deletedRelIds);
                if (!reloadPending.current) emitChange(true);
            }, 0);
        }
    }, [enabledCanvasFeatures, onEdgesChangeBase, emitChange, store.readonlyMode]);

    // --- Connect ---
    const onConnect = useCallback((connection: Connection) => {
        if (store.readonlyMode) return;
        const current = edgesRef.current;
        const id = newRelationshipId(current, doc.text ?? '');
        const actor = connection.source!;
        const variant = isActor(nodesRef.current, actor) ? 'interacts' : 'connects';
        // An actor cannot interact with itself
        if (variant === 'interacts' && isSameNode(nodesRef.current, actor, connection.target!)) return;
        // A line between the same points as one on the canvas is not a new one
        const { source, target, sourceHandle, targetHandle } = connection;
        const repeated = attachLines(nodesRef.current, current).some((e) => e.source === source && e.target === target
            && e.sourceHandle === sourceHandle && e.targetHandle === targetHandle);
        if (repeated) return;
        const edge = drawn(
            { ...connection, id, type: 'tooltip', style: { strokeWidth: 1.5 } } as Edge,
            { calmRelId: id, calmVariant: variant, description: '', direction: 'source-to-target', lineStyle: 'solid' },
        );
        setEdges((eds) => {
            const next = addEdge(edge, eds);
            const line = next.find((e) => e.id === id);
            return line ? freeAutomaticEnds(nodesRef.current, next, line) : next;
        });
        setTimeout(() => emitChange(true), 0);
        const ask = variant === 'interacts'
            ? combineCandidates(nodesRef.current, [...current, edge], id, actor, connection.target!, doc.text ?? '').length > 0
            : isActor(nodesRef.current, connection.target!);
        if (ask) setPrompt({ kind: variant === 'interacts' ? 'join' : 'offer', edgeId: id, source: actor, target: connection.target! });
    }, [doc, setEdges, emitChange, store.readonlyMode, setPrompt]);

    // --- Delete ---
    const storeApi = useStoreApi();
    /**
     * Deletes nodes and lines, after it has checked what in the file names them. `ids` are those picked at
     * the key press: the selection can move before the delete runs.
     */
    const deletePicked = useCallback((ids: Picked, confirmed: boolean) => changeAfterWrite(() => {
        setDeleteWarning(null);
        const nodes = nodesRef.current;
        const edges = edgesRef.current;
        const picked = { nodes: nodes.filter((n) => ids.nodes.has(n.id)), edges: edges.filter((e) => ids.edges.has(e.id)) };
        if (useCanvasStore.getState().readonlyMode || (!picked.nodes.length && !picked.edges.length)) return;

        // The file as it would be: the nested nodes go with their containers, as React Flow deletes them
        const drawings = withDescendants(new Set(picked.nodes.map((n) => n.id)), nodes);
        const edit = deleteDrawings(nodes, edges, nodes.filter((n) => drawings.has(n.id)));
        const lines = new Set(picked.edges.filter((e) => !drawings.has(e.source) && !drawings.has(e.target)).map((e) => e.id));
        const { documentControls, flows } = useCanvasStore.getState();
        const text = doc.text || '{}';
        const after = applyCanvasEdit(text, baseline.current,
            flowToCalm(edit.nodes, edit.edges.filter((e) => !lines.has(e.id)), documentControls, flows));
        const { gone, refusal } = removal(text, after, 'deleted');
        if (refusal) {
            refuseEdit(refusal);
            return;
        }
        const before = JSON.parse(text);
        const affected = withoutReferences(before, gone).flows;
        if (affected.length > 0 && !confirmed) {
            setDeleteWarning({ flows: affected, picked: ids });
            return;
        }
        pendingRemoval.current = gone;
        // Drawn at once, so that the writes that the delete asks for see it
        flushSync(() => deleteElements(picked));
        storeApi.setState({ nodesSelectionActive: false });
    }), [doc, changeAfterWrite, deleteElements, storeApi, setDeleteWarning]);
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const modified = e.ctrlKey || e.metaKey || e.altKey || e.shiftKey;
            if (!DELETE_KEYS.includes(e.key) || modified || e.repeat || dialogOpen()) return;
            // Not from a text field, or from the panel, which is `nokey`
            if ((e.target as Element).closest?.('input, select, textarea, [contenteditable], .nokey')) return;
            const idsOf = (items: { id: string; selected?: boolean }[]) => new Set(items.filter((i) => i.selected).map((i) => i.id));
            deletePicked({ nodes: idsOf(nodesRef.current), edges: idsOf(edgesRef.current) }, false);
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [deletePicked]);

    const onNodesDelete = useCallback((deletedNodes: Node[]) => {
        if (store.readonlyMode) return;
        const edit = deleteDrawings(nodes, edges, deletedNodes);
        const deletedIds = new Set(deletedNodes.map((n) => n.id));
        pendingNodeDelete.current = edit.reload;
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
        const removedRelIds = new Set<string>();
        const remainingRelIds = new Set(edit.edges.flatMap((edge) => {
            const data = (edge.data ?? {}) as Record<string, unknown>;
            return typeof data.calmRelId === 'string' ? [data.calmRelId] : [];
        }));
        for (const e of edgesRef.current) {
            if (deletedIds.has(e.source) || deletedIds.has(e.target)) {
                const d = (e.data ?? {}) as Record<string, unknown>;
                if (typeof d.calmRelId === 'string' && !remainingRelIds.has(d.calmRelId)) removedRelIds.add(d.calmRelId);
            }
        }
        if (removedRelIds.size > 0) notifyRelationshipsDeleted(enabledCanvasFeatures, removedRelIds);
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
    }, [enabledCanvasFeatures, nodes, edges, selectedNode, selectedPlace, setNodes, setEdges, emitChange, emitAndReload, store.readonlyMode]);

    // --- Node click (select) ---
    const handleNodeClick = useCallback((_event: React.MouseEvent, node: Node) => {
        setHighlighted(null);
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
        const definitionId = data?.['definition-id'];
        const definitionName = definitionLink(definitionId, data?.metadata)?.name;

        if (details?.['detailed-architecture'] || definitionName || isHubDefinition(definitionId) || calmType.includes(':')) {
            pendingWrite.after(() => {
                if (details?.['detailed-architecture']) {
                    notifyDrillInto(label, details['detailed-architecture'], calmType);
                } else if (definitionName) {
                    notifyDrillInto(label, `standard-nodes/${definitionName}.calm.json`, `standard-node:${definitionName}`);
                } else if (isHubDefinition(definitionId)) {
                    postMessage({ type: 'openDefinition', curie: definitionId, ...(persistedStandardIdentity(data) ?? {}) });
                } else {
                    const safeName = calmType.replace(/^standard-node:/, '');
                    notifyDrillInto(label, `standard-nodes/${safeName}.calm.json`, calmType);
                }
            });
        } else {
            // No drill target — select and focus the name field for editing
            selectDrawing(node);
            store.selectNode(node.id);
        }
    }, [pendingWrite, store, selectDrawing]);

    const handleEdgeClick = useCallback((_event: React.MouseEvent, edge: Edge) => {
        setHighlighted(null);
        setSelectedEdge(edge);
        setSelectedNode(null);
        store.selectEdge(edge.id);
    }, [store]);

    // --- Model pane ---
    const handleModelSelect = useCallback((group: ModelGroup['id'], item: ModelItem) => {
        const target = resolveModelTarget(group, item, nodes, edges);
        const nodeId = target?.kind === 'node' ? target.node.id : undefined;
        const edgeId = target?.kind === 'edge' ? target.edge.id : undefined;
        setNodes((nds) => nds.map((n) => (!!n.selected === (n.id === nodeId) ? n : { ...n, selected: n.id === nodeId })));
        setEdges((eds) => eds.map((e) => (!!e.selected === (e.id === edgeId) ? e : { ...e, selected: e.id === edgeId })));
        setHighlighted(target?.kind === 'node' || target?.kind === 'edge' ? null : { kind: group, id: item.id });

        if (target?.kind === 'node') {
            selectDrawing(target.node);
            setSelectedEdge(null);
            store.selectNode(target.node.id);
        } else {
            setSelectedNode(null);
            setSelectedEdge(target?.kind === 'edge' ? target.edge : null);
            if (target?.kind === 'edge') store.selectEdge(target.edge.id);
            else { store.selectNode(null); store.selectEdge(null); }
        }

        if (!target) return;
        const focus = target.kind === 'node' ? [target.node.id]
            : target.kind === 'edge' ? [target.edge.source, target.edge.target]
                : target.nodeIds;
        reactFlowInstance.fitView({ nodes: focus.map((id) => ({ id })), duration: 300, maxZoom: 1.2, padding: 0.3 });
    }, [nodes, edges, setNodes, setEdges, selectDrawing, store, reactFlowInstance]);

    // --- Editor cursor ---
    const activeKeyRef = useRef<string | undefined>(undefined);
    const modelSelectRef = useRef(handleModelSelect);
    useEffect(() => { modelSelectRef.current = handleModelSelect; }, [handleModelSelect]);
    useEffect(() => {
        setSelectElementCallback(({ kind, id }) => {
            // A second centre of the same element would undo a pan
            if (activeKeyRef.current === modelKey(kind, id)) return;
            const item = buildModelTree(useCanvasStore.getState().documentText)
                .find((group) => group.id === kind)?.items.find((i) => i.id === id);
            if (item) modelSelectRef.current(kind, item);
        });
    }, []);

    const handlePaneClick = useCallback(() => {
        setHighlighted(null);
        setSelectedNode(null); setSelectedEdge(null);
        store.selectNode(null); store.selectEdge(null);
    }, [store]);

    // --- Drag and drop ---
    /** The plan of a drop at the pointer, and why it is refused */
    const evaluateDrop = useCallback((event: React.MouseEvent, dragged: Node[], flip: boolean): { nodes: Node[]; plan: DropPlan; refusal?: DropRefusal } => {
        // The canvas as the drag shows it: ReactFlow can report a move before the nodes have it
        const moved = new Map(dragged.map((n) => [n.id, n.position]));
        const nodes = nodesRef.current.map((n) => (moved.has(n.id) ? { ...n, position: moved.get(n.id)! } : n));
        const pointer = pointerOf(event);
        const first = nodes.find((n) => n.id === dragged[0]?.id);
        const point = pointer ? reactFlowInstance.screenToFlowPosition(pointer)
            : first ? getAbsolutePosition(first, nodes) : { x: 0, y: 0 };
        const plan = planDrop([...moved.keys()], point, nodes, flip, dragFrom.current);
        if (plan.cycle) return { nodes, plan, refusal: { kind: 'cycle', reason: 'a container cannot go into itself or into one of its members' } };
        if (plan.leaving.length === 0) return { nodes, plan };
        // Asked for each move of the pointer, so each answer is kept for the drag
        const key = JSON.stringify([plan.leaving, plan.target?.id]);
        if (!dropRefusals.current.has(key)) dropRefusals.current.set(key, refusalOf(applyDrop(plan, nodes, edgesRef.current)));
        const reason = dropRefusals.current.get(key);
        return { nodes, plan, refusal: reason ? { kind: 'decision', reason } : undefined };
    }, [reactFlowInstance, refusalOf]);

    const showDrop = useCallback((event: React.MouseEvent, dragged: Node[], flip: boolean) => {
        if (store.readonlyMode) return;
        const { nodes, plan, refusal } = evaluateDrop(event, dragged, flip);
        setDrop(dropMarks(plan, refusal, nodes));
    }, [evaluateDrop, store.readonlyMode]);

    const startDrag = useCallback((event: React.MouseEvent, dragged: Node[]) => {
        const pointer = pointerOf(event);
        dragFrom.current = pointer && reactFlowInstance.screenToFlowPosition(pointer);
        dragStart.current = new Map(dragged.map((n) => [n.id, { ...n.position }]));
        dropRefusals.current.clear();
    }, [reactFlowInstance]);

    const moveDrag = useCallback((event: React.MouseEvent, dragged: Node[]) => {
        lastDrag.current = { event, dragged };
        showDrop(event, dragged, shiftHeld.current);
    }, [showDrop]);

    // The cursor follows Shift while the pointer is still
    useEffect(() => {
        const setShift = (held: boolean) => {
            shiftHeld.current = held;
            if (lastDrag.current) showDrop(lastDrag.current.event, lastDrag.current.dragged, held);
        };
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Shift') setShift(e.type === 'keydown'); };
        // A key that is released while the window is not focused sends no keyup
        const onBlur = () => setShift(false);
        window.addEventListener('keydown', onKey);
        window.addEventListener('keyup', onKey);
        window.addEventListener('blur', onBlur);
        return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKey); window.removeEventListener('blur', onBlur); };
    }, [showDrop]);

    const stopDrag = useCallback((event: React.MouseEvent, dragged: Node[]) => {
        lastDrag.current = null;
        setDrop(null);
        if (store.readonlyMode) return;
        // ReactFlow also reports a click as a drag. A click changes nothing.
        const unmoved = dragged.every((n) => {
            const from = dragStart.current.get(n.id);
            return from && from.x === n.position.x && from.y === n.position.y;
        });
        if (unmoved) return;
        const { nodes, plan, refusal } = evaluateDrop(event, dragged, shiftHeld.current);
        if (refusal) {
            refuseEdit(refusal.reason);
            setNodes((nds) => nds.map((n) => (dragStart.current.has(n.id) ? { ...n, position: dragStart.current.get(n.id)! } : n)));
            return;
        }
        const edit = applyDrop(plan, nodes, edgesRef.current);
        setNodes(edit.nodes);
        setEdges(edit.edges);
        // A new member of a container with several drawings is drawn in each after a rebuild
        emitChange(false, edit.reload, 0);
    }, [evaluateDrop, setNodes, setEdges, emitChange, store.readonlyMode]);

    // --- Node update (from properties panel) ---
    const onNodeUpdate = useCallback((nodeId: string, field: string, value: unknown) => {
        // Applied at once, so that the next edit builds on this one
        flushSync(() => setNodes((nds) => {
            const result = updateInstances(nds, nodeId, (n) => {
                const data = { ...(n.data as Record<string, unknown>) };
                switch (field) {
                    case 'name': data.label = value; break;
                    case 'description': data.description = value; break;
                    case 'node-type': data.calmType = value; break;
                    case 'interfaces': {
                        const idsOf = (list: unknown) => (Array.isArray(list) ? list : []).map((i) => i?.['unique-id'] as string);
                        const kept = new Set(idsOf(value));
                        for (const id of idsOf(data.interfaces)) if (!kept.has(id)) pendingRemoval.current.add(id);
                        data.interfaces = value;
                        break;
                    }
                    case 'controls': data.controls = value; break;
                    // The panel gives the whole value: a merge would restore a deleted field
                    case 'metadata': data.metadata = isEmptyObject(value) ? undefined : migrateNodeStyle(value); break;
                    case 'appearance': data.metadata = withNodeStyle(data.metadata, value as NodeStyleOverride | undefined); break;
                    case 'containerRole': data.containerRole = value; break;
                    case 'membership': data.membershipChoice = { ...(data.membershipChoice as object), ...(value as object) }; break;
                }
                const updated = field === 'container' ? asContainer(n, value as boolean) : { ...n, data };
                if (field === 'node-type') updated.type = resolveFlowNodeType(value as string);
                // A delayed edit can be for an element that is no longer chosen
                if (n.id === nodeId) setSelectedNode((current) => (current?.id === nodeId ? updated : current));
                return updated;
            });
            // A new container can be larger than the one that holds it
            const drawn = field === 'container' ? makeRoom(nds, fitIn(result, result.filter((n) => calmIdOf(n) === nodeId || n.id === nodeId).map((n) => n.id))) : result;
            pendingNodesRef.current = drawn;
            return drawn;
        }));
        // These choices can change the drawing. Other fields can be typed, so their write waits.
        const immediate = field === 'membership' || field === 'containerRole' || field === 'node-type' || field === 'container';
        setTimeout(() => emitChange(immediate), 0);
    }, [setNodes, emitChange]);

    // Expose capabilities, not feature IDs, so core composition stays independent of bundled modules.
    const liveSelectedNode = resolveLiveSelectedNode(selectedNode, nodes, selectedPlace);
    const liveSelectedEdge = selectedEdge ? edges.find((e) => e.id === selectedEdge.id) ?? null : null;
    const featureRuntime = {
        readonlyMode: store.readonlyMode,
        nodes,
        edges,
        selectedNode: liveSelectedNode,
        selectedKey: liveSelectedNode ? panelKey(liveSelectedNode.id) : undefined,
        selectedEdge: liveSelectedEdge,
        expandControlKey,
        containerRef,
        setSelectedNode,
        setSelectedEdge,
        setExpandControlKey,
        setNodes,
        setEdges,
        updateNode: onNodeUpdate,
        getCurrentNodes: () => nodesRef.current,
        getCurrentEdges: () => edgesRef.current,
        enrichNodeControls: (nodeList: Node[]) => enrichNodeControls(nodeList, loadGeneration.current),
        enrichAllControls: () => enrichAllControls(reactFlowInstance.getNodes(), loadGeneration.current),
        emitChange,
        afterWrite: pendingWrite.after,
        afterSchemas,
        holdDocument,
        postMessage: (message: unknown) => postMessage(message as any),
        changeDocument: (json: string) => {
            if (!doc.changeDocument(json, { check: true })) return;
            fitWanted.current = true;
            loadArchitecture(json);
        },
        documentText: () => doc.text ?? '',
        editedDocument: (architecture: unknown) => {
            const edited = applyCanvasEdit(doc.text ?? '', baseline.current, architecture);
            const checked = withoutUncheckedLayout(doc.text, edited);
            if (checked !== edited) useCanvasStore.setState({ layoutNotSaved: true });
            return checked;
        },
    };

    // --- Drop from palette ---
    /** The plan for a new node that is dropped at `point`: the same rule as for a drag on the canvas */
    const planNewNode = useCallback((node: Node, point: XYPosition, flip: boolean) => {
        const nodes = [...nodesRef.current, node];
        return { nodes, plan: planDrop([node.id], point, nodes, flip) };
    }, []);

    const handleDragOver = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const { types } = e.dataTransfer;
        if (store.readonlyMode || !types.includes(CALM_NODE_TYPE_MIME)) return;
        const point = reactFlowInstance.screenToFlowPosition({ x: e.clientX, y: e.clientY });
        const placeholder: Node = { id: '', position: point, data: {} };
        const { nodes, plan } = planNewNode(placeholder, point, e.shiftKey);
        const next = dropMarks(plan, undefined, nodes);
        // The event repeats while the pointer is still
        setDrop((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
    }, [planNewNode, reactFlowInstance, store.readonlyMode]);

    const handleDragLeave = useCallback((e: React.DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as globalThis.Node | null)) setDrop(null);
    }, []);
    // A drag that is cancelled has no drop
    useEffect(() => {
        const clear = () => setDrop(null);
        window.addEventListener('dragend', clear);
        return () => window.removeEventListener('dragend', clear);
    }, []);

    const handleDrop = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setDrop(null);
        if (store.readonlyMode) return;

        const point = reactFlowInstance.screenToFlowPosition({ x: e.clientX, y: e.clientY });
        const flip = e.shiftKey;
        const addNode = (node: Node) => {
            const { nodes: withNode, plan } = planNewNode(node, point, flip);
            const edit = applyDrop(plan, withNode, edgesRef.current);
            setNodes(edit.nodes);
            setTimeout(() => emitChange(true, edit.reload), 0);
        };

        const dropContext: CanvasFeatureDropContext = {
            readonlyMode: store.readonlyMode,
            nodes,
            edges,
            usedIds: allUsedIds,
            setNodes,
            addNode,
            setEdges,
            getCurrentNodes: () => nodesRef.current,
            enrichNodeControls: (nodeList) => enrichNodeControls(nodeList, loadGeneration.current),
            emitChange,
            postMessage: (message) => postMessage(message as any),
            clientX: e.clientX,
            clientY: e.clientY,
            screenToFlowPosition: (position) => reactFlowInstance.screenToFlowPosition(position),
            dataTransfer: e.dataTransfer,
        };
        if (dispatchFeatureDrop(enabledCanvasFeatures, dropContext)) return;

        const nodeType = e.dataTransfer.getData('application/calm-node-type');
        const nodeLabel = e.dataTransfer.getData('application/calm-node-label');
        const isContainer = e.dataTransfer.getData('application/calm-container') === 'true';
        if (!nodeType) return;
        addNode(createPaletteNodeFromDrop({ nodeType, nodeLabel, isContainer, position: point }));
    }, [allUsedIds, edges, enabledCanvasFeatures, emitChange, enrichNodeControls, nodes, planNewNode, reactFlowInstance, setEdges, setNodes, store.readonlyMode]);

    // --- Layout ---
    const handleLayout = useCallback((direction: 'DOWN' | 'RIGHT') => changeAfterWrite(() => {
        if (!doc.text) return;
        try {
            const arch = JSON.parse(doc.text) as CalmArchitecture;
            if (!arch?.nodes?.length) return;
            // The new drawing is written from the document that it is read from
            setLastParsedArch(arch);
            const { nodes: laid, edges: parsedEdges, copiesLimited } = parseCALMData(arch, direction);
            fitWanted.current = true;
            setNodes((current) => keepSelectedNodes(laid, current));
            setEdges((current) => keepSelectedEdges(parsedEdges, current));
            useCanvasStore.setState({ copiesLimited });
            useCanvasStore.getState().setFlows(arch.flows ?? []);
            setTimeout(() => emitChange(true), 0);
        } catch { /* */ }
    }), [doc, changeAfterWrite, setNodes, setEdges, emitChange]);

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
        // The last crumb is the document that is shown
        if (index === store.drillStack.length) return;
        // Read the target before popping so we can restore its file + readonly.
        const target = index > 0 ? store.drillStack[index - 1] : undefined;
        const readonly = target?.readonly ?? false;
        pendingWrite.after(() => {
            loadGeneration.current++;
            pendingNodesRef.current = null;
            doc.forgetSteps();
            setSelectedNode(null);
            setSelectedEdge(null);
            store.selectNode(null);
            store.selectEdge(null);
            setHighlighted(null);
            store.popDrill(index);
            setNodes([]); setEdges([]);
            // The next document must be drawn, also when its text is the same as this one's
            doc.show(null);
            store.setReadonlyMode(readonly);
            // Clear echo suppression so the returning model update gets through
            doc.expectFile();
            goingUp.current = true;
            notifyDrillUp(index);
        });
    }, [doc, pendingWrite, store, setNodes, setEdges]);

    // --- Edge update ---
    /** What a change of the line to `interacts`, or a join with a relationship, has to ask about. */
    const promptFor = (kind: PromptKind, edgeId: string) => {
        const edge = edges.find((e) => e.id === edgeId);
        if (!edge) return null;
        const canSwap = kind !== 'join' && !isActor(nodes, edge.source) && isActor(nodes, edge.target);
        const candidates = (swap: boolean) => {
            const relId = (edge.data?.calmRelId as string | undefined) ?? edge.id;
            if (decisionNaming(store.documentText, relId) !== undefined) return [];
            return combineCandidates(nodes, edges, edgeId,
                swap ? edge.target : edge.source, swap ? edge.source : edge.target, store.documentText);
        };
        return {
            actor: canSwap ? labelOf(nodes, edge.target) : undefined,
            sourceInterfaces: kind === 'change' ? usedInterfaces(nodes, edge, 'source') : [],
            destinationInterfaces: kind === 'change' ? usedInterfaces(nodes, edge, 'destination') : [],
            candidates,
        };
    };

    const applyType = useCallback((edgeId: string, type: string | undefined, { swap, joinRelId }: PromptChoice) => {
        const before = edgesRef.current;
        const line = before.find((e) => e.id === edgeId);
        if (!line) return;
        const relId = (line.data?.calmRelId as string | undefined) ?? line.id;
        let next = type
            ? changeType(before, edgeId, type, { newId: newRelationshipId(before, doc.text ?? ''), swap })
            : before;
        if (joinRelId) next = combine(next, edgeId, joinRelId);
        const { flows, setFlows } = useCanvasStore.getState();
        let changed = swap ? reverseFlows(flows, relId) : flows;
        if (joinRelId && !next.some((e) => e.data?.calmRelId === relId)) changed = repointFlows(changed, relId, joinRelId);
        if (changed.some((flow, i) => flow !== flows[i])) setFlows(changed);
        flushSync(() => setEdges(next));
        setSelectedEdge((current) => (current?.id === edgeId ? next.find((e) => e.id === edgeId) ?? null : current));
        setTimeout(() => emitChange(true), 0);
    }, [doc, setEdges, emitChange]);

    const onEdgeUpdate = useCallback((edgeId: string, field: string, value: unknown) => {
        if (field === 'calmVariant') {
            const edge = edgesRef.current.find((e) => e.id === edgeId);
            if (!edge) return;
            const current = nodesRef.current;
            if (value === 'interacts' && isSameNode(current, edge.source, edge.target)) return;
            const ask = value === 'interacts' && (
                usedInterfaces(current, edge, 'source').length > 0
                || usedInterfaces(current, edge, 'destination').length > 0
                || (!isActor(current, edge.source) && isActor(current, edge.target))
                || combineCandidates(current, edgesRef.current, edgeId, edge.source, edge.target, doc.text ?? '').length > 0);
            if (ask) setPrompt({ kind: 'change', edgeId, source: edge.source, target: edge.target });
            else applyType(edgeId, value as string, { swap: false });
            return;
        }
        // Applied at once, so that the next edit builds on this one
        flushSync(() => setEdges((eds) => {
            // An `interacts` relationship has a line to each target, and is written from one of them,
            // so an edit goes to all of them.
            const chosen = eds.find((e) => e.id === edgeId)?.data as Record<string, unknown> | undefined;
            const sharedId = chosen?.calmVariant === 'interacts' ? chosen.calmRelId : undefined;
            return eds.map((e) => {
                const sibling = sharedId !== undefined && e.data?.calmVariant === 'interacts' && e.data.calmRelId === sharedId;
                if (e.id !== edgeId && !sibling) return e;
                const data = { ...((e.data ?? {}) as Record<string, unknown>) };
                switch (field) {
                    // Clearing the field removes the protocol. Any other value, as read from the file, stays.
                    case 'protocol': data.protocol = value === '' ? undefined : value; break;
                    case 'description': data.description = value; break;
                    case 'controls': data.controls = value; break;
                    case 'direction': data.direction = value; break;
                    case 'lineStyle': data.lineStyle = value; break;
                    case 'routing': data.routing = value; break;
                    case 'edgeMetadata': data.edgeMetadata = value; break;
                    case 'sourceEnd': data.sourceEnd = value; break;
                    case 'destinationEnd': data.destinationEnd = value; break;
                }
                const updated = drawn(e, data);
                if (e.id === edgeId) setSelectedEdge((current) => (current?.id === edgeId ? updated : current));
                return updated;
            });
        }));
        // These fields can be typed, so their write waits
        const typed = field === 'description' || field === 'protocol' || field === 'controls' || field === 'edgeMetadata';
        setTimeout(() => emitChange(!typed), 0);
    }, [doc, setEdges, emitChange, applyType, setPrompt]);

    // --- Edge reconnect (drag a wire endpoint onto a different handle to re-route) ---
    const handleEdgeReconnect = useCallback((oldEdge: Edge, newConnection: Connection) => {
        if (store.readonlyMode) return;
        setEdges((els) => reconnect(nodesRef.current, els, oldEdge, newConnection));
        setTimeout(() => emitChange(true), 0);
    }, [setEdges, emitChange, store.readonlyMode]);

    const edgeEnds: EdgeEnd[] = liveSelectedEdge
        ? (['source', 'destination'] as const).map((end) => {
            const flowId = end === 'source' ? liveSelectedEdge.source : liveSelectedEdge.target;
            const drawing = nodes.find((n) => n.id === flowId);
            return {
                end,
                node: (drawing?.data?.calmId as string | undefined) ?? flowId,
                available: interfaceIdsOf(nodes, flowId),
                used: usedInterfaces(nodes, liveSelectedEdge, end),
            };
        })
        : [];
    const promptLine = prompt && edges.find((e) => e.id === prompt.edgeId);
    const stale = prompt && (store.readonlyMode || promptLine?.source !== prompt.source || promptLine.target !== prompt.target);
    if (stale) setPrompt(null);
    const openPrompt = prompt && !stale ? promptFor(prompt.kind, prompt.edgeId) : null;

    const canvasView = transformCanvasView(enabledCanvasFeatures, { nodes, edges });
    // The node that a dragged node would go into is outlined, with the type of the membership
    // A selection on the canvas replaces the highlight
    const canvasKeys = selectedModelKeys(nodes, edges);
    const activeHighlight = canvasKeys.length ? null : highlighted;
    const active = activeHighlight
        ?? (canvasKeys[0] ? parseModelKey(canvasKeys[0]) : undefined);
    const activeKey = active && modelKey(active.kind, active.id);
    // Shows the selection in the editor
    useEffect(() => {
        if (activeKeyRef.current === activeKey) return;
        activeKeyRef.current = activeKey;
        postMessage({ type: 'revealElement', element: activeKey ? parseModelKey(activeKey) : undefined });
    }, [activeKey]);
    // Read from the current document, which can change what a flow or relationship joins
    const highlight = useMemo(() => {
        if (!activeHighlight) return null;
        const item = buildModelTree(store.documentText)
            .find((group) => group.id === activeHighlight.kind)?.items.find((i) => i.id === activeHighlight.id);
        const target = item && resolveModelTarget(activeHighlight.kind, item, nodes, edges);
        return target?.kind === 'highlight' ? target : null;
    }, [activeHighlight, store.documentText, nodes, edges]);
    const displayNodes = useMemo(() => markComposed(canvasView.nodes).map((n) => {
        const extra = [
            drop?.marks[n.id] ?? '',
            highlight?.nodeIds.includes(n.id) ? 'calm-highlight' : '',
        ].filter(Boolean);
        return extra.length ? { ...n, className: [n.className, ...extra].filter(Boolean).join(' ') } : n;
    }), [canvasView.nodes, drop, highlight]);
    const displayEdges = useMemo(() => (highlight
        ? canvasView.edges.map((e) => (highlight.edgeIds.includes(e.id) ? { ...e, className: 'calm-highlight' } : e))
        : canvasView.edges), [canvasView.edges, highlight]);
    const stacked = useMemo(() => stackForClicks(displayNodes, attachLines(displayNodes, displayEdges)), [displayNodes, displayEdges]);

    // --- Add IDs ---
    const addIds = useCallback(() => changeAfterWrite(() => {
        if (!doc.text) return;
        const json = addMissingIds(doc.text);
        if (json !== doc.text && doc.changeDocument(json, { check: true })) loadArchitecture(json);
    }), [doc, changeAfterWrite, loadArchitecture]);

    // --- Clear canvas ---
    const confirmClear = useCallback(() => {
        setShowClearConfirm(false);
        changeAfterWrite(() => {
            // The file can have become read-only while the dialog was open
            if (useCanvasStore.getState().readonlyMode || isEmptyDocument(doc.text)) return;
            const emptyJson = '{}';
            doc.changeDocument(emptyJson);
            loadArchitecture(emptyJson);
        });
    }, [doc, changeAfterWrite, loadArchitecture, setShowClearConfirm]);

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

    const data = liveSelectedNode ? (liveSelectedNode.data as Record<string, unknown>) : null;

    return (
        <div ref={containerRef} style={{ width: '100vw', height: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--calm-bg)', fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif", color: 'var(--calm-fg)' }}>
            {/* Toolbar */}
            <div style={toolbarStyle}>
                <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--calm-fg)', marginRight: '12px', flex: '0 0 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>CALM Canvas</span>
                <div style={{ display: 'flex', gap: '2px', alignItems: 'center', flexShrink: 0 }}>
                    <button onClick={() => handleLayout('DOWN')} className="fid-toolbar-btn" title="Top-to-bottom layout">↓ Layout</button>
                    <button onClick={() => handleLayout('RIGHT')} className="fid-toolbar-btn" title="Left-to-right layout">→ Layout</button>
                    <span className="fid-toolbar-sep" />
                    <CanvasToolbar
                        enabledFeatures={enabledCanvasFeatures}
                        state={{ readonlyMode: store.readonlyMode }}
                        runtime={featureRuntime}
                    />
                    {!store.readonlyMode && (
                        <>
                            <span className="fid-toolbar-sep" />
                            <button
                                onClick={() => setShowClearConfirm(true)}
                                className="fid-toolbar-btn fid-toolbar-btn--danger"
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
            <IdProblemsBanner onAddIds={addIds} />
            {store.drillReadonly && <div style={{ background: 'var(--vscode-editorWarning-foreground, #fbbf24)', color: 'var(--calm-bg)', textAlign: 'center', padding: '4px', fontSize: '11px', fontWeight: 600 }}>Standard Node — Read Only</div>}
            {store.copiesLimited && <div role="status" style={{ background: 'var(--vscode-editorWarning-foreground, #fbbf24)', color: 'var(--calm-bg)', textAlign: 'center', padding: '4px', fontSize: '11px' }}>This diagram is too large to draw a node in each of its containers. Each node is drawn in one container only.</div>}

            <RejectedEditNotice />

            {/* Main area */}
            <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
                <Sidebar panes={[{
                    id: 'model',
                    title: 'Model',
                    content: (
                        <ModelPane
                            documentText={store.documentText}
                            selected={activeHighlight ? [modelKey(activeHighlight.kind, activeHighlight.id)] : canvasKeys}
                            onSelect={handleModelSelect}
                        />
                    ),
                }, ...(store.readonlyMode ? [] : [{
                    id: 'components',
                    title: 'Components',
                    content: (
                        <NodePalette renderFeatureContent={(paletteSearchQuery) => (
                            <CanvasFeatureSlot
                                slot="palette"
                                definitions={getEnabledFeatureDefinitions(enabledCanvasFeatures)}
                                enabledFeatures={enabledCanvasFeatures}
                                runtime={{ ...featureRuntime, paletteSearchQuery }}
                            />
                        )} />
                    ),
                }])]} />

                <div style={{ flex: 1, position: 'relative', display: 'flex', flexDirection: 'column' }} onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop}>
                    <CanvasFeatureSlot
                        slot="canvas"
                        definitions={getEnabledFeatureDefinitions(enabledCanvasFeatures)}
                        enabledFeatures={enabledCanvasFeatures}
                        runtime={featureRuntime}
                    >
                        <ReactFlow
                            nodes={stacked.nodes} edges={stacked.edges} elevateNodesOnSelect={false} nodeTypes={activeNodeTypes} edgeTypes={edgeTypes}
                            onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
                            onConnect={onConnect} onNodesDelete={onNodesDelete}
                            onEdgeUpdate={store.readonlyMode ? undefined : handleEdgeReconnect}
                            edgeUpdaterRadius={20}
                            onNodeClick={handleNodeClick} onNodeDoubleClick={handleNodeDoubleClick}
                            onEdgeClick={handleEdgeClick}
                            onPaneClick={handlePaneClick}
                            onNodeDragStart={(event, _, dragged) => startDrag(event, dragged)}
                            onNodeDrag={(event, _, dragged) => moveDrag(event, dragged)}
                            onNodeDragStop={(event, _, dragged) => stopDrag(event, dragged)}
                            onSelectionDragStart={startDrag}
                            onSelectionDrag={moveDrag} onSelectionDragStop={stopDrag}
                            className={drop?.cursor ? `calm-drop-${drop.cursor}` : undefined}
                            onDragOver={handleDragOver} onDrop={handleDrop}
                            fitView minZoom={0.1} maxZoom={4} panOnDrag
                            connectionMode={'loose' as any}
                            // The canvas deletes: see `deletePicked`
                            deleteKeyCode={null}
                            selectionKeyCode="Shift"
                        >
                            <Background />
                            <ContainerHandleHoles />
                            <Controls />
                            <Panel position="top-right"><ProblemSummary /></Panel>
                            <MiniMap nodeClassName={minimapNodeClassName} style={{ transform: 'scale(0.8)', transformOrigin: 'bottom right' }} />
                        </ReactFlow>
                    </CanvasFeatureSlot>

                    {/* Validation Panel */}
                    <CanvasFeatureSlot
                        slot="overlay"
                        definitions={getEnabledFeatureDefinitions(enabledCanvasFeatures)}
                        enabledFeatures={enabledCanvasFeatures}
                        runtime={featureRuntime}
                    />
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
                        <div onMouseDown={handlePanelResizeStart} className="fid-resize-handle" title="Drag to resize" />
                        {/* `nokey`: Delete and Backspace on a panel button are not for the canvas */}
                        <div className="nokey" style={{ flex: 1, overflowY: 'auto', borderLeft: '1px solid var(--calm-border)', background: 'var(--calm-bg)' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', borderBottom: '1px solid var(--calm-border)' }}>
                                <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--calm-fg)' }}>PROPERTIES</span>
                                <button onClick={() => setPanelCollapsed(true)} title="Collapse panel" style={collapseToggleStyle}>›</button>
                            </div>
                            {liveSelectedEdge && !liveSelectedNode ? (
                                <>
                                <EdgeProperties edge={liveSelectedEdge} readonlyMode={store.readonlyMode} onEdgeUpdate={onEdgeUpdate}
                                    sourceIsActor={isActor(nodes, liveSelectedEdge.source)} ends={edgeEnds} idRename={idRename}
                                    elementKey={panelKey(liveSelectedEdge.id)}
                                    selfLine={isSameNode(nodes, liveSelectedEdge.source, liveSelectedEdge.target)} />
                                <CanvasFeatureSlot
                                    slot="properties"
                                    definitions={getEnabledFeatureDefinitions(enabledCanvasFeatures)}
                                    enabledFeatures={enabledCanvasFeatures}
                                    runtime={featureRuntime}
                                />
                                </>
                            ) : liveSelectedNode && data ? (
                                <>
                                    <div style={{ padding: '12px' }}>
                                        <Field label="ID">
                                            <IdField key={`${panelKey(liveSelectedNode.id)}-id`} style={{ ...inputStyle, fontFamily: 'monospace' }}
                                                id={data.calmId as string ?? liveSelectedNode.id} rename={idRename} readOnly={store.readonlyMode} />
                                        </Field>
                                        <Field label="Name">
                                            <SyncedInput type="text" value={fileValue(data, 'label') ?? ''} key={`${panelKey(liveSelectedNode.id)}-name`}
                                                onBlur={(e) => onNodeUpdate(liveSelectedNode.id, 'name', e.target.value)} style={inputStyle} readOnly={store.readonlyMode} />
                                        </Field>
                                        <Field label="Type"><span style={{ fontSize: '12px', color: 'var(--calm-fg)' }}>{data.calmType as string ?? 'system'}</span></Field>
                                        <Field label="Description">
                                            <SyncedTextarea value={fileValue(data, 'description') ?? ''} key={`${panelKey(liveSelectedNode.id)}-desc`}
                                                onBlur={(e) => onNodeUpdate(liveSelectedNode.id, 'description', e.target.value)} rows={3} style={{ ...inputStyle, resize: 'vertical', minHeight: '60px' }} readOnly={store.readonlyMode} />
                                        </Field>
                                        <MembershipField
                                            node={liveSelectedNode}
                                            nodes={nodes}
                                            readonly={store.readonlyMode}
                                            onChange={(choice) => onNodeUpdate(liveSelectedNode.id, 'membership', choice)}
                                        />
                                        {liveSelectedNode.parentId && !store.readonlyMode && (
                                            <button onClick={() => unparentNode(liveSelectedNode.id)} style={unparentBtnStyle}>Remove from Container</button>
                                        )}
                                    </div>
                                    <InterfaceList
                                        // Siblings need different keys, or React leaves the old one in the panel
                                        key={`interfaces-${panelKey(liveSelectedNode.id)}`}
                                        interfaces={(data.interfaces as any[]) ?? []}
                                        onUpdate={(ifaces) => onNodeUpdate(liveSelectedNode.id, 'interfaces', ifaces)}
                                        readonly={store.readonlyMode}
                                        idRename={idRename}
                                    />
                                    <ContainerField
                                        node={liveSelectedNode}
                                        nodes={nodes}
                                        readonly={store.readonlyMode}
                                        onChange={(container) => onNodeUpdate(liveSelectedNode.id, 'container', container)}
                                    />
                                    <CanvasFeatureSlot
                                        slot="properties"
                                        definitions={getEnabledFeatureDefinitions(enabledCanvasFeatures)}
                                        enabledFeatures={enabledCanvasFeatures}
                                        runtime={featureRuntime}
                                    />
                                    <CustomMetadata
                                        // The row order of one element is not that of another
                                        key={`metadata-${panelKey(liveSelectedNode.id)}`}
                                        metadata={data.metadata}
                                        onUpdate={(meta) => onNodeUpdate(liveSelectedNode.id, 'metadata', meta)}
                                        readonly={store.readonlyMode}
                                    />
                                </>
                            ) : (
                                <div style={{ padding: '12px' }}>
                                    <CanvasFeatureSlot
                                        slot="properties"
                                        definitions={getEnabledFeatureDefinitions(enabledCanvasFeatures)}
                                        enabledFeatures={enabledCanvasFeatures}
                                        runtime={featureRuntime}
                                    />
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </div>


            {/* Pattern Picker */}
            <CanvasFeatureSlot
                slot="modal"
                definitions={getEnabledFeatureDefinitions(enabledCanvasFeatures)}
                enabledFeatures={enabledCanvasFeatures}
                runtime={featureRuntime}
            />

            {/* Clear confirmation dialog */}
            {prompt && openPrompt && (
                <RelationshipPrompt
                    key={`${prompt.kind} ${prompt.edgeId}`}
                    kind={prompt.kind}
                    {...openPrompt}
                    onCancel={() => setPrompt(null)}
                    onConfirm={(choice) => {
                        setPrompt(null);
                        applyType(prompt.edgeId, prompt.kind === 'join' ? undefined : 'interacts', choice);
                    }}
                />
            )}

            {deleteWarning && (
                <DeleteFlowsPrompt flows={deleteWarning.flows} onCancel={() => setDeleteWarning(null)} onConfirm={() => deletePicked(deleteWarning.picked, true)} />
            )}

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
const inputStyle: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '5px 8px', fontSize: '12px', color: 'var(--calm-fg)', background: 'var(--calm-bg-input)', border: '1px solid var(--calm-border-input)', borderRadius: '3px', outline: 'none', fontFamily: 'inherit' };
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
