import { Node, Edge } from '@xyflow/react';
import {
    getLayoutedElements,
    createTopLevelLayout,
    calculateChildBounds,
    sortContainersDeepestFirst,
    sortNodesParentsBeforeChildren,
} from './layoutUtils';
import { createEdge } from './edgeFactory';
import { GRAPH_LAYOUT } from './constants';
import { THEME } from '../theme';
import type { CalmNodeSchema, CalmRelationshipSchema } from '@finos/calm-models/types';
import { toSidebarEdgeData, toSidebarNodeData } from './patternClickHandlers.js';

/**
 * Result of parsing pattern data into ReactFlow elements
 */
export interface ParsedPatternData {
    nodes: Node[];
    edges: Edge[];
    /** Set when parsing threw, so a broken pattern is not mistaken for an empty one. */
    failed?: true;
}

/** A loosely-typed JSON Schema object for pattern traversal */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type SchemaObject = Record<string, any>;

// ---- Schema traversal helpers ----

/**
 * A pattern may declare its nodes and relationships directly, or inside an allOf branch.
 */
function findDeclarations(pattern: SchemaObject, key: string, member: string): SchemaObject | undefined {
    if (pattern['properties']?.[key]?.[member]) {
        return pattern['properties'][key];
    }
    if (Array.isArray(pattern['allOf'])) {
        for (const schema of pattern['allOf']) {
            if (schema['properties']?.[key]?.[member]) {
                return schema['properties'][key];
            }
        }
    }
    return undefined;
}

/** The `prefixItems` of `nodes` or `relationships` that the diagram reads. A form's node chooser reads them too. */
export function getPrefixItems(pattern: SchemaObject, key: string): SchemaObject[] {
    return findDeclarations(pattern, key, 'prefixItems')?.['prefixItems'] ?? [];
}

function getItems(pattern: SchemaObject, key: string): SchemaObject | undefined {
    return findDeclarations(pattern, key, 'items')?.['items'];
}

interface Choice {
    groupType: 'oneOf' | 'anyOf';
    alternatives: SchemaObject[];
}

function readChoice(schema: SchemaObject | undefined): Choice | undefined {
    if (Array.isArray(schema?.['oneOf'])) {
        return { groupType: 'oneOf', alternatives: schema['oneOf'] };
    }
    if (Array.isArray(schema?.['anyOf'])) {
        return { groupType: 'anyOf', alternatives: schema['anyOf'] };
    }
    return undefined;
}

/**
 * Reads a value from a schema property, handling `const` wrappers.
 */
function readSchemaValue(obj: SchemaObject | undefined, key: string): string | undefined {
    const prop = obj?.['properties']?.[key];
    if (!prop) return undefined;
    if (prop['const'] !== undefined) return String(prop['const']);
    return undefined;
}

// These generic definitions do not name an interface type. From CALM 1.3, an interface can refer only to them.
const GENERIC_INTERFACE_DEFINITIONS = new Set(['interface-type', 'interface-definition']);

/**
 * Extracts interfaces from a pattern node's schema item.
 * Reads prefixItems and extracts unique-id and $ref type for each interface.
 */
function extractInterfaces(item: SchemaObject): SchemaObject[] | undefined {
    const interfacesProp = item['properties']?.['interfaces'];
    if (!interfacesProp) return undefined;

    const prefixItems: SchemaObject[] = interfacesProp['prefixItems'] || [];
    if (prefixItems.length === 0) return undefined;

    return prefixItems.map((iface: SchemaObject) => {
        const uniqueId = iface['properties']?.['unique-id']?.['const'];
        const ref = iface['$ref'] as string | undefined;
        // Extract the interface type from the $ref (e.g., "url-interface" from ".../defs/url-interface")
        const definition = ref?.split('/').pop();
        const interfaceType = definition && !GENERIC_INTERFACE_DEFINITIONS.has(definition) ? definition : undefined;
        return {
            'unique-id': uniqueId || '',
            ...(interfaceType && { type: interfaceType }),
        };
    });
}

/**
 * Extracts controls from a pattern item's JSON Schema by walking the schema
 * and pulling `const` values to produce architecture-like instance data.
 *
 * Pattern controls schema:
 *   { "$ref": "...", "properties": { "security": { "properties": { "description": { "const": "..." }, "requirements": { "prefixItems": [...] } } } } }
 *
 * Extracted result (matches CalmControlsSchema):
 *   { "security": { "description": "...", "requirements": [{ "requirement-url": "...", "config-url": "..." }] } }
 */
