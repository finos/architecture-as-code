import {
    CalmArchitectureSchema,
    CalmNodeSchema,
    CalmRelationshipSchema,
} from '@finos/calm-models/types';
import type { Control } from './control-contracts.js';
import type { ControlEvaluationDecorator, Decorator } from './decorator-contracts.js';
import type { DecoratorOverlay, DecoratorView } from './decorator-view-contracts.js';
import type { ReactNode } from 'react';
import { Data } from '../../model/calm.js';
import type { StoredNodePosition } from '../services/node-position-service.js';
import type { PresentationModeStore } from '../../theme/usePresentationMode.js';
import type { MotionStore } from '../../theme/useMotion.js';
import type { SnapToGridStore } from '../../theme/useSnapToGrid.js';

//These types and interfaces are used in the top-level visualizer components e.g. Drawer, Sidebar, ReactFlowVisualizer.

/**
 * Reports the current on-screen node positions upward so they can be saved as
 * the shared default layout. Called after every apply — the initial
 * parse-and-apply as well as drag-end — so a call alone does not mean the
 * layout actually changed.
 *
 * Need not be identity-stable: ArchitectureGraph holds the latest value in a
 * ref and calls through its own stable wrapper, so passing a fresh inline
 * function on every render will not re-run its parse effect or re-apply
 * positions. (Before that ref existed, an inline arrow here would have looped
 * forever — the effect calls the callback, which triggers a parent render,
 * which passes a new identity, which re-runs the effect.)
 */
export type PositionsChangeHandler = (positions: StoredNodePosition[]) => void;

/**
 * Props for Drawer component
 */
export interface DrawerProps {
    data?: Data;
    onItemSelect?: (item: SelectedItem) => void;
    /**
     * The unique-id of the selected node or relationship, which the diagram draws bold. `null` when nothing is selected.
     * Without it, the diagram keeps React Flow's own selection.
     */
    selectedElement?: string | null;
    /**
     * Every decorator of the architecture version in `data`, kept current by its owner. The overlays draw from it; they
     * are not drawn for a pattern or a dropped file.
     */
    decorators?: Decorator[];
    /** Selects a decorator view from the overlay legend, so the details panel lists its decorators. */
    onOpenView?: (view: DecoratorView) => void;
    /** Keeps the overlay legend choices. Injected for tests; see the storage note in calm-hub-ui/AGENTS.md. */
    storage?: Storage;
    /**
     * Overrides Drawer's own `${data.name}/${data.calmType}/${data.id}` viewport
     * key computation. Used by DiagramSection to key the graph off a slug's
     * *resolved numeric* architecture id instead of the raw slug, so the same
     * architecture reached via a slug route and a numeric route share one
     * localStorage scratch entry and one server layout call. Three states:
     *  - a string: the resolved key to use.
     *  - `undefined`: no opinion — Drawer falls back to its own
     *    `${data.name}/${data.calmType}/${data.id}` computation. This is the
     *    state while a slug is still resolving (never `null`
     *    then — see `useDefaultLayout`), and always the state for patterns and dropped
     *    files, which never receive an override.
     *  - `null`: an explicit "there is no stable key" — a slug that finished resolving
     *    without a match. Falling back to the slug here would silently key scratch
     *    storage and the server layout off the very identifier this override exists to
     *    replace, so `null` suppresses the fallback instead of triggering it.
     */
    viewportKeyOverride?: string | null;
    /** Server-stored default layout for an architecture. undefined = loading, null = none stored. */
    defaultLayout?: StoredNodePosition[] | null;
    /** Bumped to force a clean re-apply of positions (used by "reset to default"). */
    layoutEpoch?: number;
    onPositionsChange?: PositionsChangeHandler;
    /** Reports whether a dropped file replaces the loaded resource. Reports false on unmount. Must be identity-stable. */
    onDroppedFileChange?: (dropped: boolean) => void;
}

/**
 * Selected item from graph - raw CALM node or relationship data
 */
export type SelectedItem = {
    data: CalmNodeSchema | CalmRelationshipSchema;
} | null;

/**
 * Props for Sidebar component, the resizable panel that holds the inspector on a wide screen
 */
