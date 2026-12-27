import { describe, expect, it } from 'vitest';
import { findIdProblems, idsIn } from './ids';

const node = (id?: unknown, interfaces: unknown[] = []) => ({ ...(id === undefined ? {} : { 'unique-id': id }), interfaces });
const iface = (id?: string) => (id === undefined ? {} : { 'unique-id': id });

describe('findIdProblems', () => {
    it('finds none when each item has its own ID, also for a flow with the ID of a node', () => {
        expect(findIdProblems({ nodes: [node('a', [iface('a-http')])], relationships: [{ 'unique-id': 'r' }], flows: [{ 'unique-id': 'a' }] })).toBeNull();
    });

    it.each([null, undefined, 'text', [], { nodes: 'text' }, { nodes: [null, 1] }])('takes %j', (document) => {
        expect(findIdProblems(document)).toBeNull();
    });

    it('counts the items with no ID, of each kind', () => {
        expect(findIdProblems({ nodes: [node(undefined, [iface()]), node('')], relationships: [{}], flows: [{}] }))
            .toEqual({ missing: 5, invalid: [] });
    });

    it('names an ID that nodes, interfaces and relationships share, and a repeated flow ID', () => {
        const document = {
            nodes: [node('a', [iface('http')]), node('b', [iface('http')])],
            relationships: [{ 'unique-id': 'a' }],
            flows: [{ 'unique-id': 'f' }, { 'unique-id': 'f' }],
        };

        expect(findIdProblems(document)!.invalid).toEqual(['http', 'a', 'f']);
    });

    it('names an ID that is not text', () => {
        expect(findIdProblems({ nodes: [node(5)] })).toEqual({ missing: 0, invalid: ['5'] });
    });

    it('lists every ID', () => {
        expect([...idsIn({ nodes: [node('a', [iface('i')])], relationships: [{ 'unique-id': 'r' }] })]).toEqual(['a', 'i', 'r']);
    });
});
