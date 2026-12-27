import { describe, expect, it } from 'vitest';
import { findIdProblems } from '../../core/ids';
import { addMissingIds } from './add-ids';

describe('addMissingIds', () => {
    it('gives a node the ID that the canvas draws it with, and other items the prefix of new ones', () => {
        const added = JSON.parse(addMissingIds(JSON.stringify({
            nodes: [{ 'unique-id': 'a' }, { name: 'b', interfaces: [{}] }],
            relationships: [{}],
            flows: [{}],
        })));

        expect(added.nodes[1]).toEqual({ 'unique-id': 'node-1', name: 'b', interfaces: [{ 'unique-id': 'iface-1' }] });
        expect(added.relationships[0]['unique-id']).toBe('rel-1');
        expect(added.flows[0]['unique-id']).toBe('flow-1');
    });

    it('never gives an ID that the document has', () => {
        const added = addMissingIds(JSON.stringify({
            nodes: [{ 'unique-id': 'x', interfaces: [{ 'unique-id': 'node-1' }] }, {}],
            relationships: [{ 'unique-id': 'rel-2' }, { 'unique-id': '' }],
        }));

        expect(findIdProblems(JSON.parse(added))).toBeNull();
        expect(JSON.parse(added).nodes[1]['unique-id']).toBe('node-1-2');
        expect(JSON.parse(added).relationships[1]['unique-id']).toBe('rel-2-2');
    });

    it('keeps the formatting of the file', () => {
        const text = '{\n    "nodes": [\n        {\n            "name": "a"\n        }\n    ]\n}\n';

        expect(addMissingIds(text)).toBe(text.replace('"name"', '"unique-id": "node-0",\n            "name"'));
    });
});
