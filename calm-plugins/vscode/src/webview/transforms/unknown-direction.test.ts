import { describe, expect, it } from 'vitest';
import { flowToCalm, setLastParsedArch } from './calm-editor-transformer';
import { parseCALMData } from './calm-parser';
import { applyCanvasEdit } from './document-edit';

const node = (id: string) => ({ 'unique-id': id, 'node-type': 'system', name: id, description: id });

const edited = (metadata: unknown, change: (data: Record<string, unknown>) => void) => {
    const file = {
        nodes: [node('a'), node('b')],
        relationships: [{ 'unique-id': 'r', 'relationship-type': { connects: { source: { node: 'a' }, destination: { node: 'b' } } }, metadata }],
    };
    setLastParsedArch(file);
    const { nodes, edges } = parseCALMData(file);
    const before = flowToCalm(nodes, edges, {}, []);
    change(edges[0]!.data);
    return JSON.parse(applyCanvasEdit(JSON.stringify(file), before, flowToCalm(nodes, edges, {}, []))).relationships[0].metadata;
};

describe('a direction that the canvas does not write', () => {
    it.each([
        ['object', { owner: 'a', direction: 'inbound' }, { owner: 'a', direction: 'inbound', _style: { 'line-style': 'dashed' } }],
        ['list', [{ direction: 'inbound' }], [{ direction: 'inbound', _style: { 'line-style': 'dashed' } }]],
    ])('stays in %s metadata when the line changes', (_form, metadata, expected) => {
        expect(edited(metadata, (data) => { data.lineStyle = 'dashed'; })).toEqual(expected);
    });
});
