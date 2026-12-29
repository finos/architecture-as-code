import { describe, expect, it } from 'vitest';
import { nodeStyle, relationshipStyle } from './styleMetadata.js';

describe('relationshipStyle', () => {
    it('reads _style from object and array metadata', () => {
        expect(relationshipStyle({ _style: { routing: 'straight' } }).routing).toBe('straight');
        expect(relationshipStyle([{ owner: 'a' }, { _style: { routing: 'straight' } }]).routing).toBe('straight');
    });

    it('reads the older keys, and prefers _style', () => {
        expect(relationshipStyle({ routing: 'smoothstep' }).routing).toBe('smoothstep');
        expect(relationshipStyle([{ owner: 'a' }, { routing: 'smoothstep' }]).routing).toBe('smoothstep');
        expect(relationshipStyle({ routing: 'smoothstep', _style: { routing: 'straight' } }).routing).toBe('straight');
    });

    it('ignores an old key that shares an array item with other data', () => {
        expect(relationshipStyle([{ owner: 'a', routing: 'their own' }]).routing).toBeUndefined();
    });

    it('gives no style for metadata of another form', () => {
        for (const metadata of [undefined, null, 'text', [null, 'text'], { _style: 'text' }]) {
            expect(relationshipStyle(metadata).routing).toBeUndefined();
        }
    });
});

describe('nodeStyle', () => {
    it('reads standard-node-style, and prefers _style', () => {
        expect(nodeStyle({ 'standard-node-style': { background: 'red' } })).toEqual({ background: 'red' });
        expect(nodeStyle([{ owner: 'a', _style: { background: 'blue' } }])).toEqual({ background: 'blue' });
        expect(nodeStyle({ 'standard-node-style': { background: 'red', text: 'white' }, _style: { background: 'blue' } }))
            .toEqual({ background: 'blue', text: 'white' });
    });

    it('gives no style when there is none', () => {
        expect(nodeStyle(undefined)).toEqual({});
    });
});
