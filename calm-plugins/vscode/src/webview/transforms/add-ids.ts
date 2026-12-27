import { applyEdits, modify } from 'jsonc-parser';
import { idItems, idsIn, isMissingId, type IdKind } from '../../core/ids';
import { fallbackIds, fallbackNodeId } from './fallback-ids';

// Saved positions are keyed by node ID, so a node keeps the ID that the canvas draws it with
const NEW_IDS: Record<Exclude<IdKind, 'node'>, string> = { interface: 'iface', relationship: 'rel', flow: 'flow' };

/** `json` with an ID for each item that has none. */
export function addMissingIds(json: string): string {
    const document = JSON.parse(json) as Record<string, unknown>;
    const taken = idsIn(document);
    const drawnNodeIds = fallbackIds(Array.isArray(document.nodes) ? document.nodes : [], fallbackNodeId);
    const formattingOptions = {
        insertSpaces: !/\n\t/.test(json),
        tabSize: /\n([ \t]+)\S/.exec(json)?.[1]?.length ?? 2,
        eol: json.includes('\r\n') ? '\r\n' : '\n',
    };

    let text = json;
    for (const { kind, id, path } of idItems(document)) {
        if (!isMissingId(id)) continue;
        const index = path[path.length - 1] as number;
        const base = kind === 'node' ? drawnNodeIds[index]! : `${NEW_IDS[kind]}-${index + 1}`;
        let next = base;
        for (let n = 2; taken.has(next); n++) next = `${base}-${n}`;
        taken.add(next);
        text = applyEdits(text, modify(text, [...path, 'unique-id'], next, { formattingOptions, getInsertionIndex: () => 0 }));
    }
    return text;
}
