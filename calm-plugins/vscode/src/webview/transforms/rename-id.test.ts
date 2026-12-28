import { describe, it, expect } from 'vitest';
import { renameId } from './rename-id';

// A number that JavaScript cannot hold, so a value that is written again shows
const file = `{
  "nodes": [
    { "unique-id": "box", "big": 12345678901234567890 },
    { "unique-id": "api", "interfaces": [ { "unique-id": "port", "w": 1.50 } ] },
    { "unique-id": "user" }
  ],
  "relationships": [
    { "unique-id": "in", "relationship-type": { "composed-of": { "container": "box", "nodes": ["api"] } } },
    { "unique-id": "on", "relationship-type": { "deployed-in": { "container": "box", "nodes": ["api"] } } },
    { "unique-id": "use", "relationship-type": { "interacts": { "actor": "user", "nodes": ["api"] } } },
    { "unique-id": "call", "description": "api", "relationship-type": { "connects": {
        "source": { "node": "user" }, "destination": { "node": "api", "interfaces": ["port"] } } } }
  ],
  "flows": [ { "unique-id": "api", "transitions": [ { "relationship-unique-id": "call", "description": "call" } ] } ],
  "metadata": [ { "other": 1 }, { "_layout": { "box": { "x": 1 }, "api": { "x": 2 }, "user": { "x": 3 } } } ]
}`;

/** `file` with `from` changed in each line that `lines` picks. */
const changed = (from: string, to: string, lines: RegExp) => file.split('\n')
    .map((line) => (lines.test(line) ? line.replaceAll(`"${from}"`, `"${to}"`) : line)).join('\n');

describe('renameId', () => {
    it('changes a node where it is named, and its saved position, and nothing else', () => {
        const expected = changed('api', 'service', /nodes|"interfaces"|"destination"|_layout|composed-of|deployed-in|interacts/);

        expect(renameId(file, 'api', 'service')).toBe(expected);
    });

    it('changes a container in its relationships', () => {
        expect(renameId(file, 'box', 'cluster')).toBe(file.replaceAll('"box"', '"cluster"'));
    });

    it('changes an actor', () => {
        expect(renameId(file, 'user', 'admin')).toBe(file.replaceAll('"user"', '"admin"'));
    });

    it('changes a relationship where a flow names it', () => {
        const expected = file.replace('"unique-id": "call"', '"unique-id": "rpc"')
            .replace('"relationship-unique-id": "call"', '"relationship-unique-id": "rpc"');

        expect(renameId(file, 'call', 'rpc')).toBe(expected);
    });

    it('changes an interface where a relationship uses it', () => {
        expect(renameId(file, 'port', 'https')).toBe(file.replaceAll('"port"', '"https"'));
    });

    it('changes the saved position of each drawing of a node in two containers', () => {
        const two = JSON.stringify({
            nodes: ['a', 'b', 'svc'].map((id) => ({ 'unique-id': id })),
            relationships: ['a', 'b'].map((id) => ({ 'unique-id': `in-${id}`, 'relationship-type': { 'deployed-in': { container: id, nodes: ['svc'] } } })),
            metadata: { _layout: { a: {}, b: {}, svc: {}, 'svc__in__a': {} } },
        });

        const layout = (text: string) => Object.keys(JSON.parse(text).metadata._layout);

        expect(layout(renameId(two, 'svc', 'api'))).toEqual(['a', 'b', 'api', 'api__in__a']);
        expect(layout(renameId(two, 'b', 'c'))).toEqual(['a', 'c', 'svc', 'svc__in__a']);
    });

    // Valid, but ambiguous: JSON.parse reads the last of a repeated key
    it.each([
        ['{ "nodes": [ { "unique-id": "old", "unique-id": "a" } ] }', '{ "nodes": [ { "unique-id": "old", "unique-id": "b" } ] }'],
        ['{ "nodes": [], "nodes": [ { "unique-id": "a" } ] }', '{ "nodes": [], "nodes": [ { "unique-id": "b" } ] }'],
        ['{ "nodes": [ { "unique-id": "a" } ], "metadata": { "_layout": {}, "_layout": { "a": 1 } } }',
            '{ "nodes": [ { "unique-id": "b" } ], "metadata": { "_layout": {}, "_layout": { "b": 1 } } }'],
    ])('changes the copy of a repeated key that is read, in %s', (text, expected) => {
        expect(renameId(text, 'a', 'b')).toBe(expected);
    });

    it('takes an ID with characters that JSON escapes', () => {
        const result = renameId(file, 'port', 'a"\\b');

        expect(JSON.parse(result).nodes[1].interfaces[0]['unique-id']).toBe('a"\\b');
    });

    it('drops a saved position that an item which is gone left under the new ID', () => {
        const text = '{ "nodes": [{ "unique-id": "b" }], "metadata": { "_layout": { "b": { "x": 1 }, "ghost": { "x": 9 } } } }';

        expect(renameId(text, 'b', 'ghost')).toBe('{ "nodes": [{ "unique-id": "ghost" }], "metadata": { "_layout": { "ghost": { "x": 1 } } } }');
    });
});
