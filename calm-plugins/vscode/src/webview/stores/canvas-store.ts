import type { IdProblems } from '../../core/ids';
import type { CanvasProblems } from '../../extension/types/messages';
import { protocolValues } from '../../core/calm-schemas';
import type { LocalSchema } from '../../core/local-schema';
import { CALM_SCHEMA_RELEASE } from '../../core/calm-schema-release';
import { create } from 'zustand';
import type { Node, Edge } from 'reactflow';
import type { CalmFlow } from '../../core/types';
import type { ParsedRequirement } from '../../extension/services/requirement-parser';

export interface DrillEntry {
    label: string;
    filePath: string;
    readonly?: boolean;
}

export interface CanvasState {
    nodes: Node[];
    edges: Edge[];
    selectedNodeId: string | null;
    selectedEdgeId: string | null;
    /** Null until the extension has checked the shown document. */
    problems: CanvasProblems | null;
    /** True for a read-only drill-down, or a document with ID problems. */
    readonlyMode: boolean;
    drillReadonly: boolean;
    idProblems: IdProblems | null;
    layoutDirection: 'DOWN' | 'RIGHT';
    drillStack: DrillEntry[];
    panelWidth: number;
    expandControlKey: string | null;
    documentControls: Record<string, unknown>;
    copiesLimited: boolean;
    standardNodes: unknown[];
    loadedPatterns: unknown[];
    hubLoading: boolean;
    flows: CalmFlow[];
    /** Resolved control requirements, keyed by `requirement-url`. Not written to the document. */
    resolvedRequirements: Record<string, ParsedRequirement>;
    /** The protocols of the loaded document's release. See `protocolValues`. */
    protocols: { release: string; values: string[] | undefined };
    /** What the host read to validate the loaded document. `ref` is its `$schema`. */
    schemaOptions: { ref?: unknown; patternSchema?: string; localSchemas: LocalSchema[] };
    /** Why the last canvas edit was not written. */
    rejectedEdit: string[] | null;
    /** The schema did not allow `_layout`, so the last edit was written without it. */
    layoutNotSaved: boolean;
    /** The text of the shown document. */
    documentText: string;

    // Actions
    setNodes: (nodes: Node[]) => void;
    setEdges: (edges: Edge[]) => void;
    selectNode: (id: string | null) => void;
    selectEdge: (id: string | null) => void;
    setProblems: (problems: CanvasProblems | null) => void;
    setReadonlyMode: (readonly: boolean) => void;
    setIdProblems: (problems: IdProblems | null) => void;
    setLayoutDirection: (dir: 'DOWN' | 'RIGHT') => void;
    pushDrill: (entry: DrillEntry) => void;
    popDrill: (toIndex: number) => void;
    resetDrill: () => void;
    setPanelWidth: (width: number) => void;
    setExpandControlKey: (key: string | null) => void;
    setHubLoading: (loading: boolean) => void;
    setFlows: (flows: CalmFlow[]) => void;
    setResolvedRequirement: (url: string, parsed: ParsedRequirement) => void;
}

export const useCanvasStore = create<CanvasState>((set) => ({
    nodes: [],
    edges: [],
    selectedNodeId: null,
    selectedEdgeId: null,
    problems: null,
    readonlyMode: false,
    drillReadonly: false,
    idProblems: null,
    layoutDirection: 'DOWN',
    drillStack: [],
    panelWidth: 280,
    expandControlKey: null,
    documentControls: {},
    copiesLimited: false,
    standardNodes: [],
    loadedPatterns: [],
    hubLoading: false,
    flows: [],
    resolvedRequirements: {},
    protocols: { release: CALM_SCHEMA_RELEASE, values: protocolValues(CALM_SCHEMA_RELEASE) },
    schemaOptions: { localSchemas: [] },
    rejectedEdit: null,
    layoutNotSaved: false,
    documentText: '',

    setNodes: (nodes) => set({ nodes }),
    setEdges: (edges) => set({ edges }),
    selectNode: (id) => set({ selectedNodeId: id, selectedEdgeId: null }),
    selectEdge: (id) => set({ selectedEdgeId: id, selectedNodeId: null }),
    setProblems: (problems) => set({ problems }),
    setReadonlyMode: (readonly) => set((s) => ({ drillReadonly: readonly, readonlyMode: readonly || !!s.idProblems })),
    setIdProblems: (idProblems) => set((s) => ({ idProblems, readonlyMode: s.drillReadonly || !!idProblems })),
    setLayoutDirection: (dir) => set({ layoutDirection: dir }),
    pushDrill: (entry) =>
        set((s) => ({ drillStack: [...s.drillStack, entry] })),
    popDrill: (toIndex) =>
        set((s) => ({ drillStack: s.drillStack.slice(0, toIndex) })),
    resetDrill: () => set({ drillStack: [], drillReadonly: false, idProblems: null, readonlyMode: false }),
    setPanelWidth: (width) => set({ panelWidth: width }),
    setExpandControlKey: (key) => set({ expandControlKey: key }),
    setHubLoading: (loading) => set({ hubLoading: loading }),
    setFlows: (flows) => set({ flows }),
    setResolvedRequirement: (url, parsed) =>
        set((s) => ({ resolvedRequirements: { ...s.resolvedRequirements, [url]: parsed } })),
}));

/** Tells the user why an edit was not made. */
export const refuseEdit = (reason: string) => useCanvasStore.setState({ rejectedEdit: [reason] });
