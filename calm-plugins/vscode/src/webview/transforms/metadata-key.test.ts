import { describe, expect, it } from 'vitest';
import { metadataValue, withMetadataKey } from './metadata-key';

describe('metadataValue', () => {
    it('reads a key from an object or an array', () => {
        expect(metadataValue({ a: 1 }, 'a')).toBe(1);
        expect(metadataValue([{ b: 2 }, { a: 1 }], 'a')).toBe(1);
        expect(metadataValue(undefined, 'a')).toBeUndefined();
        expect(metadataValue(['a', null], 'a')).toBeUndefined();
    });
});

describe('withMetadataKey', () => {
    it('sets the key in an object, or makes one', () => {
        expect(withMetadataKey({ b: 2 }, 'a', 1)).toEqual({ b: 2, a: 1 });
        expect(withMetadataKey(undefined, 'a', 1)).toEqual({ a: 1 });
    });

    it('sets the key in the item that has it, else the first, and adds no item', () => {
        expect(withMetadataKey([{ b: 2 }, { a: 0 }], 'a', 1)).toEqual([{ b: 2 }, { a: 1 }]);
        expect(withMetadataKey([{ b: 2 }, { c: 3 }], 'a', 1)).toEqual([{ b: 2, a: 1 }, { c: 3 }]);
        expect(withMetadataKey([], 'a', 1)).toEqual([{ a: 1 }]);
    });

    it('leaves metadata of another form', () => {
        expect(withMetadataKey('text', 'a', 1)).toBe('text');
        expect(withMetadataKey(['text'], 'a', 1)).toEqual(['text']);
    });
});
