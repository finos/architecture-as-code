import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ProtocolField } from './ProtocolField';
import { valueText } from '../transforms/value-text';

describe('ProtocolField', () => {
    const render = (value: string, values: string[] | undefined, extra: { relationshipType?: string; readonly?: boolean } = {}) =>
        renderToStaticMarkup(
            <ProtocolField value={value} values={values} release="1.3" relationshipType="connects" readonly={false}
                onChange={vi.fn()} style={{}} {...extra} />);

    it('offers only the values of the release', () => {
        const html = render('HTTPS', ['HTTPS', 'TCP']);
        expect(html.match(/<option/g)).toHaveLength(3);
        expect(html).not.toContain('does not allow');
    });

    it('keeps and marks a value that the release does not allow', () => {
        const html = render('gRPC', ['HTTPS']);
        expect(html).toContain('value="gRPC"');
        expect(html).toContain('does not allow this value');
    });

    it('offers no new value for a release without protocol', () => {
        const html = render('', undefined);
        expect(html).not.toContain('<select');
        expect(html).not.toContain('<input');
        expect(html).toContain('on an interface');
        expect(render('', undefined, { relationshipType: 'interacts' })).toContain('in the description');
    });

    it('shows an existing value for a release without protocol', () => {
        const html = render('gRPC', undefined);
        expect(html).toContain('gRPC');
        expect(html).toContain('Remove');
    });

    it('takes any value when the schema sets no list', () => {
        expect(render('x', [])).toContain('<input');
    });

    it('only shows the value when read-only', () => {
        expect(render('gRPC', ['HTTPS'], { readonly: true })).toContain('gRPC');
        expect(render('', ['HTTPS'], { readonly: true })).toContain('—');
    });
});

describe('valueText', () => {
    it.each([
        [undefined, ''], [null, ''], ['HTTPS', 'HTTPS'], ['', ''], [false, 'false'], [0, '0'], [{ toString: null }, '[object]'], [['a'], '[list]'],
    ])('shows %j as %j, without throwing', (value, text) => {
        expect(valueText(value)).toBe(text);
    });
});
