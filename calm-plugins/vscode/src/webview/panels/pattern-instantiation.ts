import { findStandardNode as findCataloguedStandard } from '../../extension/services/standard-identity';
import type { StandardNodeDef } from '../../extension/services/workspace-asset-service';

export function instantiateFromPattern(schema: unknown, standardNodes?: StandardNodeDef[]): any {
    const p = schema as any;

    const nodes = (p?.properties?.nodes?.prefixItems ?? [])
        .map((entry: any) => firstBuildable(entry))
        .filter(Boolean)
        .map((n: any) => {
            if (!n['unique-id']) n['unique-id'] = '[[PLACEHOLDER]]';
            if (!n['node-type']) n['node-type'] = 'system';
            if (!n['name']) n['name'] = '[[PLACEHOLDER]]';
            return n;
        });

    if (standardNodes?.length) {
        for (const node of nodes) {
            resolveStandardNode(node, standardNodes);
        }
    }

    const built = new Set<string>(nodes.map((n: any) => n['unique-id']));
    const relationships = (p?.properties?.relationships?.prefixItems ?? [])
        .map((entry: any) => firstBuildable(entry, (r) => endpointsOf(r).every((id) => built.has(id))))
        // A relationship must have a type, and the pattern does not always fix one.
        .filter((r: any) => Object.keys(r?.['relationship-type'] ?? {}).length > 0)
        .map((r: any) => {
            if (!r['unique-id']) r['unique-id'] = '[[PLACEHOLDER]]';
            return r;
        });

    const flows = (p?.properties?.flows?.prefixItems ?? [])
        .map((entry: any) => firstBuildable(entry))
        .filter(Boolean)
        .map((flow: any) => ({
            ...flow,
            'unique-id': flow['unique-id'] || '[[PLACEHOLDER]]',
            name: flow.name || '[[PLACEHOLDER]]',
            description: flow.description ?? '',
            transitions: flow.transitions ?? [],
        }));

    return { nodes, relationships, ...(flows.length > 0 ? { flows } : {}) };
}

/**
 * The declaration a position is built from. Where it offers alternatives the first one that
 * builds wins, except that a relationship prefers an alternative naming only nodes already
 * built — the two catalogues are read separately, so the first of each can disagree and leave
 * a relationship pointing at a node that is not there.
 */
function firstBuildable(entry: any, prefer?: (built: any) => boolean): any {
    const candidates = alternativesOf(entry).map(instantiate).filter(Boolean);
    return (prefer && candidates.find(prefer)) || candidates[0] || null;
}

/** Every leaf declaration an entry offers, flattening nested `oneOf`/`anyOf`. */
function alternativesOf(schema: any): any[] {
    const alternatives = schema?.oneOf?.length ? schema.oneOf : schema?.anyOf?.length ? schema.anyOf : null;
    return alternatives ? alternatives.flatMap(alternativesOf) : [schema];
}

function instantiate(schema: any): any {
    return schema?.properties ? instantiateObject(schema.properties) : null;
}

/** The nodes a relationship names, across the four relationship types that name any. */
function endpointsOf(relationship: any): string[] {
    const type = relationship?.['relationship-type'] ?? {};
    const connects = type['connects'];
    const endpoints: unknown[] = [connects?.source?.node, connects?.destination?.node];

    for (const key of ['interacts', 'deployed-in', 'composed-of']) {
        const body = type[key];
        if (!body) continue;
        endpoints.push(body.actor, body.container, ...(Array.isArray(body.nodes) ? body.nodes : []));
    }

    return endpoints.filter((id): id is string => typeof id === 'string');
}

function instantiateObject(properties: Record<string, any>): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    for (const [key, schema] of Object.entries(properties)) {
        if (key.startsWith('$') || key === 'type') continue;
        result[key] = extractValue(schema);
    }
    return result;
}

function extractValue(schema: any): unknown {
    if (schema.const !== undefined) return schema.const;
    if (schema.default !== undefined) return schema.default;
    if (schema.properties) return instantiateObject(schema.properties);
    if (schema.prefixItems) return schema.prefixItems.map(extractValue);
    if (schema.type === 'string') return '[[PLACEHOLDER]]';
    if (schema.type === 'integer' || schema.type === 'number') return -1;
    if (schema.type === 'boolean') return false;
    if (schema.type === 'array') return [];
    if (schema.type === 'object') return {};
    return '[[PLACEHOLDER]]';
}

function resolveStandardNode(node: any, standardNodes: StandardNodeDef[]): void {
    const defId = node['definition-id'];
    if (!defId || typeof defId !== 'string') return;

    // If the pattern pins a version, let loadArchitecture → resolveDefinitionId handle it
    if (defId.includes('@')) return;

    const match = findStandardNode(defId, standardNodes);
    if (!match || match.behaviour !== 'create-node') return;

    // Deep-copy controls; enrichment seeds the correct identity constants
    const stdControls = JSON.parse(JSON.stringify(match.controls ?? {}));

    const patternControls = node.controls;
    if (patternControls && typeof patternControls === 'object') {
        Object.assign(stdControls, patternControls);
    }
    node.controls = stdControls;

    const isHubSourced = !!match.namespace;
    const hasCustomId = !!match.id && /[a-zA-Z]/.test(match.id);

    if (isHubSourced && hasCustomId && match.sha) {
        node['definition-id'] = `${match.namespace}:standards:${match.id}@${match.sha}`;
    } else {
        delete node['definition-id'];
        if (!node.metadata) node.metadata = {};
        node.metadata['source-standard-node'] = match.id;
    }
}

function findStandardNode(defId: string, standardNodes: StandardNodeDef[]): StandardNodeDef | undefined {
    // Bare id (no colon): a Hub standard still wins over a local file with the same stem.
    if (!defId.includes(':')) {
        const matches = standardNodes.filter((n) => n.id === defId);
        const hubMatches = matches.filter((n) => n.namespace);
        return findCataloguedStandard(hubMatches.length > 0 ? hubMatches : matches, defId);
    }

    // CURIE: parse {namespace}:standards:{id} and match both namespace and id.
    const parts = defId.split(':');
    if (parts.length < 3 || parts[1] !== 'standards') return undefined;
    return findCataloguedStandard(
        standardNodes.filter((n) => n.namespace === parts[0]),
        parts[2]
    );
}
