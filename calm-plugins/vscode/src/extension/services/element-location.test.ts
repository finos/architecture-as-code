import { describe, expect, it } from 'vitest';
import { elementAt, locateElement } from './element-location';

const text = `{
  // comments are allowed
  "nodes": [ { "unique-id": "a" }, { "name": "no id" } ],
  "relationships": [ { "unique-id": "a" } ],
  "flows": [ { "unique-id": "f", "transitions": [ { "relationship-unique-id": "a" } ] } ]
}`;
const at = (part: string) => text.indexOf(part);

describe('locateElement', () => {
    it('finds the object of an element of one kind', () => {
        const span = locateElement(text, { kind: 'relationships', id: 'a' })!;
        expect(span.offset).toBeGreaterThan(at('"relationships"'));
        expect(text.slice(span.offset, span.offset + span.length)).toBe('{ "unique-id": "a" }');
    });

    it('finds an element with no unique-id by its place', () => {
        const span = locateElement(text, { kind: 'nodes', id: 'node-1' })!;
        expect(text.slice(span.offset, span.offset + span.length)).toBe('{ "name": "no id" }');
    });

    it.each(['', 'not json', '{"nodes":{}}'])('finds nothing in %j', (input) => {
        expect(locateElement(input, { kind: 'nodes', id: 'a' })).toBeUndefined();
    });
});

describe('elementAt', () => {
    it('gives the element around the offset', () => {
        expect(elementAt(text, at('"no id"'))).toEqual({ kind: 'nodes', id: 'node-1' });
        expect(elementAt(text, at('"relationship-unique-id"'))).toEqual({ kind: 'flows', id: 'f' });
    });

    it('gives nothing between elements', () => {
        expect(elementAt(text, at('// comments'))).toBeUndefined();
    });
});
