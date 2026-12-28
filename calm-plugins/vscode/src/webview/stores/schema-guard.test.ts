import { beforeEach, describe, expect, it } from 'vitest';
import { useCanvasStore } from './canvas-store';
import { acceptEdit } from './schema-guard';

const node = { 'unique-id': 'a', 'node-type': 'service', name: 'a', description: 'a' };
const { name: _, ...nameless } = node;
const doc = (...nodes: object[]) => JSON.stringify({ nodes });
const rejected = () => useCanvasStore.getState().rejectedEdit;

describe('acceptEdit', () => {
    beforeEach(() => useCanvasStore.setState({ rejectedEdit: null, schemaOptions: { localSchemas: [] } }));

    it('refuses an edit that makes a valid document fail the schema, and says why', () => {
        expect(acceptEdit(doc(node), doc(nameless))).toBe(false);
        expect(rejected()).toEqual([expect.stringContaining('"name"')]);
    });

    it.each([null, '', '  '])('protects a blank file (%j)', (before) => {
        expect(acceptEdit(before, doc(nameless))).toBe(false);
    });

    it('takes every edit to a document that already fails, also one that adds an error', () => {
        expect(acceptEdit(doc(nameless), doc(nameless, { ...nameless, 'unique-id': 'b' }))).toBe(true);
    });

    it('refuses an ID that another item has, also in a document that fails the schema', () => {
        expect(acceptEdit(doc(nameless), doc(nameless, nameless))).toBe(false);
        expect(rejected()).toEqual(['duplicate unique-id "a"']);
    });

    it('clears an earlier refusal', () => {
        acceptEdit(doc(node), doc(nameless));
        expect(acceptEdit(doc(node), doc(node))).toBe(true);
        expect(rejected()).toBeNull();
    });

    it("does not block on the canvas's own checks", () => {
        const dangling = JSON.stringify({
            nodes: [node],
            relationships: [{ 'unique-id': 'r', 'relationship-type': { connects: { source: { node: 'a' }, destination: { node: 'x' } } } }],
        });
        expect(acceptEdit(doc(node), dangling)).toBe(true);
    });

    it("checks against the pattern's release only for the document that names it", () => {
        useCanvasStore.setState({ schemaOptions: {
            ref: './p.json', patternSchema: 'https://calm.finos.org/release/1.3/meta/calm.json', localSchemas: [],
        } });
        const grpc = ($schema: string) => JSON.stringify({
            $schema, nodes: [node],
            relationships: [{ 'unique-id': 'r', protocol: 'gRPC', 'relationship-type': { connects: { source: { node: 'a' }, destination: { node: 'a' } } } }],
        });
        expect(acceptEdit(null, grpc('./p.json'))).toBe(false);
        expect(acceptEdit(null, grpc('./other.json'))).toBe(true);
    });

    it('never blocks when the check itself fails', () => {
        expect(acceptEdit(doc(node), '{')).toBe(true);
    });
});
