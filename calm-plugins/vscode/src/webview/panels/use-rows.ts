import { useState } from 'react';

/** One row of a panel. `id` keys its fields, and stays when the name of the row changes. */
export interface Row { id: number; name: string }

/** The rows of `names` in the order that they have now, with new ones at the end. */
function keepOrder(rows: Row[], names: string[]): Row[] {
    const kept = rows.filter((row) => names.includes(row.name));
    let id = Math.max(0, ...rows.map((row) => row.id));
    const added = names.filter((name) => !kept.some((row) => row.name === name)).map((name) => ({ id: ++id, name }));
    return [...kept, ...added];
}

/**
 * Rows for the entries of an object. Keyed by name, a renamed row would be built again, which drops
 * the focus. `Object.entries` puts a name that is a number first, so the rows keep their own order.
 * A panel that shows one element after another gives its `owner`, so that each starts with its own order.
 */
export function useRows(names: string[], owner = '') {
    const [state, setState] = useState<{ owner: string; rows: Row[] }>({ owner, rows: [] });
    const rows = state.owner === owner ? state.rows : [];
    const setRows = (next: Row[]) => setState({ owner, rows: next });
    const ordered = keepOrder(rows, names);
    if (state.owner !== owner || ordered.length !== rows.length || ordered.some((row, i) => row !== rows[i])) setRows(ordered);
    return {
        rows: ordered,
        /** Call it with the change of name itself. */
        rename: (from: string, to: string) => setRows(ordered.map((row) => (row.name === from ? { id: row.id, name: to } : row))),
    };
}
