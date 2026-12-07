import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { Node } from '@xyflow/react';
import type { ParsedCALMData } from '../utils/calmTransformer.js';
import { cardSize, ElkLayoutCancelled, ElkLayoutTimeout, layoutWithElk, type Size } from '../utils/elkLayout.js';
import { resetElk, sharedElk } from '../../../../utils/elk.js';
import type { EdgeRoute } from '../../../contracts/edge-contracts.js';

/** The result of one ELK layout. Without `nodes`, the layout failed and the diagram keeps the basic layout. */
export interface ElkGeometry {
    request: string;
    /** The card sizes that the layout used. */
    sizes: Map<string, Size>;
    nodes?: Map<string, Node>;
    routes?: Map<string, EdgeRoute>;
}

/**
 * What the layout depends on: the nodes, their nesting, what sets a card's size, and the edges. A flow step or a
 * click handler changes the parsed diagram but not this, so it does not lay the diagram out again.
 */
export function layoutKey({ nodes, edges }: ParsedCALMData): string {
    return JSON.stringify([
        nodes.map((node) => {
            const data = node.data as {
                label?: unknown;
                controls?: object;
                details?: { 'detailed-architecture'?: unknown };
                metadata?: { aigf?: { risks?: unknown[]; mitigations?: unknown[] } };
            };
            return [
                node.id, node.parentId, node.type, data.label, Object.keys(data.controls ?? {}).length,
                data.metadata?.aigf?.risks?.length, data.metadata?.aigf?.mitigations?.length, !!data.details?.['detailed-architecture'],
            ];
        }),
        edges.map((edge) => [edge.id, edge.source, edge.target]),
    ]);
}

/** The parsed diagram with the positions, container sizes and edge routes of a layout. */
export function withGeometry(parsed: ParsedCALMData, geometry: ElkGeometry | undefined): ParsedCALMData {
    const laidOut = geometry?.nodes;
    if (!laidOut) return parsed;
    return {
        ...parsed,
        nodes: parsed.nodes.map((node) => {
            const laid = laidOut.get(node.id);
            if (!laid) return node;
            if (node.type !== 'group') return { ...node, position: laid.position };
            return { ...node, position: laid.position, width: laid.width, height: laid.height, style: { ...node.style, width: laid.width, height: laid.height } };
        }),
        edges: parsed.edges.map((edge) => {
            const route = geometry.routes?.get(edge.id);
            return route ? { ...edge, data: { ...edge.data, route } } : edge;
        }),
    };
}

/** The cards whose drawn size differs from the size the layout gave them. */
function resized(nodes: Node[], sizes: Map<string, Size>): Map<string, Size> {
    const changed = new Map<string, Size>();
    for (const node of nodes) {
        const used = sizes.get(node.id);
        const { width, height } = node.measured ?? {};
        if (!used || width === undefined || height === undefined) continue;
        if (Math.abs(used.width - width) > 1 || Math.abs(used.height - height) > 1) changed.set(node.id, { width, height });
    }
    return changed;
}

/**
 * Lays out the parsed diagram with ELK, in the shared worker. A new layout runs only when the structure or the card
 * sizes change. While `followsLayout` is true, the cards stand where the layout put them, and a card that React Flow
 * draws at another size, for example with decorator badges, lays the diagram out again with the size it has.
 */
export function useElkLayout(
    parsed: ParsedCALMData,
    presenting: boolean,
    scale: number,
    nodes: Node[],
    followsLayout: RefObject<boolean>,
) {
    const structure = useMemo(() => layoutKey(parsed), [parsed]);
    // The measured sizes outlive a change of structure, such as a fold, so that the layout after it uses them at once
    // instead of laying the diagram out a second time when React Flow measures the cards again.
    const sizingKey = `${presenting}|${scale}`;
    const [measured, setMeasured] = useState<{ key: string; version: number; sizes: Map<string, Size> }>();
    const measuredSizes = measured?.key === sizingKey ? measured.sizes : undefined;
    const request = `${structure}|${sizingKey}|${measuredSizes ? measured!.version : 0}`;

    const parsedRef = useRef(parsed);
    useEffect(() => {
        parsedRef.current = parsed;
    });

    const [geometry, setGeometry] = useState<ElkGeometry>();
    useEffect(() => {
        const { nodes: parsedNodes, edges } = parsedRef.current;
        if (parsedNodes.length === 0) return;
        let current = true;
        const cancel = new AbortController();
        const sizes = new Map(parsedNodes.filter((node) => node.type !== 'group')
            .map((node) => [node.id, measuredSizes?.get(node.id) ?? cardSize(node, { presenting, scale })]));
        void sharedElk()
            .then((elk) => layoutWithElk(parsedNodes, edges, { presenting, scale }, elk, sizes, cancel.signal))
            .then((laid): ElkGeometry => ({
                request,
                sizes,
                nodes: new Map(laid.nodes.map((node) => [node.id, node])),
                routes: new Map(laid.edges.flatMap((edge) => {
                    const route = (edge.data as { route?: EdgeRoute } | undefined)?.route;
                    return route ? [[edge.id, route] as const] : [];
                })),
            }))
            .catch((error: unknown): ElkGeometry => {
                if (error instanceof ElkLayoutCancelled) return { request, sizes };
                if (error instanceof ElkLayoutTimeout) resetElk(error.elk);
                console.error('Automatic layout failed, so the diagram uses the basic layout:', error);
                return { request, sizes };
            })
            .then((result) => {
                if (current) setGeometry(result);
            });
        return () => {
            current = false;
            cancel.abort();
        };
    }, [request, presenting, scale, measuredSizes]);

    useEffect(() => {
        if (!followsLayout.current || !geometry?.nodes || geometry.request !== request) return;
        const changed = resized(nodes, geometry.sizes);
        if (changed.size === 0) return;
        // A frame later, so that a burst of measurements lays the diagram out once.
        const frame = requestAnimationFrame(() =>
            setMeasured((previous) => ({
                key: sizingKey,
                version: (previous?.version ?? 0) + 1,
                sizes: new Map([...(previous?.key === sizingKey ? previous.sizes : []), ...changed]),
            })),
        );
        return () => cancelAnimationFrame(frame);
    }, [nodes, geometry, request, sizingKey, followsLayout]);

    const ready = parsed.nodes.length === 0 || geometry?.request === request;
    return { geometry: ready ? geometry : undefined, ready, structure };
}