function extractPatternControls(item: SchemaObject): SchemaObject | undefined {
    const controlsSchema = item['properties']?.['controls'];
    if (!controlsSchema) return undefined;

    const controlProperties: SchemaObject | undefined = controlsSchema['properties'];
    if (!controlProperties) return undefined;

    const result: SchemaObject = {};

    for (const [controlId, controlSchema] of Object.entries(controlProperties)) {
        if (controlId.startsWith('$')) continue; // skip $ref etc.
        const props = (controlSchema as SchemaObject)?.['properties'];
        if (!props) continue;

        const description = props['description']?.['const'] as string | undefined;
        const requirementsSchema = props['requirements'];
        const prefixItems: SchemaObject[] = requirementsSchema?.['prefixItems'] || [];

        const requirements = prefixItems.map((reqItem: SchemaObject) => {
            const reqProps = reqItem['properties'] || {};
            const req: SchemaObject = {};
            for (const [key, val] of Object.entries(reqProps)) {
                if ((val as SchemaObject)?.['const'] !== undefined) {
                    req[key] = (val as SchemaObject)['const'];
                }
            }
            return req;
        }).filter((req: SchemaObject) => Object.keys(req).length > 0);

        if (description || requirements.length > 0) {
            result[controlId] = {
                ...(description && { description }),
                requirements,
            };
        }
    }

    return Object.keys(result).length > 0 ? result : undefined;
}

// ---- Node extraction ----

function extractPatternDetails(item: SchemaObject): { 'detailed-architecture': string } | undefined {
    const detailsSchema = item['properties']?.['details'];
    if (!detailsSchema) return undefined;
    const detailedArch = detailsSchema['properties']?.['detailed-architecture']?.['const'];
    if (!detailedArch) return undefined;
    return { 'detailed-architecture': String(detailedArch) };
}

interface ExtractedNode {
    uniqueId: string;
    name: string;
    nodeType: string;
    description: string;
    interfaces?: SchemaObject[];
    controls?: SchemaObject;
    details?: { 'detailed-architecture': string };
    decisionGroupId?: string;
}

function extractNodeFromSchemaItem(item: SchemaObject): ExtractedNode | null {
    const uniqueId = readSchemaValue(item, 'unique-id');
    if (!uniqueId) return null;
    return {
        uniqueId,
        name: readSchemaValue(item, 'name') || uniqueId,
        nodeType: readSchemaValue(item, 'node-type') || 'service',
        description: readSchemaValue(item, 'description') || '',
        interfaces: extractInterfaces(item),
        controls: extractPatternControls(item),
        details: extractPatternDetails(item),
    };
}

const NODE_ITEMS_GROUP = 'node-decision-items';
const RELATIONSHIP_ITEMS_GROUP = 'rel-decision-items';

interface DecisionGroup {
    groupId: string;
    groupType: 'oneOf' | 'anyOf';
    nodeIds: string[];
}

function extractNodesFromPattern(pattern: SchemaObject): { nodes: ExtractedNode[]; decisionGroups: DecisionGroup[] } {
    const nodes: ExtractedNode[] = [];
    const decisionGroups: DecisionGroup[] = [];

    function addChoice(groupId: string, choice: Choice): void {
        const groupNodeIds: string[] = [];

        choice.alternatives.forEach((alt: SchemaObject) => {
            const node = extractNodeFromSchemaItem(alt);
            if (node) {
                node.decisionGroupId = groupId;
                nodes.push(node);
                groupNodeIds.push(node.uniqueId);
            }
        });

        if (groupNodeIds.length > 0) {
            decisionGroups.push({ groupId, groupType: choice.groupType, nodeIds: groupNodeIds });
        }
    }

    getPrefixItems(pattern, 'nodes').forEach((item: SchemaObject, index: number) => {
        const choice = readChoice(item);
        if (choice) {
            addChoice(`node-decision-${index}`, choice);
            return;
        }

        const node = extractNodeFromSchemaItem(item);
        if (node) {
            nodes.push(node);
        }
    });

    const catalogue = readChoice(getItems(pattern, 'nodes'));
    if (catalogue) {
        addChoice(NODE_ITEMS_GROUP, catalogue);
    }

    return { nodes, decisionGroups };
}

// ---- Relationship extraction ----

