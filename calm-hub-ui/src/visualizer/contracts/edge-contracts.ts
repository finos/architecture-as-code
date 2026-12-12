import { CalmControlsSchema } from '@finos/calm-models/types';

//These types and interfaces represent edge data in the visualizer and are also used in in the edge tooltip and edge badge.

/**
 * Flow transition for an edge
 */
export interface FlowTransitionEdge {
    sequence: number;
    flowName?: string;
    description?: string;
}

/**
 * Control applied to an edge
 */
export interface EdgeControl {
    description?: string;
}

/**
 * Mitigation item for AIGF edge data
 */
export interface Mitigation {
    id?: string;
    name?: string;
}

/**
 * Risk item for AIGF edge data
 */
export interface Risk {
    id?: string;
    name?: string;
}

/**
 * Edge data from CALM relationships - all fields optional as different
 * relationship types have different data (connects, interacts, etc.)
 */
interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** An edge route from the automatic layout, in absolute coordinates, with the boxes its ends had. */
export interface EdgeRoute {
    points: { x: number; y: number }[];
    source: Box;
    target: Box;
}

export interface EdgeData {
    id: string;
    /** The relationship's CALM unique-id, used to look up its control evaluation. */
    'unique-id'?: string;
    label?: string;
    source: string;
    target: string;
    description?: string;
    protocol?: string;
    direction?: 'forward' | 'backward';
    flowTransitions?: FlowTransitionEdge[];
    controls?: CalmControlsSchema;
    /** Set by flow animation - true when this edge is in the active step. */
    flowActive?: boolean;
    /** Set by flow animation - true when this edge has already been visited. */
    flowVisited?: boolean;
    /** The automatic layout's route for the edge. The edge draws it while its ends stay where the layout put them. */
    route?: EdgeRoute;
    metadata?: {
        /** How the edge is drawn: a `straight` line, a right-angled `smoothstep`, or a `bezier` curve (default). */
        routing?: 'bezier' | 'smoothstep' | 'straight';
        aigf?: {
            'controls-applied'?: string[];
            mitigations?: (string | Mitigation)[];
            risks?: (string | Risk)[];
        };
    };
    [key: string]: unknown;
}

/**
 * Style for edge badges
 */
export interface EdgeBadgeStyle {
    background: string;
    border: string;
    iconColor: string;
}

/**
 * Props for EdgeBadge component
 */
export interface EdgeBadgeProps {
    hasFlowInfo: boolean;
    badgeStyle: EdgeBadgeStyle;
    onMouseEnter?: () => void;
    onMouseLeave?: () => void;
}

/**
 * Props for EdgeTooltip component
 */
export interface EdgeTooltipProps {
    description: string;
    protocol?: string;
    direction?: string;
    flowTransitions: FlowTransitionEdge[];
    edgeControls: Record<string, EdgeControl>;
    controlsApplied: string[];
    mitigations: (string | Mitigation)[];
    risks: (string | Risk)[];
    labelX: number;
    labelY: number;
}
