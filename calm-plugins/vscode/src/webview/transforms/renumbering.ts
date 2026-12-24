import type { Node } from 'reactflow';
import { fallbackNodeId } from './fallback-ids';
import { isObject, patchJsonText } from './json-text';
import { buildLayoutMap } from './calm-editor-transformer';
import { calmIdOf } from './node-instances';

type Item = Record<string, unknown>;

const listOf = (text: string, key: 'nodes' | 'relationships'): Item[] => {
    const document: unknown = text.trim() ? JSON.parse(text) : undefined;
    const list = isObject(document) ? (document as Item)[key] : undefined;
    return Array.isArray(list) ? list.filter(isObject) as Item[] : [];
};

/** Whether items with no `unique-id` can have another identity, which comes from their place, after this edit. */
export function renumbers(before: string, after: string): boolean {
    return (['nodes', 'relationships'] as const).some((key) => {
        const left = listOf(after, key);
        return left.length < listOf(before, key).length && left.some((item) => item['unique-id'] === undefined);
    });
}

/**
 * `json` with the positions of `drawings` under the ids that a load of `json` gives them.
 * `writtenIds` are the ids of the nodes of `json`, in its order, as the canvas has them now.
 */
export function relayoutRenumbered(json: string, writtenIds: string[], drawings: Node[]): string {
    const newIds = new Map(listOf(json, 'nodes').map((node, index) =>
        [writtenIds[index]!, typeof node['unique-id'] === 'string' ? node['unique-id'] : fallbackNodeId(index)]));
    const renamed = drawings.map((n) => {
        const id = newIds.get(calmIdOf(n));
        return id && n.id === calmIdOf(n) ? { ...n, id, data: { ...n.data, calmId: id } } : n;
    });
    const document = JSON.parse(json) as Item;
    // As in applyCanvasEdit, metadata of another form is not replaced
    if (document.metadata !== undefined && !isObject(document.metadata)) return json;
    const metadata = document.metadata as Item | undefined;
    return patchJsonText(json, { ...document, metadata: { ...metadata, _layout: buildLayoutMap(renamed) } });
}