interface ExtractedRelationship {
    uniqueId: string;
    description: string;
    protocol?: string;
    type: 'connects' | 'interacts' | 'deployed-in' | 'composed-of';
    relationshipTypeConst?: SchemaObject;
    sourceNode?: string;
    destinationNode?: string;
    actor?: string;
    targetNodes?: string[];
    container?: string;
    containedNodes?: string[];
    controls?: SchemaObject;
    decisionGroupId?: string;
}

interface OptionsMetadata {
    prompt: string;
    optionType: 'oneOf' | 'anyOf';
    choices: { description: string; nodes: string[]; relationships: string[] }[];
}

function extractRelTypeFromConst(relTypeConst: SchemaObject): Omit<ExtractedRelationship, 'uniqueId' | 'description' | 'protocol' | 'decisionGroupId'> | null {
    if (relTypeConst['connects']) {
        return {
            type: 'connects',
            sourceNode: relTypeConst['connects']['source']?.['node'],
            destinationNode: relTypeConst['connects']['destination']?.['node'],
        };
    }
    if (relTypeConst['interacts']) {
        return {
            type: 'interacts',
            actor: relTypeConst['interacts']['actor'],
            targetNodes: relTypeConst['interacts']['nodes'],
        };
    }
    if (relTypeConst['deployed-in']) {
        return {
            type: 'deployed-in',
            container: relTypeConst['deployed-in']['container'],
            containedNodes: relTypeConst['deployed-in']['nodes'],
        };
    }
    if (relTypeConst['composed-of']) {
        return {
            type: 'composed-of',
            container: relTypeConst['composed-of']['container'],
            containedNodes: relTypeConst['composed-of']['nodes'],
        };
    }
    return null;
}

function extractConstValue(schema: SchemaObject): unknown {
    if (schema['const'] !== undefined) return schema['const'];
    if (Array.isArray(schema['prefixItems'])) {
        return schema['prefixItems'].map((item: SchemaObject) => extractConstValue(item));
    }
    if (schema['properties'] && typeof schema['properties'] === 'object') {
        const value: SchemaObject = {};
        for (const [key, property] of Object.entries(schema['properties'])) {
            const propertyValue = extractConstValue(property as SchemaObject);
            if (propertyValue !== undefined) value[key] = propertyValue;
        }
        return Object.keys(value).length > 0 ? value : undefined;
    }
    return undefined;
}

function isOptionsRelationship(item: SchemaObject): boolean {
    return item['properties']?.['relationship-type']?.['properties']?.['options'] !== undefined;
}

function extractSingleRelationship(item: SchemaObject): ExtractedRelationship | null {
    const uniqueId = readSchemaValue(item, 'unique-id');
    if (!uniqueId) return null;

    const description = readSchemaValue(item, 'description') || '';
    const protocol = readSchemaValue(item, 'protocol');
    const controls = extractPatternControls(item);

    // Relationship types may be literal values or schemas constrained by nested consts.
    const relationshipType = item['properties']?.['relationship-type'];
    const relTypeConst = relationshipType?.['const'] ??
        (relationshipType?.['properties'] ? extractConstValue(relationshipType) : undefined);
    if (relTypeConst) {
        const relInfo = extractRelTypeFromConst(relTypeConst);
        if (relInfo) {
            return { uniqueId, description, protocol, controls, relationshipTypeConst: relTypeConst, ...relInfo };
        }
    }

    return null;
}

function extractOptionsMetadata(item: SchemaObject): OptionsMetadata | null {
    const prompt = readSchemaValue(item, 'description') || 'Decision';

    const optionsPrefixItems: SchemaObject[] =
        item['properties']?.['relationship-type']?.['properties']?.['options']?.['prefixItems'] || [];

    for (const prefixItem of optionsPrefixItems) {
        const hasOneOf = Array.isArray(prefixItem['oneOf']);
        const hasAnyOf = Array.isArray(prefixItem['anyOf']);

        if (hasOneOf || hasAnyOf) {
            const optionType: 'oneOf' | 'anyOf' = hasOneOf ? 'oneOf' : 'anyOf';
            const alternatives: SchemaObject[] = hasOneOf ? prefixItem['oneOf'] : prefixItem['anyOf'];

            const choices = alternatives
                .map((alt: SchemaObject) => {
                    const desc = readSchemaValue(alt, 'description') || '';
                    const nodesProp = alt['properties']?.['nodes']?.['const'];
                    const relsProp = alt['properties']?.['relationships']?.['const'];
                    return {
                        description: desc,
                        nodes: Array.isArray(nodesProp) ? nodesProp : [],
                        relationships: Array.isArray(relsProp) ? relsProp : [],
                    };
                })
                .filter((c) => c.description);

            if (choices.length > 0) {
                return { prompt, optionType, choices };
            }
        }
    }
    return null;
}

