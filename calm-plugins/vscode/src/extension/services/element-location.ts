import { parseTree, type Node } from 'jsonc-parser';
import { fallbackFlowId, fallbackNodeId, fallbackRelationshipId } from '../../webview/transforms/fallback-ids';
import type { ModelElement, ModelKind } from '../types/messages';
import type { Span } from './issue-locator';

const FALLBACK_IDS: Record<ModelKind, (index: number) => string> = {
    nodes: fallbackNodeId,
    relationships: fallbackRelationshipId,
    flows: fallbackFlowId,
};
const KINDS = Object.keys(FALLBACK_IDS) as ModelKind[];

const member = (node: Node, key: string): Node | undefined =>
    node.type === 'object'
        ? node.children?.find((property) => property.children?.[0]?.value === key)?.children?.[1]
        : undefined;

/** Each node, relationship and flow of the text, with the identity that the canvas gives it. */
function elements(text: string): (ModelElement & Span)[] {
    const root = parseTree(text);
    if (!root) return [];
    return KINDS.flatMap((kind) => {
        const list = member(root, kind);
        if (list?.type !== 'array') return [];
        // Number only the objects, as the Model pane does
        return (list.children ?? []).filter((item) => item.type === 'object').map((item, index) => {
            const id = member(item, 'unique-id')?.value;
            return {
                kind,
                id: typeof id === 'string' && id ? id : FALLBACK_IDS[kind](index),
                offset: item.offset,
                length: item.length,
            };
        });
    });
}

export function locateElement(text: string, { kind, id }: ModelElement): Span | undefined {
    return elements(text).find((element) => element.kind === kind && element.id === id);
}

export function elementAt(text: string, offset: number): ModelElement | undefined {
    const found = elements(text).find((element) => offset >= element.offset && offset <= element.offset + element.length);
    return found && { kind: found.kind, id: found.id };
}
