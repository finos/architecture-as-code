import { idItems } from '../../core/ids';
import { patchJsonText, sameJson } from './json-text';
import { ENDS } from './rename-id';

type Item = Record<string, unknown>;

/** A flow that loses steps. A flow with no step left is removed, as the schema needs one. */
export interface FlowChange { name: string; removed: boolean }

const list = (value: unknown) => (Array.isArray(value) ? value : []) as (Item | undefined)[];

const idsOf = (text: string) => new Set(idItems(JSON.parse(text)).flatMap(({ kind, id }) => (kind !== 'flow' && typeof id === 'string' ? [id] : [])));

/** The IDs of the nodes, interfaces and relationships of `before` that `after` does not have. */
export function idsThatLeave(before: string, after: string): Set<string> {
    const kept = idsOf(after);
    return new Set([...idsOf(before)].filter((id) => !kept.has(id)));
}

/** A copy of `document` in which no flow step and no relationship end names an ID of `gone`. */
export function withoutReferences<T>(document: T, gone: ReadonlySet<string>): { document: T; flows: FlowChange[] } {
    const copy = structuredClone(document) as Item;
    for (const relationship of list(copy.relationships)) {
        for (const keys of ENDS.filter((path) => path[path.length - 1] === 'interfaces')) {
            const end = keys.slice(0, -1).reduce<Item | undefined>((value, key) => value?.[key] as Item | undefined,
                relationship?.['relationship-type'] as Item | undefined);
            if (!end || !Array.isArray(end.interfaces)) continue;
            const kept = end.interfaces.filter((id) => !gone.has(id as string));
            if (kept.length === end.interfaces.length) continue;
            if (kept.length > 0) end.interfaces = kept;
            else delete end.interfaces;
        }
    }
    const flows: FlowChange[] = [];
    if (Array.isArray(copy.flows)) {
        copy.flows = list(copy.flows).filter((flow) => {
            const steps = list(flow?.transitions);
            const kept = steps.filter((step) => !gone.has(step?.['relationship-unique-id'] as string));
            if (kept.length === steps.length) return true;
            flows.push({ name: String(flow!.name ?? flow!['unique-id']), removed: kept.length === 0 });
            flow!.transitions = kept;
            return kept.length > 0;
        });
        // As the canvas writes a document with no flow
        if (flows.length > 0 && (copy.flows as unknown[]).length === 0) delete copy.flows;
    }
    return { document: copy as T, flows };
}

/** As `withoutReferences`, for the text of a file. The rest of the text stays as it is. */
export function removeReferences(text: string, gone: ReadonlySet<string>): string {
    const before = JSON.parse(text) as Item;
    const { document } = withoutReferences(before, gone);
    return sameJson(before, document) ? text : patchJsonText(text, document);
}

/** The controls that go with the nodes, relationships and flows of `before` that `after` does not have. */
export function controlsThatLeave(before: unknown, after: unknown): { holder: string; name: string }[] {
    const holders = (document: unknown) => idItems(document).filter((item) => item.kind !== 'interface');
    const kept = new Set(holders(after).map((item) => `${item.kind} ${item.id}`));
    return holders(before).filter((item) => !kept.has(`${item.kind} ${item.id}`)).flatMap((item) => {
        const element = item.path.reduce<unknown>((value, key) => (value as Item)[key], before) as Item;
        return Object.keys(element.controls ?? {}).map((name) => ({ holder: String(item.id), name }));
    });
}
