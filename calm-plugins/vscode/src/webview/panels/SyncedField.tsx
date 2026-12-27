import React, { useLayoutEffect, useRef } from 'react';
import { valueText } from '../transforms/value-text';

/**
 * An uncontrolled field that shows a new `value` when the document changes. It keeps its element,
 * so a value that the user just typed does not move the cursor or the focus.
 */
function useSyncedValue<T extends HTMLInputElement | HTMLTextAreaElement>(value: string) {
    const ref = useRef<T>(null);
    useLayoutEffect(() => {
        const field = ref.current;
        if (!field || field.value === value) return;
        // "1.0" is the number 1. Writing it back would take what the user is typing.
        if (field.type === 'number' && field.value !== '' && Number(field.value) === Number(value)) return;
        field.value = value;
    }, [value]);
    return ref;
}

export function SyncedInput({ value, ...props }: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value'> & { value: string | number }) {
    // A value from the file can be of any type, whatever this one is declared as
    const text = valueText(value);
    return <input {...props} ref={useSyncedValue<HTMLInputElement>(text)} defaultValue={text} />;
}

export function SyncedTextarea({ value, ...props }: Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'value'> & { value: string | number }) {
    const text = valueText(value);
    return <textarea {...props} ref={useSyncedValue<HTMLTextAreaElement>(text)} defaultValue={text} />;
}
