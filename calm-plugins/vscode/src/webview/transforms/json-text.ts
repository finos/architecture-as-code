import { parseTree, type Node as JsonNode } from 'jsonc-parser';

export const has = (object: object, key: string) => Object.prototype.hasOwnProperty.call(object, key);

export function isObject(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Equality of JSON values. The order of object keys does not matter. */
export function sameJson(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => sameJson(v, b[i]));
    if (!isObject(a) || !isObject(b)) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((k) => has(b, k) && sameJson(a[k], b[k]));
}

/** Whether two items differ in their `unique-id` only, as after a rename. */
export function sameButId(a: unknown, b: unknown): boolean {
    return isObject(a) && isObject(b) && a['unique-id'] !== undefined && b['unique-id'] !== undefined
        && sameJson({ ...a, 'unique-id': 0 }, { ...b, 'unique-id': 0 });
}

interface Style { eol: string; indent: string }

/** An object member or array element of the original text, with the text that came before it. */
interface Entry { gap: string; node: JsonNode }

/**
 * `text` changed to hold `value`. Everything that did not change keeps its text,
 * so the file keeps its own formatting and key order.
 */
export function patchJsonText(text: string, value: unknown): string {
    const root = text.trim() ? parseTree(text) : undefined;
    const style: Style = {
        eol: text.includes('\r\n') ? '\r\n' : '\n',
        indent: /\n([ \t]+)\S/.exec(text)?.[1] ?? '  ',
    };
    if (!root) return format(value, '', style, true);
    return text.slice(0, root.offset) + render(text, root, value, style) + text.slice(root.offset + root.length);
}

function format(value: unknown, lineIndent: string, style: Style, multiline: boolean): string {
    if (!multiline) return JSON.stringify(value);
    return JSON.stringify(value, null, style.indent).split('\n').join(style.eol + lineIndent);
}

function lineIndentAt(text: string, offset: number): string {
    return /^[ \t]*/.exec(text.slice(text.lastIndexOf('\n', offset - 1) + 1, offset))![0];
}

function render(text: string, node: JsonNode, value: unknown, style: Style): string {
    const source = text.slice(node.offset, node.offset + node.length);
    if (sameJson(JSON.parse(source), value)) return source;
    const isMultiline = source.includes('\n');
    if (node.type === 'object' && isObject(value)) return renderContainer(text, node, value, style);
    if (node.type === 'array' && Array.isArray(value)) return renderContainer(text, node, value, style);
    // A new value takes the layout of the text around it
    const parent = node.parent;
    const around = parent ? text.slice(parent.offset, parent.offset + parent.length) : source;
    return format(value, lineIndentAt(text, node.offset), style, isMultiline || around.includes('\n'));
}

function renderContainer(text: string, node: JsonNode, value: unknown[] | Record<string, unknown>, style: Style): string {
    const [open, close] = Array.isArray(value) ? ['[', ']'] : ['{', '}'];
    const children = node.children ?? [];
    let end = node.offset + 1;
    const entries: Entry[] = children.map((child) => {
        const gap = text.slice(end, child.offset).replace(/^\s*,/, '');
        end = child.offset + child.length;
        return { gap, node: child };
    });
    const tail = text.slice(end, node.offset + node.length - 1);

    // Layout for what is added: that of the last entry, else that of the container's line
    const lineIndent = lineIndentAt(text, node.offset);
    const multiline = entries.length > 0
        ? entries.some((e) => e.gap.includes('\n'))
        : !text.includes('{}') || /\n/.test(text.trim());
    const childIndent = lineIndent + style.indent;
    const last = entries[entries.length - 1];
    // A file with no space after a colon or comma is minified
    const space = multiline || /[,:] /.test(text) || !/[,:]/.test(text) ? ' ' : '';
    const newGap = last
        ? (entries.length > 1 || multiline ? last.gap : space)
        : multiline ? style.eol + childIndent : '';
    const valueIndent = multiline ? newGap.slice(newGap.lastIndexOf('\n') + 1) : lineIndent;

    const parts: string[] = [];
    const add = (gap: string, body: string) => parts.push(gap + body);

    if (Array.isArray(value)) {
        matchElements(text, entries, value).forEach((entry, i) => {
            // The gap before the first element has no line break when another takes its place
            if (entry) add(i === 0 ? entries[0].gap : entry === entries[0] ? newGap : entry.gap, render(text, entry.node, value[i], style));
            else add(i === 0 && entries[0] ? entries[0].gap : newGap, format(value[i], valueIndent, style, multiline));
        });
    } else {
        const lastOf = new Map(entries.map((e) => [e.node.children![0].value as string, e]));
        const added = new Set(Object.keys(value).filter((k) => !lastOf.has(k) && value[k] !== undefined));
        for (const entry of entries) {
            const [keyNode, valueNode] = entry.node.children!;
            const key = keyNode.value as string;
            if (!has(value, key)) {
                // A new name for this value: the entry keeps its place and its text
                const old: unknown = JSON.parse(text.slice(valueNode.offset, valueNode.offset + valueNode.length));
                const name = lastOf.get(key) === entry ? [...added].find((k) => sameJson(value[k], old)) : undefined;
                if (name === undefined) continue;
                added.delete(name);
                add(entry.gap, JSON.stringify(name) + text.slice(keyNode.offset + keyNode.length, valueNode.offset + valueNode.length));
                continue;
            }
            const prefix = text.slice(keyNode.offset, valueNode.offset);
            // An earlier duplicate of a key is not what the parsed document holds: keep it as it is
            const body = lastOf.get(key) === entry
                ? render(text, valueNode, value[key], style)
                : text.slice(valueNode.offset, valueNode.offset + valueNode.length);
            add(entry.gap, prefix + body);
        }
        for (const key of added) {
            add(newGap, `${JSON.stringify(key)}:${space}${format(value[key], valueIndent, style, multiline)}`);
        }
    }

    if (parts.length === 0) return open + close;
    const closing = entries.length > 0 ? tail : multiline ? style.eol + lineIndent : '';
    return open + parts.join(',') + closing + close;
}

/**
 * The original element that each new element comes from: an equal one, else one with its `unique-id`,
 * else one that was renamed, else its place.
 */
function matchElements(text: string, entries: Entry[], value: unknown[]): (Entry | undefined)[] {
    const originals = entries.map((e) => JSON.parse(text.slice(e.node.offset, e.node.offset + e.node.length)) as unknown);
    const used = new Set<number>();
    const matches: (number | undefined)[] = value.map(() => undefined);
    const pass = (same: (original: unknown, next: unknown, i: number, j: number) => boolean) => {
        value.forEach((next, i) => {
            if (matches[i] !== undefined) return;
            const j = originals.findIndex((original, j) => !used.has(j) && same(original, next, i, j));
            if (j < 0) return;
            matches[i] = j;
            used.add(j);
        });
    };
    const idOf = (v: unknown) => (isObject(v) ? v['unique-id'] : undefined);
    pass((original, next) => sameJson(original, next));
    pass((original, next) => idOf(next) !== undefined && idOf(original) === idOf(next));
    pass(sameButId);
    pass((original, next, i, j) => i === j && idOf(original) === undefined && idOf(next) === undefined);
    return matches.map((j) => (j === undefined ? undefined : entries[j]));
}
