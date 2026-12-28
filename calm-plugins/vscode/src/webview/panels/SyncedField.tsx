import React, { useLayoutEffect, useRef } from 'react';
import { COMPLEX_HINT, isComplex, valueText } from '../transforms/value-text';
import { commitField } from '../utils/commit-field';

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

/** A value from the file, which can be of any type. A list or an object cannot be edited here. */
function fieldProps<T>(value: unknown, props: T & { readOnly?: boolean; title?: string }) {
    return {
        text: valueText(value),
        props: isComplex(value) ? { ...props, readOnly: true, title: COMPLEX_HINT } : props,
    };
}

/** Enter gives the edit. Not while an input method composes text, which Enter then ends. */
function commitOnEnter(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) commitField(event.currentTarget);
}

export function SyncedInput({ value, ...rest }: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onKeyDown'> & { value: unknown }) {
    const { text, props } = fieldProps(value, rest);
    return <input {...props} onKeyDown={commitOnEnter} ref={useSyncedValue<HTMLInputElement>(text)} defaultValue={text} />;
}

export function SyncedTextarea({ value, ...rest }: Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'value'> & { value: unknown }) {
    const { text, props } = fieldProps(value, rest);
    return <textarea {...props} ref={useSyncedValue<HTMLTextAreaElement>(text)} defaultValue={text} />;
}