function extractRelationshipsFromPattern(pattern: SchemaObject): {
    relationships: ExtractedRelationship[];
    optionsMetadata: OptionsMetadata[];
} {
    const prefixItems = getPrefixItems(pattern, 'relationships');
    const relationships: ExtractedRelationship[] = [];
    const optionsMetadata: OptionsMetadata[] = [];

    function addAlternatives(groupId: string, choice: Choice): void {
        choice.alternatives.forEach((alt: SchemaObject) => {
            const rel = extractSingleRelationship(alt);
            if (rel) {
                rel.decisionGroupId = groupId;
                relationships.push(rel);
            }
        });
    }

    prefixItems.forEach((item: SchemaObject, index: number) => {
        // Check for options relationship first
        if (isOptionsRelationship(item)) {
            const meta = extractOptionsMetadata(item);
            if (meta) {
                optionsMetadata.push(meta);
            }
            return;
        }

        const choice = readChoice(item);
        if (choice) {
            addAlternatives(`rel-decision-${index}`, choice);
            return;
        }

        // Regular relationship
        const rel = extractSingleRelationship(item);
        if (rel) {
            relationships.push(rel);
        }
    });

    // A decision is always positional, so items is read for relationships but never for decisions.
    const catalogue = readChoice(getItems(pattern, 'relationships'));
    if (catalogue) {
        addAlternatives(RELATIONSHIP_ITEMS_GROUP, catalogue);
    }

    return { relationships, optionsMetadata };
}

// ---- ReactFlow conversion ----

// Build CALM-style node data for the graph and sidebar
function buildNodeData(node: ExtractedNode): Record<string, unknown> {
    const data: Record<string, unknown> = {
        // label is read by CustomNode for display
        label: node.name,
        // CALM schema fields
        'unique-id': node.uniqueId,
        'node-type': node.nodeType,
        name: node.name,
        description: node.description,
    };
    if (node.interfaces) data['interfaces'] = node.interfaces;
    if (node.controls) data['controls'] = node.controls;
    if (node.details) data['details'] = node.details;
    return data;
}

// CALM-style relationship data for an edge and the sidebar. Only a connects edge shows its protocol.
function buildRelationshipData(rel: ExtractedRelationship): Record<string, unknown> {
    const data: Record<string, unknown> = {
        'unique-id': rel.uniqueId,
        description: rel.description,
        'relationship-type': rel.relationshipTypeConst,
    };
    if (rel.protocol && rel.type === 'connects') data['protocol'] = rel.protocol;
    if (rel.controls) data['controls'] = rel.controls;
    return data;
}

interface ContainerInfo {
    containerNodeIds: Set<string>;
    parentMap: Map<string, string>;
}

function buildContainerInfo(relationships: ExtractedRelationship[]): ContainerInfo {
    const containerNodeIds = new Set<string>();
    const parentMap = new Map<string, string>();

    relationships.forEach((rel) => {
        if ((rel.type === 'deployed-in' || rel.type === 'composed-of') && rel.container && rel.containedNodes) {
            containerNodeIds.add(rel.container);
            rel.containedNodes.forEach((childId) => {
                parentMap.set(childId, rel.container!);
            });
        }
    });

    return { containerNodeIds, parentMap };
}

