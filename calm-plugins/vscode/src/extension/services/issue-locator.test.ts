import { describe, expect, it } from 'vitest';
import { createLocator } from './issue-locator';

const text = JSON.stringify({
    nodes: [{ 'unique-id': 'api', name: 5, extra: true }, { 'a/b~c': {} }],
    relationships: [{ connects: { source: {} } }],
}, null, 2);
const locate = createLocator(text);
const underlined = (pointer?: string, property?: string) => {
    const { offset, length } = locate(pointer, property);
    return text.slice(offset, offset + length);
};

describe('createLocator', () => {
    it('underlines a value', () => {
        expect(underlined('/nodes/0/name')).toBe('5');
    });

    it('underlines the key of a property that is not allowed', () => {
        expect(underlined('/nodes/0', 'extra')).toBe('"extra"');
    });

    it('underlines the unique-id of an object, for the object and for what it misses', () => {
        expect(underlined('/nodes/0')).toBe('"api"');
        expect(underlined('/nodes/0/description')).toBe('"api"');
    });

    it('underlines the key of an object with no unique-id', () => {
        expect(underlined('/relationships/0/connects/destination')).toBe('"connects"');
    });

    it('underlines only the first character of an entry with no name', () => {
        expect(underlined('/nodes/1')).toBe('{');
        expect(underlined()).toBe('{');
    });

    it('decodes pointer tokens', () => {
        expect(underlined('/nodes/1/a~1b~0c')).toBe('"a/b~c"');
    });

    it('gives the start of a text with no JSON', () => {
        expect(createLocator('')('/nodes')).toEqual({ offset: 0, length: 0 });
    });
});
