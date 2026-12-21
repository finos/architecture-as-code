import type { Edge, Node } from 'reactflow';
import type { CalmFlow } from '../../../core/types';
import type { SchemaOptions } from '../../../core/validation';
import { flowToCalm } from '../../transforms/calm-editor-transformer';
import type { ControlEntry } from '../../panels/control-metadata';
import { validateArchitecture, type ResolvedRequirements } from '../../utils/validation';
import type { ValidationIssue } from '../../stores/canvas-store';

export interface StandardNodeControls {
    id?: string;
    controls?: Record<string, unknown>;
}

interface ValidateCanvasInput extends SchemaOptions {
    nodes: Node[];
    edges: Edge[];
    documentControls: Record<string, unknown>;
    flows: CalmFlow[];
    standardNodes: StandardNodeControls[];
    resolvedRequirements?: ResolvedRequirements;
}

/** The standard node's controls, for a node that names one and has no controls of its own. */
function inheritedControls(node: Node, standardNodes: StandardNodeControls[]): Record<string, ControlEntry> | undefined {
    const data = (node.data ?? {}) as Record<string, unknown>;
    const sourceId = (data.metadata as Record<string, unknown> | undefined)?.['source-standard-node'];
    if (!sourceId || Object.keys((data.controls as object | undefined) ?? {}).length > 0) return undefined;
    return standardNodes.find((standard) => standard.id === sourceId)?.controls as Record<string, ControlEntry> | undefined;
}

/** Inherited controls are not in the document, so enrichment on load does not resolve their requirements. */
export function inheritedControlsOf(nodes: Node[], standardNodes: StandardNodeControls[]): ControlEntry[] {
    return nodes.flatMap((node) => Object.values(inheritedControls(node, standardNodes) ?? {}));
}

/** Read-only: inherited controls are used for the check and are never added to the canvas. */
export function validateCanvas({ nodes, edges, documentControls, flows, standardNodes, resolvedRequirements, patternSchema, localSchemas }: ValidateCanvasInput): ValidationIssue[] {
    const checkedNodes = nodes.map((node) => {
        const controls = inheritedControls(node, standardNodes);
        return controls ? { ...node, data: { ...(node.data as Record<string, unknown>), controls } } : node;
    });

    const architecture = flowToCalm(checkedNodes, edges, documentControls, flows);
    const architectureNodes = architecture.nodes ?? [];
    const issues = validateArchitecture(architecture, resolvedRequirements, { patternSchema, localSchemas });
    let controlCount = Object.keys((architecture.controls as Record<string, unknown>) ?? {}).length;
    for (const node of architectureNodes) {
        const controls = node.controls as Record<string, unknown> | undefined;
        if (controls) controlCount += Object.keys(controls).length;
    }

    if (issues.length === 0) {
        issues.push({
            severity: 'info',
            message: controlCount === 0
                ? `Valid — ${architectureNodes.length} node(s), but 0 controls found. Drop a standard node that defines controls (e.g. "Microservice") onto a node, then Validate.`
                : `Valid — checked ${architectureNodes.length} node(s) and ${controlCount} control(s); all requirements satisfied.`,
        });
    }

    return issues;
}
