import type { Node, XYPosition } from 'reactflow';

const CORE_NODE_TYPES = new Set(['actor', 'ecosystem', 'system', 'service', 'database', 'network', 'ldap', 'webclient', 'data-asset']);

export const CALM_NODE_TYPE_MIME = 'application/calm-node-type';
export const CALM_NODE_LABEL_MIME = 'application/calm-node-label';
export const CALM_CONTAINER_MIME = 'application/calm-container';
/** Marks a drag that only adds controls. A drag shows its types before the drop, and not its data. */
export const CALM_CONTROLS_ONLY_MIME = 'application/calm-controls-only';

export interface PaletteDragPayload {
    nodeType: string;
    nodeLabel: string;
    isContainer?: boolean;
}

export interface PaletteDropInput extends PaletteDragPayload {
    position: XYPosition;
    id?: string;
}

export function resolveFlowNodeType(calmType: string): string {
    if (CORE_NODE_TYPES.has(calmType)) return calmType;
    return 'extension';
}

export function buildPaletteDragPayload({ nodeType, nodeLabel, isContainer = false }: PaletteDragPayload): Record<string, string> {
    return {
        [CALM_NODE_TYPE_MIME]: nodeType,
        [CALM_NODE_LABEL_MIME]: nodeLabel,
        [CALM_CONTAINER_MIME]: String(isContainer),
    };
}

export function createPaletteNodeFromDrop({
    nodeType,
    nodeLabel,
    isContainer = false,
    position,
    id = `${nodeType.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${Date.now()}`,
}: PaletteDropInput): Node {
    if (isContainer) {
        return {
            id,
            type: 'container',
            position,
            width: 400,
            height: 300,
            data: {
                label: nodeLabel || 'Container',
                calmId: id,
                calmType: nodeType,
                description: '',
                containerRole: 'default',
                containmentType: 'deployed-in',
            },
        } as Node;
    }

    return {
        id,
        type: resolveFlowNodeType(nodeType),
        position,
        data: {
            label: nodeLabel || nodeType,
            calmId: id,
            calmType: nodeType,
            description: '',
            interfaces: [],
            metadata: {},
        },
    };
}