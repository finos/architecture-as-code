import { describe, it, expect } from 'vitest';
import type { Edge } from 'reactflow';
import { applyCanvasEdit } from './document-edit';
import { patchJsonText } from './json-text';
import { parseCALMData } from './calm-parser';
import { applyLayoutFromMetadata, flowToCalm, setLastParsedArch } from './calm-editor-transformer';

// Deliberately not in the layout that JSON.stringify gives
const text = `{
    "nodes": [
        { "unique-id": "a", "name": "A", "node-type": "system" },

        { "unique-id": "b", "name": "B", "tags": ["x", "y"] }
    ],
    "relationships": []
}
`;
const doc = JSON.parse(text);
/** What the canvas builds: it adds a description and a layout that the file does not have. */
const drawn = (edit: (d: typeof doc) => void = () => undefined) => {
    const d = structuredClone(doc);
    for (const n of d.nodes) n.description ??= '';
    d.metadata = { _layout: { a: { x: 0, y: 0 }, b: { x: 100, y: 0 } } };
    edit(d);
    return d;
};

describe('applyCanvasEdit', () => {
    it('leaves the text alone when the edit changes nothing', () => {
        expect(applyCanvasEdit(text, drawn(), drawn())).toBe(text);
    });

    it('changes only the value that was edited', () => {
        const result = applyCanvasEdit(text, drawn(), drawn((d) => { d.nodes[1].name = 'Bee'; }));

        expect(result).toBe(text.replace('"name": "B"', '"name": "Bee"'));
    });

    it('records every position once a node moves', () => {
        const result = applyCanvasEdit(text, drawn(), drawn((d) => { d.metadata._layout.b.x = 250; }));

        expect(JSON.parse(result).metadata._layout).toEqual({ a: { x: 0, y: 0 }, b: { x: 250, y: 0 } });
        expect(result.startsWith(text.slice(0, text.indexOf('"relationships"')))).toBe(true);
    });

    it('adds and removes items without reformatting the others', () => {
        const added = applyCanvasEdit(text, drawn(), drawn((d) => { d.nodes.push({ 'unique-id': 'c', name: 'C' }); }));
        const removed = applyCanvasEdit(text, drawn(), drawn((d) => { d.nodes.shift(); }));

        expect(added).toContain('{ "unique-id": "a", "name": "A", "node-type": "system" },\n\n');
        expect(JSON.parse(added).nodes.map((n: { 'unique-id': string }) => n['unique-id'])).toEqual(['a', 'b', 'c']);
        expect(removed).toContain('"nodes": [\n        { "unique-id": "b", "name": "B", "tags": ["x", "y"] }\n    ]');
    });

    it('keeps a node with a duplicate id, which the canvas does not draw', () => {
        const file = JSON.stringify({ nodes: [{ 'unique-id': 'a', name: 'first' }, { 'unique-id': 'a', name: 'second' }] });
        const before = { nodes: [{ 'unique-id': 'a', name: 'first' }] };
        const after = { nodes: [{ 'unique-id': 'a', name: 'renamed' }] };

        expect(JSON.parse(applyCanvasEdit(file, before, after)).nodes.map((n: { name: string }) => n.name))
            .toEqual(['renamed', 'second']);
    });

    it('keeps metadata that is neither an object nor a list of objects', () => {
        const file = JSON.stringify({ nodes: [], metadata: 'text' });

        const result = applyCanvasEdit(file, { nodes: [], metadata: 'text' },
            { nodes: [{ 'unique-id': 'a' }], metadata: 'text' });

        expect(JSON.parse(result).metadata).toBe('text');
    });

    it('writes a document into a blank file', () => {
        expect(JSON.parse(applyCanvasEdit('', { nodes: [] }, { nodes: [{ 'unique-id': 'a' }] })).nodes).toHaveLength(1);
    });

    it('fails for text that is not JSON, so that it is never replaced', () => {
        expect(() => applyCanvasEdit('{ "nodes": [', { nodes: [] }, { nodes: [1] })).toThrow();
    });
});

