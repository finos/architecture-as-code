import React from 'react';
import { SyncedInput } from './SyncedField';

interface IdFieldProps {
    /** The `unique-id` as the file has it. */
    id: string;
    /** Changes it in the file. Without it, the ID cannot be changed. */
    rename?: (from: string, to: string) => void;
    style: React.CSSProperties;
    readOnly?: boolean;
}

export function IdField({ id, rename, style, readOnly = false }: IdFieldProps) {
    return (
        <SyncedInput type="text" aria-label="unique-id" value={id} style={style} readOnly={readOnly || !rename}
            // On blur: while it is typed, an ID can be one that another item has
            onBlur={(e) => {
                const next = e.target.value;
                if (next === id || !rename) return;
                // Until the file has the new ID, the field shows the one that it has
                e.target.value = id;
                rename(id, next);
            }} />
    );
}
