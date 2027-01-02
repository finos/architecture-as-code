import { describe, expect, it } from 'vitest';
import { getNodeStyleOverride, isStandardNode, withNodeStyle } from './standard-node-style';

const old = { background: '#111111', text: '#ffffff' };

describe('getNodeStyleOverride', () => {
    it('reads _style and the older key, and prefers _style', () => {
        expect(getNodeStyleOverride({ metadata: { 'standard-node-style': old } })).toEqual(old);
        expect(getNodeStyleOverride({ metadata: [{ a: 1 }, { _style: old }] })).toEqual(old);
        expect(getNodeStyleOverride({ metadata: { 'standard-node-style': old, _style: { text: '#000000' } } }))
            .toEqual({ background: '#111111', text: '#000000' });
    });
});

describe('withNodeStyle', () => {
    it('moves the override to _style', () => {
        expect(withNodeStyle({ a: 1, 'standard-node-style': old }, { background: '#222222' }))
            .toEqual({ a: 1, _style: { background: '#222222' } });
    });

    it('keeps list metadata a list, and adds no element', () => {
        expect(withNodeStyle([{ a: 1 }, { 'standard-node-style': old }], old)).toEqual([{ a: 1, _style: old }, {}]);
    });

    it('resets the colours of each item of a list, and keeps their other style keys', () => {
        const metadata = [{ _style: old }, { owner: 'Operations', _style: { other: 'retained' } }];

        expect(withNodeStyle(metadata, undefined)).toEqual([{}, { owner: 'Operations', _style: { other: 'retained' } }]);
        expect(withNodeStyle([{ _style: old }, { _style: { ...old, other: 'x' } }], undefined)).toEqual([{}, { _style: { other: 'x' } }]);
    });

    it('sets colours in the item that had them, and leaves the other items', () => {
        const metadata = [{ _style: old }, { _style: { other: 'retained' } }];

        expect(withNodeStyle(metadata, { text: '#000000' }))
            .toEqual([{ _style: { text: '#000000' } }, { _style: { other: 'retained' } }]);
    });

    it('leaves the colours of the other items when it sets colours', () => {
        const other = { _style: { background: 'c', text: 'd' } };
        const result = withNodeStyle([{ _style: { background: 'a', text: 'b' } }, other], { background: 'a', text: 'new' });
        expect(result).toEqual([{ _style: { background: 'a', text: 'new' } }, other]);
    });

    it('sets colours in a later item that had them', () => {
        expect(withNodeStyle([{ a: 1 }, { _style: old }], { text: '#000000' }))
            .toEqual([{ a: 1 }, { _style: { text: '#000000' } }]);
    });

    it('drops the older key when it sets colours, so that a cleared colour does not come back', () => {
        expect(withNodeStyle({ _style: old, 'standard-node-style': old }, { background: '#222222' }))
            .toEqual({ _style: { background: '#222222' } });
    });

    it('removes both keys, and empty metadata with them', () => {
        expect(withNodeStyle({ a: 1, _style: old, 'standard-node-style': old }, undefined)).toEqual({ a: 1 });
        expect(withNodeStyle({ 'standard-node-style': old }, undefined)).toBeUndefined();
        expect(withNodeStyle(undefined, undefined)).toBeUndefined();
    });
});

describe('isStandardNode', () => {
    it('finds the key in an object or a list of metadata', () => {
        expect(isStandardNode({ metadata: { 'source-standard-node': 'std' } })).toBe(true);
        expect(isStandardNode({ metadata: [{ a: 1 }, { 'source-standard-node': 'std' }] })).toBe(true);
        expect(isStandardNode({ metadata: [{ a: 1 }] })).toBe(false);
    });

    it('takes a local definition-id, and not a Hub one', () => {
        expect(isStandardNode({ 'definition-id': 'std' })).toBe(true);
        expect(isStandardNode({ 'definition-id': 'acme:standards:std@1', metadata: { 'source-standard-node': 'std' } })).toBe(false);
    });
});