describe('patchJsonText', () => {
    it('keeps CRLF line endings', () => {
        const result = patchJsonText('{\r\n  "a": 1\r\n}\r\n', { a: 1, b: { c: 2 } });

        expect(result).toBe('{\r\n  "a": 1,\r\n  "b": {\r\n    "c": 2\r\n  }\r\n}\r\n');
    });

    it('keeps a one-line document on one line', () => {
        expect(patchJsonText('{"a":[1]}', { a: [1, 2] })).toBe('{"a":[1,2]}');
    });

    it('fills an empty object and empties a full one', () => {
        expect(patchJsonText('{}', { a: 1 })).toBe('{"a": 1}');
        expect(patchJsonText('{\n  "a": 1\n}', {})).toBe('{}');
    });
});

describe('applyCanvasEdit: relationships with no unique-id', () => {
    const connects = { 'relationship-type': { connects: { source: { node: 'a' }, destination: { node: 'b' } } } };
    const deployedIn = { 'relationship-type': { 'deployed-in': { container: 'c', nodes: ['a'] } } };
    const file = { nodes: [{ 'unique-id': 'a' }, { 'unique-id': 'b' }, { 'unique-id': 'c' }], relationships: [deployedIn, connects] };

    const edited = (change: (drawing: ReturnType<typeof parseCALMData>) => void) => {
        setLastParsedArch(file);
        const drawing = parseCALMData(file);
        const before = flowToCalm(drawing.nodes, drawing.edges, {}, []);
        change(drawing);
        const after = flowToCalm(drawing.nodes, drawing.edges, {}, []);
        return JSON.parse(applyCanvasEdit(JSON.stringify(file), before, after)).relationships;
    };

    it('changes the line of the relationship, and adds no ID', () => {
        const result = edited((d) => { d.edges[0].data.lineStyle = 'dashed'; });

        expect(result).toEqual([deployedIn, { ...connects, metadata: { _style: { 'line-style': 'dashed' } } }]);
    });

    it('keeps list metadata as a list when the line changes', () => {
        const listed = { ...connects, metadata: [{ owner: 'payments' }] };
        const withList = { nodes: file.nodes, relationships: [deployedIn, listed] };
        setLastParsedArch(withList);
        const { nodes, edges } = parseCALMData(withList);
        const before = flowToCalm(nodes, edges, {}, []);
        edges[0].data.lineStyle = 'dashed';

        const result = JSON.parse(applyCanvasEdit(JSON.stringify(withList), before, flowToCalm(nodes, edges, {}, [])));

        expect(result.relationships[1].metadata).toEqual([{ owner: 'payments', _style: { 'line-style': 'dashed' } }]);
    });

    it('keeps the metadata of a line whose unique-id is the fallback ID of another relationship', () => {
        // The containment has no unique-id, and comes second: its fallback ID is `edge-1`
        const clash = { nodes: file.nodes, relationships: [{ ...connects, 'unique-id': 'edge-1', metadata: [{ owner: 'payments' }] }, deployedIn] };
        setLastParsedArch(clash);
        const { nodes, edges } = parseCALMData(clash);
        const before = flowToCalm(nodes, edges, {}, []);
        edges[0].data.lineStyle = 'dashed';

        const result = JSON.parse(applyCanvasEdit(JSON.stringify(clash), before, flowToCalm(nodes, edges, {}, [])));

        expect(result.relationships[0].metadata).toEqual([{ owner: 'payments', _style: { 'line-style': 'dashed' } }]);
        expect(result.relationships[1]).toEqual(deployedIn);
    });

    it('removes a deleted line, and keeps the containment', () => {
        expect(edited((d) => { d.edges = []; })).toEqual([deployedIn]);
    });

    /** Deletes the first of two lines, writes, then makes a second edit to the other. */
    const deleteThen = (second: (edges: Edge[]) => Edge[]) => {
        const rel = (source: string, destination: string) =>
            ({ 'relationship-type': { connects: { source: { node: source }, destination: { node: destination } } } });
        const two = { nodes: file.nodes, relationships: [rel('a', 'b'), rel('b', 'c')] };
        setLastParsedArch(two);
        const { nodes, edges } = parseCALMData(two);
        const left = edges.slice(1);
        const loaded = flowToCalm(nodes, edges, {}, []);
        const deleted = flowToCalm(nodes, left, {}, []);
        const first = applyCanvasEdit(JSON.stringify(two), loaded, deleted);
        const result = applyCanvasEdit(first, deleted, flowToCalm(nodes, second(left), {}, []));
        return { rel: rel('b', 'c'), relationships: JSON.parse(result).relationships ?? [] };
    };

    it('restyles the line that moved up after a deletion', () => {
        const { rel, relationships } = deleteThen((edges) => edges.map((e) => ({ ...e, data: { ...e.data, lineStyle: 'dashed' } })));

        expect(relationships).toEqual([{ ...rel, metadata: { _style: { 'line-style': 'dashed' } } }]);
    });

    it('deletes the line that moved up after a deletion', () => {
        expect(deleteThen(() => []).relationships).toEqual([]);
    });
});

