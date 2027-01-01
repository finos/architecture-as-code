import type { Node } from 'reactflow';
import { refuseEdit, useCanvasStore } from '../../stores/canvas-store';
import { resolveFlowNodeType } from '../../canvas/node-drop';
import { findDraggedStandardNode, standardIdentity, standardSource, STANDARD_IDENTITY_METADATA_KEY } from '../../../extension/services/standard-identity';
import type { StandardNodeDef } from '../../../core/asset-types';
import type { CanvasFeatureDropContext } from '../types';
import { isHubDefinition, isLocalDefinition } from '../../../core/definition-link';
import { parseCALMData } from '../../transforms/calm-parser';
import { newInterfaceIds } from '../../transforms/canvas-edits';
import { isObject } from '../../transforms/json-text';
import { withMetadataKey } from '../../transforms/metadata-key';
import { migrateNodeStyle } from '../../utils/standard-node-style';

/** The `standard-node-*` keys and the link of a template file are old keys. They are not part of the node. */
function withoutTemplateKeys(metadata: unknown): unknown {
    const strip = (item: unknown) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
        const { 'standard-node-behaviour': _behaviour, 'standard-node-type': _type, 'source-standard-node': _source, ...rest } = item as Record<string, unknown>;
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

    let source: ReturnType<typeof standardSource>;
    try {
        const parsed: unknown = JSON.parse(context.dataTransfer.getData('application/standard-node-source'));
        if (!isObject(parsed)) return true;
        source = parsed as ReturnType<typeof standardSource>;
    } catch {
        return true;
    }

    const standardNodes = useCanvasStore.getState().standardNodes as StandardNodeDef[];
    const standardNode = findDraggedStandardNode(standardNodes, standardNodeId, source);
    if (!standardNode) {
        refuseEdit('the dragged standard node is no longer in the palette, so drag it again');
        return true;
    }
    const identity = standardIdentity(standardNode);

    const isHubSourced = !!standardNode.namespace;
    const controlsCopy = JSON.parse(JSON.stringify(standardNode.controls ?? {})) as Record<string, unknown>;
    const position = context.screenToFlowPosition({ x: context.clientX, y: context.clientY });
    const nodeType = standardNode.nodeType ?? 'service';

    const id = `${nodeType.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${Date.now()}`;
    const hasCustomId = standardNode.id && /[a-zA-Z]/.test(standardNode.id);
    const hubDefinitionId = isHubSourced && hasCustomId && standardNode.sha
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
    const localName = !isHubSourced && isLocalDefinition(standardNode.id) ? standardNode.id : undefined;
    // A name with `:` cannot be a `definition-id`
    if (!isHubSourced && !localName) metadata = withMetadataKey(metadata, 'source-standard-node', standardNode.id);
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
            // A workspace file has no say in where the node came from. A Hub Standard cannot name a local file.
            'definition-id': localName ?? hubDefinitionId ?? (isHubSourced && isHubDefinition(data['definition-id']) ? data['definition-id'] : undefined),
        },
    };
    context.addNode(newNode);
    if (isHubDefinition(newNode.data['definition-id'])) {
        context.postMessage({
            type: 'resolveDefinitionId',
            nodeId: id,
            curie: newNode.data['definition-id'] as string,
            // The identity is of the dropped Standard, not of a `definition-id` that its node has
            ...(hubDefinitionId ? identity : {}),
        });
    }
    setTimeout(() => context.enrichNodeControls(context.getCurrentNodes()), 0);
    return true;
}