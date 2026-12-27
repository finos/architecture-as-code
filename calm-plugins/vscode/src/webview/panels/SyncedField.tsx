import React, { useLayoutEffect, useRef } from 'react';

/**
 * An uncontrolled field that shows a new `value` when the document changes. It keeps its element,
 * so a value that the user just typed does not move the cursor or the focus.
 */
function useSyncedValue<T extends HTMLInputElement | HTMLTextAreaElement>(value: string | number) {
    const ref = useRef<T>(null);
    useLayoutEffect(() => {
        const field = ref.current;
        if (!field || field.value === String(value)) return;
        // "1.0" is the number 1. Writing it back would take what the user is typing.
        if (field.type === 'number' && field.value !== '' && Number(field.value) === Number(value)) return;
        field.value = String(value);
    }, [value]);
    return ref;
}

export function SyncedInput({ value, ...props }: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value'> & { value: string | number }) {
    return <input {...props} ref={useSyncedValue<HTMLInputElement>(value)} defaultValue={value} />;
}

export function SyncedTextarea({ value, ...props }: Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'value'> & { value: string | number }) {
    return <textarea {...props} ref={useSyncedValue<HTMLTextAreaElement>(value)} defaultValue={value} />;
}