export interface SidebarProps {
    children: ReactNode;
    id?: string;
    /** The accessible name of the panel. */
    label: string;
    /** Hides the panel and keeps its content mounted. */
    hidden?: boolean;
    /**
     * The content on show, such as an extension, which keeps its own stored width, and the width it asks for, such as an
     * extension's `inspectorWidth`. Without a width it opens at the default width.
     */
    preferred?: { key: string; width?: number };
    /** Storage instance for persisting the panel width. Defaults to sessionStorage. Inject a fake in tests. */
    storage?: Storage;
}

/**
 * Props for ReactFlowVisualizer component
 */
export interface ReactFlowVisualizerProps {
    calmData: CalmArchitectureSchema;
    onNodeClick?: (nodeData: CalmNodeSchema) => void;
    onEdgeClick?: (edgeData: CalmRelationshipSchema) => void;
    onBackgroundClick?: () => void;
    /**
     * The unique-id of the selected node or relationship, which the diagram draws bold. `null` when nothing is selected.
     * Without it, the diagram keeps React Flow's own selection.
     */
    selectedElement?: string | null;
    /** Identifies the diagram (namespace/id) so its viewport can be remembered. */
    viewportKey?: string;
    /** Server-stored default layout for an architecture. undefined = loading, null = none stored. */
    defaultLayout?: StoredNodePosition[] | null;
    /** Bumped to force a clean re-apply of positions (used by "reset to default"). */
    layoutEpoch?: number;
    onPositionsChange?: PositionsChangeHandler;
}

/**
 * Props for ArchitectureGraph component
 */
export interface ArchitectureGraphProps {
    jsonData: CalmArchitectureSchema;
    onNodeClick?: (node: CalmNodeSchema) => void;
    onEdgeClick?: (edge: CalmRelationshipSchema) => void;
    /**
     * The unique-id of the selected node or relationship, which the diagram draws bold. `null` when nothing is selected.
     * Without it, the diagram keeps React Flow's own selection.
     */
    selectedElement?: string | null;
    /** Identifies the diagram (namespace/id) so its viewport can be remembered. */
    viewportKey?: string;
    /** Server-stored default layout for an architecture. undefined = loading, null = none stored. */
    defaultLayout?: StoredNodePosition[] | null;
    /** Bumped to force a clean re-apply of positions (used by "reset to default"). */
    layoutEpoch?: number;
    onPositionsChange?: PositionsChangeHandler;
    /**
     * The unique-ids of the containers that start folded. Without it, a container below the top level with more than
     * five children starts folded when its top-level container holds another container too.
     */
    initialFolded?: string[];
    /**
     * Always show the whole graph: fit on mount, fit again when the pane resizes, and
     * lower the desktop zoom floor so a narrow pane can contain the graph. Use it for
     * an embedded pane that sibling UI sizes, for example the flow commentary panel.
     * Do not use it where a viewport is persisted: it discards saved pan and zoom.
     */
    fitToPane?: boolean;
    /** Injected for tests; defaults to the app-wide store. */
    presentationStore?: PresentationModeStore;
    /** Injected for tests; defaults to the app-wide store. */
    motionStore?: MotionStore;
    /** Injected for tests; defaults to the app-wide store. */
    snapToGridStore?: SnapToGridStore;
    /** Where the decision overlay choice is kept for the session. Injected for tests; defaults to `sessionStorage`. */
    storage?: Storage;
    /** Where the viewer's drags and folds are kept. Injected for tests; defaults to `localStorage`. */
    layoutStorage?: Storage;
}

/**
 * Props for MetadataPanel component
 */
export interface MetadataPanelProps {
    controls: Record<string, Control>;
    adrs: string[];
    /** Control-evaluation decorators for the architecture version; listed in their own tab. */
    evaluations?: ControlEvaluationDecorator[];
    /** The built-in control-evaluation view's overlay, which colours the evaluation chips. */
    evaluationOverlay?: DecoratorOverlay;
    onNodeClick?: (nodeId: string) => void;
    onControlClick?: (controlId: string) => void;
    isCollapsed: boolean;
    onToggleCollapse: () => void;
    height: number;
    onHeightChange: (height: number) => void;
}

/**
 * Tab type for MetadataPanel
 */
export type MetadataPanelTabType = 'evaluations' | 'controls' | 'adrs';

/**
 * Props for AdrsPanel component
 */
export interface AdrsPanelProps {
    adrs: string[];
}
