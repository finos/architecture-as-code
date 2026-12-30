import type { Node } from 'reactflow';
import { applyStandardToNode } from '../../utils/standard-drop';
import { useCanvasStore } from '../../stores/canvas-store';
import { resolveFlowNodeType } from '../../canvas/node-drop';
import { findStandardNode, STANDARD_IDENTITY_METADATA_KEY } from '../../../extension/services/standard-identity';
import type { StandardNodeDef } from '../../../core/asset-types';
import type { StandardIdentity } from '../../../extension/types/messages';
import type { CanvasFeatureDropContext } from '../types';
import { parseCALMData } from '../../transforms/calm-parser';
import { newInterfaceIds } from '../../transforms/canvas-edits';
import { isObject } from '../../transforms/json-text';
import { withMetadataKey } from '../../transforms/metadata-key';
import { migrateNodeStyle } from '../../utils/standard-node-style';

/** The `standard-node-*` keys are about the template file. They are not part of the node. */
function withoutTemplateKeys(metadata: unknown): unknown {
    const strip = (item: unknown) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
        const { 'standard-node-behaviour': _behaviour, 'standard-node-type': _type, ...rest } = item as Record<string, unknown>;
        return rest;
    };
    if (Array.isArray(metadata)) return metadata.map(strip);
    const result = strip(metadata);
    return result && typeof result === 'object' && Object.keys(result).length === 0 ? undefined : result;
}

export function handleStandardNodeDrop(context: CanvasFeatureDropContext): boolean {
    const standardNodeId = context.dataTransfer.getData('application/standard-node-id');
    // Return false for ordinary palette entries so the core drop handler can create them.
    if (!standardNodeId) return false;

    const rawIdentity = context.dataTransfer.getData('application/standard-node-identity');
    let identity: StandardIdentity | undefined;
    if (rawIdentity) {
        try {
            const parsed = JSON.parse(rawIdentity) as StandardIdentity;
            if (!parsed || typeof parsed !== 'object'
                || (parsed.hubId !== undefined && typeof parsed.hubId !== 'string')
                || (parsed.path !== undefined && typeof parsed.path !== 'string')
                || (parsed.variant !== undefined && typeof parsed.variant !== 'string')) return true;
            identity = parsed;
        } catch {
            return true;
        }
    }

    const behavior = context.dataTransfer.getData('application/standard-node-behaviour');
    const standardNodes = useCanvasStore.getState().standardNodes as StandardNodeDef[];
    const standardNode = findStandardNode(standardNodes, standardNodeId, identity);
    if (!standardNode || !behavior) return true;

    const isHubSourced = !!standardNode.namespace;
    const controlsCopy = JSON.parse(JSON.stringify(standardNode.controls ?? {})) as Record<string, unknown>;
    const position = context.screenToFlowPosition({ x: context.clientX, y: context.clientY });
    const nodeType = standardNode.nodeType ?? 'service';

    if (behavior === 'apply-controls-on-drop') {
        // Applying controls targets an existing canvas node when possible; otherwise the standard is placed normally.
        let targetId: string | null = null;
        for (const element of document.elementsFromPoint(context.clientX, context.clientY)) {
            const nodeElement = element.closest('.react-flow__node');
            if (nodeElement) {
                targetId = nodeElement.getAttribute('data-id');
                break;
            }
        }
        if (!targetId) {
            for (const node of context.nodes) {
                if (node.type === 'container') continue;
                const width = node.width ?? 150;
                const height = node.height ?? 40;
                const x = node.positionAbsolute?.x ?? node.position.x;
                const y = node.positionAbsolute?.y ?? node.position.y;
                if (position.x >= x && position.x <= x + width && position.y >= y && position.y <= y + height) {
                    targetId = node.id;
                    break;
                }
            }
        }

        if (targetId) {
            context.setNodes((nodes) => applyStandardToNode(nodes, targetId!, controlsCopy));
            setTimeout(() => context.emitChange(true), 0);
            setTimeout(context.enrichAllControls, 0);
        }
        return true;
    }

    const id = `${nodeType.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${Date.now()}`;
    const hasCustomId = standardNode.id && /[a-zA-Z]/.test(standardNode.id);
    const definitionId = isHubSourced && hasCustomId && standardNode.sha
        ? `${standardNode.namespace}:standards:${standardNode.id}@${standardNode.sha}`
        : undefined;
    // The whole node of the Standard, read as a node of a file is
    const template = {
        'node-type': nodeType,
        name: standardNode.name,
        description: standardNode.description ?? '',
        // A Hub Standard can hold any JSON
        ...(isObject(standardNode.template) ? structuredClone(standardNode.template) : {}),
        'unique-id': id,
    };
    const data = parseCALMData({ nodes: [template] }).nodes[0]!.data as Record<string, unknown>;
    const interfaces = Array.isArray(data.interfaces)
        ? newInterfaceIds(data.interfaces, id, new Set([...context.usedIds(), id]), true)
        : data.interfaces ?? [];
    let metadata = migrateNodeStyle(withoutTemplateKeys(data.metadata));
    if (!isHubSourced) metadata = withMetadataKey(metadata, 'source-standard-node', standardNode.id);
    else if (identity) metadata = withMetadataKey(metadata, STANDARD_IDENTITY_METADATA_KEY, identity);
    const newNode: Node = {
        id,
        type: resolveFlowNodeType(nodeType),
        position,
        data: {
            ...data,
            interfaces,
            controls: controlsCopy,
            metadata,
            ...(definitionId ? { 'definition-id': definitionId } : {}),
        },
    };
    context.addNode(newNode);
    if (newNode.data['definition-id']) {
        context.postMessage({
            type: 'resolveDefinitionId',
            nodeId: id,
            curie: newNode.data['definition-id'] as string,
            // The identity is of the dropped Standard, not of a `definition-id` that its node has
            ...(definitionId ? identity : {}),
        });
    }
    setTimeout(() => context.enrichNodeControls(context.getCurrentNodes()), 0);
    return true;
}