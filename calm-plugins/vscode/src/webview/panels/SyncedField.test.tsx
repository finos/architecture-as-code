// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/react';
import React from 'react';
import { SyncedInput, SyncedTextarea } from './SyncedField';
import { ProtocolField } from './ProtocolField';

afterEach(cleanup);

/** A field that has the focus and has a new value typed into it. */
function typed(element: React.ReactElement) {
    const field = render(element).container.firstChild as HTMLInputElement;
    field.focus();
    fireEvent.change(field, { target: { value: 'new' } });
    return field;
}

describe('SyncedInput and Enter (#4335)', () => {
    it('gives the edit and keeps the focus', () => {
        const onBlur = vi.fn();
        const field = typed(<SyncedInput value="old" onBlur={(e) => onBlur(e.target.value)} />);

        fireEvent.keyDown(field, { key: 'Enter' });

        expect(onBlur.mock.calls).toEqual([['new']]);
        expect(document.activeElement).toBe(field);
    });

    it('gives a protocol that is typed, for a release with no list of values', () => {
        const onChange = vi.fn();
        const field = typed(<ProtocolField value="" values={[]} release="1.0" relationshipType="connects" readonly={false}
            onChange={onChange} style={{}} />);

        fireEvent.keyDown(field, { key: 'Enter' });

        expect(onChange.mock.calls).toEqual([['new']]);
    });

    it('does nothing while an input method composes the text', () => {
        const onBlur = vi.fn();
        const field = typed(<SyncedInput value="old" onBlur={onBlur} />);

        fireEvent.keyDown(field, { key: 'Enter', isComposing: true });

        expect(onBlur).not.toHaveBeenCalled();
    });

    it('leaves Enter to a field of more than one line', () => {
        const onBlur = vi.fn();
        const field = typed(<SyncedTextarea value="old" onBlur={onBlur} />);

        fireEvent.keyDown(field, { key: 'Enter' });

        expect(onBlur).not.toHaveBeenCalled();
    });
});