function createReactFlowNodes(
    extractedNodes: ExtractedNode[],
    decisionGroups: DecisionGroup[],
    containerInfo: ContainerInfo,
    groupOptionsMap?: Map<string, OptionsMetadata>,
): { regularNodes: Node[]; groupNodes: Node[] } {
    const regularNodes: Node[] = [];
    const groupNodes: Node[] = [];
    const { containerNodeIds, parentMap } = containerInfo;

    // Create decision group parent nodes
    decisionGroups.forEach((group) => {
        const optionsMeta = groupOptionsMap?.get(group.groupId);
        groupNodes.push({
            id: group.groupId,
            type: 'decisionGroup',
            position: { x: 0, y: 0 },
            style: { zIndex: -1 },
            data: {
                label: group.groupType,
                decisionType: group.groupType,
                ...(optionsMeta && {
                    prompt: optionsMeta.prompt,
                    choices: optionsMeta.choices,
                }),
            },
        });
    });

    // Create system/container group nodes
    extractedNodes.forEach((node) => {
        if (containerNodeIds.has(node.uniqueId)) {
            const existingParentId = parentMap.get(node.uniqueId);
            groupNodes.push({
                id: node.uniqueId,
                type: 'group',
                position: { x: 0, y: 0 },
                style: { zIndex: -1 },
                data: buildNodeData(node),
                ...(existingParentId && { parentId: existingParentId }),
            });
        }
    });

    // Create regular nodes
    extractedNodes.forEach((node) => {
        if (containerNodeIds.has(node.uniqueId)) return; // already a group node

        // Determine parent: decision group takes precedence, then container
        const parentId = node.decisionGroupId || parentMap.get(node.uniqueId);

        regularNodes.push({
            id: node.uniqueId,
            type: 'custom',
            position: { x: 0, y: 0 },
            data: buildNodeData(node),
            ...(parentId && { parentId }),
        });
    });

    return { regularNodes, groupNodes };
}

function createReactFlowEdges(
    relationships: ExtractedRelationship[],
    allNodeIds: Set<string>,
): Edge[] {
    const edges: Edge[] = [];
    let edgeIndex = 0;

    relationships.forEach((rel) => {
        if (rel.type === 'deployed-in' || rel.type === 'composed-of') return;

        if (rel.type === 'connects' && rel.sourceNode && rel.destinationNode) {
            if (!allNodeIds.has(rel.sourceNode) || !allNodeIds.has(rel.destinationNode)) return;

            const color = rel.decisionGroupId ? THEME.colors.decision.oneOf : THEME.colors.accent;
            const edgeData = buildRelationshipData(rel);
            edges.push(
                createEdge({
                    id: `pattern-edge-${edgeIndex++}`,
                    source: rel.sourceNode,
                    target: rel.destinationNode,
                    label: rel.description || rel.protocol || '',
                    color,
                    dashed: !!rel.decisionGroupId,
                    data: edgeData,
                })
            );
        }

        if (rel.type === 'interacts' && rel.actor && rel.targetNodes) {
            rel.targetNodes.forEach((targetId, targetIndex) => {
                if (!allNodeIds.has(rel.actor!) || !allNodeIds.has(targetId)) return;

                const edgeData = buildRelationshipData(rel);
                edges.push(
                    createEdge({
                        id: `pattern-edge-${edgeIndex++}-${targetIndex}`,
                        source: rel.actor!,
                        target: targetId,
                        label: rel.description || 'interacts',
                        color: THEME.colors.edge.interacts,
                        animated: false,
                        dashed: true,
                        data: edgeData,
                    })
                );
            });
        }
    });

    return edges;
}


// ---- Layout ----

function applyPatternLayout(regularNodes: Node[], groupNodes: Node[], edges: Edge[]): ParsedPatternData {
    const nodesWithParents: Node[] = [];
    const nodesWithoutParents: Node[] = [];
    const topLevelGroupNodes: Node[] = [];

    regularNodes.forEach((node) => {
        if (node.parentId) {
            nodesWithParents.push(node);
        } else {
            nodesWithoutParents.push(node);
        }
    });

    groupNodes.forEach((node) => {
        if (node.parentId) {
            nodesWithParents.push(node);
        } else {
            nodesWithoutParents.push(node);
            topLevelGroupNodes.push(node);
        }
    });

    // Layout children within each group node, deepest-nested containers first
    // so that an outer container is sized once its inner container children
    // already know their own dimensions.
    sortContainersDeepestFirst(groupNodes).forEach((groupNode) => {
        const childNodes = nodesWithParents.filter((n) => n.parentId === groupNode.id);
        if (childNodes.length > 0) {
            const groupEdges = edges.filter(
                (e) => childNodes.some((n) => n.id === e.source) && childNodes.some((n) => n.id === e.target)
            );
            const { nodes: layoutedChildren } = getLayoutedElements(childNodes, groupEdges);
            const bounds = calculateChildBounds(layoutedChildren);
            const top = GRAPH_LAYOUT.SYSTEM_NODE_PADDING;
            const side = GRAPH_LAYOUT.SYSTEM_NODE_SIDE_PADDING;
            const width = bounds.maxX - bounds.minX + side * 2;
            const height = bounds.maxY - bounds.minY + top + side;

            groupNode.width = width;
            groupNode.height = height;
            groupNode.style = { ...groupNode.style, width, height };

            layoutedChildren.forEach((child) => {
                const original = nodesWithParents.find((n) => n.id === child.id);
                if (original) {
                    original.position = {
                        x: child.position.x - bounds.minX + side,
                        y: child.position.y - bounds.minY + top,
                    };
                }
            });
        } else {
            const width = GRAPH_LAYOUT.SYSTEM_NODE_DEFAULT_WIDTH;
            const height = GRAPH_LAYOUT.SYSTEM_NODE_DEFAULT_HEIGHT;
            groupNode.width = width;
            groupNode.height = height;
            groupNode.style = { ...groupNode.style, width, height };
        }
    });

    // Layout top-level nodes
    const groupNodesForLayout = topLevelGroupNodes.map((s) => ({ ...s }));
    const topLevelEdges = edges.filter((e) => {
        const sourceInGroup = nodesWithParents.some((n) => n.id === e.source);
        const targetInGroup = nodesWithParents.some((n) => n.id === e.target);
        return !sourceInGroup || !targetInGroup;
    });
    const topLevelNodes = [...nodesWithoutParents, ...groupNodesForLayout];
    const positions = createTopLevelLayout(topLevelNodes, topLevelEdges);

    nodesWithoutParents.forEach((node) => {
        const pos = positions.get(node.id);
        if (pos) node.position = pos;
    });
    topLevelGroupNodes.forEach((node) => {
        const pos = positions.get(node.id);
        if (pos) node.position = pos;
    });

    const allNodes = sortNodesParentsBeforeChildren([
        ...topLevelGroupNodes,
        ...nodesWithoutParents.filter((n) => !groupNodes.includes(n)),
        ...nodesWithParents,
    ]);

    return { nodes: allNodes, edges };
}

