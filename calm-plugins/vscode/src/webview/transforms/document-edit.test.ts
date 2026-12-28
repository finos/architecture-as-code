import { describe, it, expect } from 'vitest';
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


describe('applyCanvasEdit: a rename (#4336)', () => {
    // A number that JavaScript cannot hold, so a value that is written again shows
    const file = `{ "nodes": [ { "unique-id": "n",
    "interfaces": [
        { "unique-id": "if-1", "big": 12345678901234567890, "w": 1.50 },

        { "unique-id": "if-2" }
    ],
    "metadata": { "old": { "big": 12345678901234567890 }, "last": 1 } } ],
  "relationships": [ { "unique-id": "r", "uses": ["if-1"] } ] }`;
    type Doc = { nodes: { interfaces: Record<string, unknown>[]; metadata: Record<string, unknown> }[]; relationships: { uses: string[] }[] };
    const edited = (edit: (d: Doc) => void, before: Doc = JSON.parse(file)) => {
        const after = structuredClone(before);
        edit(after);
        return applyCanvasEdit(file, before, after);
    };

    it.each([[0, 'if-1'], [1, 'if-2']])('changes only the unique-id of item %i', (i, id) => {
        expect(edited((d) => { d.nodes[0].interfaces[i]['unique-id'] = 'new'; }))
            .toBe(file.replace(`"unique-id": "${id}"`, '"unique-id": "new"'));
    });

    it('changes the references with the unique-id, and nothing else', () => {
        const result = edited((d) => { d.nodes[0].interfaces[0]['unique-id'] = 'new'; d.relationships[0].uses = ['new']; });

        expect(result).toBe(file.replaceAll('"if-1"', '"new"'));
    });

    it('changes only the name of an entry, which keeps its place', () => {
        const result = edited((d) => {
            const { old, last } = d.nodes[0].metadata;
            d.nodes[0].metadata = { last, renamed: old };
        });

        expect(result).toBe(file.replace('"old":', '"renamed":'));
    });

    it('keeps what the canvas does not draw of a renamed entry', () => {
        const drawn: Doc = JSON.parse(file);
        delete drawn.nodes[0].interfaces[0].w;
        delete (drawn.nodes[0].metadata.old as Record<string, unknown>).big;

        const item = edited((d) => { d.nodes[0].interfaces[0]['unique-id'] = 'new'; }, drawn);
        const entry = edited((d) => { d.nodes[0].metadata = { last: 1, renamed: d.nodes[0].metadata.old }; }, drawn);

        expect(item).toBe(file.replace('"unique-id": "if-1"', '"unique-id": "new"'));
        expect(entry).toBe(file.replace('"old":', '"renamed":'));
    });

    it('does not take a different value for a rename', () => {
        const result = edited((d) => { d.nodes[0].metadata = { last: 1, other: 2 }; });

        expect(JSON.parse(result).nodes[0].metadata).toEqual({ last: 1, other: 2 });
    });

    it('takes a new name that Object.prototype has too', () => {
        const result = edited((d) => { d.nodes[0].metadata = { last: 1, toString: d.nodes[0].metadata.old }; });

        expect(result).toBe(file.replace('"old":', '"toString":'));
    });
});
