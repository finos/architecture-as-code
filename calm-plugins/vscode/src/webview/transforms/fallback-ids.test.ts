import { describe, expect, it } from 'vitest';
import { elementAt } from '../../extension/services/element-location';
import { buildModelTree } from '../panels/model-tree';
import { flowToCalm, setLastParsedArch } from './calm-editor-transformer';
import { parseCALMData } from './calm-parser';
import { applyCanvasEdit } from './document-edit';
import { fallbackIds, fallbackRelationshipId } from './fallback-ids';

const node = (id?: string) => ({ ...(id ? { 'unique-id': id } : {}), 'node-type': 'system', name: 'n', description: 'n' });
const connects = (source: string, destination: string, id?: string) =>
    ({ ...(id ? { 'unique-id': id } : {}), 'relationship-type': { connects: { source: { node: source }, destination: { node: destination } } } });

// The second node and the second relationship have no ID, and the first ones use the ID that each would get
const file = {
    nodes: [node('node-1'), node(), node('c'), node('d')],
    relationships: [connects('node-1', 'c', 'edge-1'), connects('c', 'd')],
};

describe('fallbackIds', () => {
    it('skips the IDs that the list uses', () => {
        const items = [{ 'unique-id': 'edge-1' }, {}, { 'unique-id': 'edge-1-2' }, {}];

        expect(fallbackIds(items, fallbackRelationshipId)).toEqual(['edge-0', 'edge-1-3', 'edge-2', 'edge-3']);
    });
});

describe('a generated ID that is also a unique-id in the file', () => {
    it('draws each node and line', () => {
        const { nodes, edges } = parseCALMData(file);

        expect(nodes.map((n) => n.id).sort()).toEqual(['c', 'd', 'node-1', 'node-1-2']);
        expect(edges.map((e) => e.id).sort()).toEqual(['edge-1', 'edge-1-2']);
    });

    it('writes an edit of each line to that relationship', () => {
        for (const [line, index] of [['edge-1', 0], ['edge-1-2', 1]] as const) {
            setLastParsedArch(file);
            const { nodes, edges } = parseCALMData(file);
            const before = flowToCalm(nodes, edges, {}, []);
            edges.find((e) => e.id === line)!.data.lineStyle = 'dashed';

            const result = JSON.parse(applyCanvasEdit(JSON.stringify(file), before, flowToCalm(nodes, edges, {}, [])));

            const expected = file.relationships.map((r, i) => (i === index ? { ...r, metadata: { _style: { 'line-style': 'dashed' } } } : r));
            expect(result).toEqual({ ...file, relationships: expected });
        }
    });

    it('gives the model tree and the editor the same IDs as the canvas', () => {
        const text = JSON.stringify(file);
        const [nodes, relationships] = buildModelTree(text);

        expect(nodes!.items.map((i) => i.id)).toEqual(['node-1', 'node-1-2', 'c', 'd']);
        expect(relationships!.items.map((i) => i.id)).toEqual(['edge-1', 'edge-1-2']);
        expect(elementAt(text, text.lastIndexOf('"connects"'))).toEqual({ kind: 'relationships', id: 'edge-1-2' });
    });
});

describe('a generated ID and the lines of an interaction', () => {
    const withTargets = (...targets: string[]) => ({
        nodes: [node('a'), node('b'), node('c'), node('d')],
        relationships: [
            connects('c', 'd', 'edge-1'),
            { 'relationship-type': { interacts: { actor: 'a', nodes: targets } } },
            connects('b', 'd', 'edge-1-2#b'),
        ],
    });
    const interaction = (text: string) => elementAt(text, text.indexOf('"interacts"'));

    it('gives each line its own ID', () => {
        const { edges } = parseCALMData(withTargets('b'));

        expect(new Set(edges.map((edge) => edge.id)).size).toBe(3);
    });

    it('is the same in the canvas, the model tree and the editor, also after a target goes', () => {
        const before = withTargets('b', 'c');
        const { edges } = parseCALMData(before);
        const relId = edges.find((edge) => edge.data.calmVariant === 'interacts')!.data.calmRelId;

        for (const file of [before, withTargets('c')]) {
            const text = JSON.stringify(file);
            expect(buildModelTree(text)[1]!.items[1]!.id).toBe(relId);
            expect(interaction(text)).toEqual({ kind: 'relationships', id: relId });
        }
    });
});