// ---- Public API ----

/**
 * The node or relationship with this unique-id that a pattern declares, with the data that a click on it in the
 * diagram gives the details panel. A relationship with no edge, such as `composed-of`, is found too.
 */
export function findPatternElement(pattern: SchemaObject, uniqueId: string): CalmNodeSchema | CalmRelationshipSchema | undefined {
    try {
        const node = extractNodesFromPattern(pattern).nodes.find((entry) => entry.uniqueId === uniqueId);
        if (node) return toSidebarNodeData(buildNodeData(node));
        const relationship = extractRelationshipsFromPattern(pattern).relationships.find((entry) => entry.uniqueId === uniqueId);
        return relationship && toSidebarEdgeData(buildRelationshipData(relationship));
    } catch {
        // A pattern that parsePatternData cannot read declares no element that the diagram shows.
        return undefined;
    }
}

/**
 * Parses a CALM pattern JSON Schema into ReactFlow nodes and edges.
 */
export function parsePatternData(pattern: SchemaObject): ParsedPatternData {
    if (!pattern) return { nodes: [], edges: [] };

    try {
        const { nodes: extractedNodes, decisionGroups } = extractNodesFromPattern(pattern);
        const { relationships, optionsMetadata } = extractRelationshipsFromPattern(pattern);

        // Build map from node ID to its decision group for options metadata mapping
        const nodeToGroupMap = new Map<string, string>();
        decisionGroups.forEach((g) => g.nodeIds.forEach((nid) => nodeToGroupMap.set(nid, g.groupId)));

        // Map options metadata to the decision groups they target
        const groupOptionsMap = new Map<string, OptionsMetadata>();
        optionsMetadata.forEach((meta) => {
            const allNodes = meta.choices.flatMap((c) => c.nodes);
            for (const nodeId of allNodes) {
                const groupId = nodeToGroupMap.get(nodeId);
                if (groupId && !groupOptionsMap.has(groupId)) {
                    groupOptionsMap.set(groupId, meta);
                    break;
                }
            }
        });

        const containerInfo = buildContainerInfo(relationships);
        const { regularNodes, groupNodes } = createReactFlowNodes(
            extractedNodes, decisionGroups, containerInfo, groupOptionsMap,
        );

        // Collect all node IDs for edge validation (include decision group IDs)
        const allNodeIds = new Set<string>();
        extractedNodes.forEach((n) => allNodeIds.add(n.uniqueId));
        decisionGroups.forEach((g) => allNodeIds.add(g.groupId));

        const edges = createReactFlowEdges(relationships, allNodeIds);

        return applyPatternLayout(regularNodes, groupNodes, edges);
    } catch (error) {
        console.error('Error parsing pattern data:', error);
        return { nodes: [], edges: [], failed: true };
    }
}