describe('applyCanvasEdit: array metadata', () => {
    const file = { nodes: [{ 'unique-id': 'a', name: 'A' }, { 'unique-id': 'c', name: 'C' }], metadata: [{ owner: 'payments' }] };

    it('keeps the list when a node moves, and reads the position and an empty container back', () => {
        setLastParsedArch(file);
        const { nodes } = parseCALMData(file);
        const before = flowToCalm(nodes, [], {}, []);
        const moved = nodes.map((n) => (n.id === 'a' ? { ...n, position: { x: 40, y: 50 } }
            : { ...n, type: 'container', data: { ...n.data, containmentType: 'composed-of' } }));

        const result = JSON.parse(applyCanvasEdit(JSON.stringify(file), before, flowToCalm(moved, [], {}, [])));

        expect(result.metadata).toHaveLength(1);
        expect(result.metadata[0]).toMatchObject({ owner: 'payments', _layout: { a: { x: 40, y: 50 }, c: { container: 'composed-of' } } });
        const reloaded = parseCALMData(result).nodes;
        expect(applyLayoutFromMetadata(reloaded, result.metadata).find((n) => n.id === 'a')!.position).toEqual({ x: 40, y: 50 });
        expect(reloaded.find((n) => n.id === 'c')!.type).toBe('container');
    });

    it('writes nothing for an unchanged document', () => {
        setLastParsedArch(file);
        const { nodes } = parseCALMData(file);
        const text = JSON.stringify(file);

        expect(applyCanvasEdit(text, flowToCalm(nodes, [], {}, []), flowToCalm(nodes, [], {}, []))).toBe(text);
    });
});

describe('applyCanvasEdit: nodes with no unique-id', () => {
    it('renames the node that moved up after a deletion', () => {
        const file = JSON.stringify({ nodes: [{ 'node-type': 'database' }, { 'node-type': 'system' }] });
        const second = { 'unique-id': 'node-1', 'node-type': 'system', name: 'node-1', description: '' };
        // The canvas still calls the second node `node-1` after the first has gone
        const result = applyCanvasEdit(
            applyCanvasEdit(file, { nodes: [{ 'unique-id': 'node-0', 'node-type': 'database', name: 'node-0' }, second] }, { nodes: [second] }),
            { nodes: [second] },
            { nodes: [{ ...second, name: 'Orders' }] },
        );

        expect(JSON.parse(result).nodes).toEqual([{ 'node-type': 'system', name: 'Orders' }]);
    });

    it.each([
        ['looks like a temporary ID', 'node-1'],
        ['is null', null],
    ])('renames a node whose name %s, and adds no second node', (_case, name) => {
        const file = { nodes: [{ 'unique-id': 'a', name: 'A' }, { name }] };
        setLastParsedArch(file);
        const { nodes, edges } = parseCALMData(file);
        const renamed = nodes.map((n) => (n.id === 'node-1' ? { ...n, data: { ...n.data, label: 'Orders' } } : n));

        const result = applyCanvasEdit(JSON.stringify(file), flowToCalm(nodes, edges, {}, []), flowToCalm(renamed, edges, {}, []));

        expect(JSON.parse(result).nodes).toEqual([file.nodes[0], { name: 'Orders' }]);
    });
});
