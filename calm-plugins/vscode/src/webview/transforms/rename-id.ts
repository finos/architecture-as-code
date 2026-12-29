import { parseTree, type Node as JsonNode } from 'jsonc-parser';
import { idItems } from '../../core/ids';
import type { CalmArchitecture } from './calm-editor-transformer';
import { parseCALMData } from './calm-parser';
import { has, patchJsonText } from './json-text';

type Path = (string | number)[];
type Item = Record<string, unknown>;

/** Where a relationship names a node or an interface, below its `relationship-type`. */
export const ENDS = [
    ['connects', 'source', 'node'], ['connects', 'source', 'interfaces'],
    ['connects', 'destination', 'node'], ['connects', 'destination', 'interfaces'],
    ['interacts', 'actor'], ['interacts', 'nodes'],
    ['deployed-in', 'container'], ['deployed-in', 'nodes'],
    ['composed-of', 'container'], ['composed-of', 'nodes'],
];

const list = (value: unknown) => (Array.isArray(value) ? value : []) as (Item | undefined)[];
const valueAt = (value: unknown, keys: Path) => keys.reduce((v, k) => (v as Item | undefined)?.[k], value);

/** The paths of the `unique-id` `id` and of each reference to it. */
function pathsOf(document: Item, id: string): Path[] {
    const paths: Path[] = idItems(document)
        .filter((item) => item.kind !== 'flow' && item.id === id)
        .map((item) => [...item.path, 'unique-id']);
    const look = (value: unknown, path: Path) => {
        if (value === id) paths.push(path);
        else if (Array.isArray(value)) value.forEach((v, i) => look(v, [...path, i]));
    };
    list(document.relationships).forEach((relationship, i) => {
        const type = relationship?.['relationship-type'] as Item | undefined;
        const at: Path = ['relationships', i, 'relationship-type'];
        for (const keys of ENDS) look(valueAt(type, keys), [...at, ...keys]);
    });
    list(document.flows).forEach((flow, i) => list(flow?.transitions).forEach((step, j) =>
        look(step?.['relationship-unique-id'], ['flows', i, 'transitions', j, 'relationship-unique-id'])));
    return paths;
}

/** The value at `path`. Of a repeated key, the last one, as `JSON.parse` reads it. */
function nodeAt(root: JsonNode, path: Path): JsonNode | undefined {
    return path.reduce<JsonNode | undefined>((node, step) => (typeof step === 'number'
        ? node?.children?.[step]
        : node?.children?.filter((property) => property.children![0]!.value === step).pop()?.children![1]), root);
}

/** `text` with each of these strings replaced. The rest of the text stays as it is. */
function replaceStrings(text: string, strings: [JsonNode, string][]): string {
    return strings.sort(([a], [b]) => b.offset - a.offset).reduce(
        (result, [node, value]) => result.slice(0, node.offset) + JSON.stringify(value) + result.slice(node.offset + node.length),
        text);
}

const drawingIds = (document: Item) => (Array.isArray(document.nodes)
    ? parseCALMData(document as unknown as CalmArchitecture).nodes.map((n) => n.id)
    : []);

/**
 * The new ID of each drawing that a rename gives one, by its old ID. The ID of a drawing has the IDs
 * of its nodes in it.
 */
export function renamedDrawings(before: string, after: string): Map<string, string> {
    const next = drawingIds(JSON.parse(after));
    return new Map(drawingIds(JSON.parse(before))
        .map((id, i): [string, string] => [id, next[i]!])
        .filter(([id, newId]) => id !== newId));
}

/** The saved positions are keyed by drawing. */
function renameLayout(text: string, renamed: Map<string, string>): string {
    const metadata = (JSON.parse(text) as Item).metadata;
    const holder = Array.isArray(metadata) ? list(metadata).findIndex((item) => item && '_layout' in item) : undefined;
    const path: Path = holder === undefined ? ['metadata', '_layout'] : ['metadata', holder, '_layout'];
    const document = JSON.parse(text) as Item;
    const saved = valueAt(document, path) as Item | undefined;
    // A position under a new ID is of an item that is gone, and would replace that of the renamed one
    const stale = saved ? [...renamed.values()].filter((id) => !renamed.has(id) && has(saved, id)) : [];
    for (const id of stale) delete saved![id];
    const current = stale.length > 0 ? patchJsonText(text, document) : text;
    const layout = nodeAt(parseTree(current)!, path);
    return replaceStrings(current, (layout?.children ?? []).flatMap((entry) => {
        const key = entry.children![0]!;
        const next = renamed.get(key.value as string);
        return next === undefined ? [] : [[key, next] as [JsonNode, string]];
    }));
}

/**
 * The document with the `unique-id` `from` changed to `to`, also wherever the document refers to it.
 * Nodes, interfaces and relationships share one namespace, so an ID names one of them.
 */
export function renameId(text: string, from: string, to: string): string {
    const document = JSON.parse(text) as Item;
    const tree = parseTree(text)!;
    const renamed = replaceStrings(text, pathsOf(document, from).map((path) => [nodeAt(tree, path)!, to]));
    return renameLayout(renamed, renamedDrawings(text, renamed));
}
