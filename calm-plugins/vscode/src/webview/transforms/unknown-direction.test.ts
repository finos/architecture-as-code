import { describe, expect, it } from 'vitest';
import { flowToCalm, setLastParsedArch } from './calm-editor-transformer';
import { parseCALMData } from './calm-parser';
import { applyCanvasEdit } from './document-edit';

const node = (id: string) => ({ 'unique-id': id, 'node-type': 'system', name: id, description: id });
const file = {
    nodes: [node('a'), node('b')],
    relationships: [{ 'unique-id': 'r', 'relationship-type': { connects: { source: { node: 'a' }, destination: { node: 'b' } } }, metadata: { direction: 'inbound' } }],
};

const edited = (change: (data: Record<string, unknown>) => void) => {
    setLastParsedArch(file);
    const { nodes, edges } = parseCALMData(file);
    const before = flowToCalm(nodes, edges, {}, []);
    change(edges[0]!.data);
    return JSON.parse(applyCanvasEdit(JSON.stringify(file), before, flowToCalm(nodes, edges, {}, []))).relationships[0].metadata;
};

describe('a direction that the canvas does not know', () => {
    it('is what the line holds, and is drawn from source to target', () => {
        const [edge] = parseCALMData(file).edges;

        expect(edge!.data.direction).toBe('inbound');
        expect([!!edge!.markerStart, !!edge!.markerEnd]).toEqual([false, true]);
    });

    it('stays when the line changes', () => {
        expect(edited((data) => { data.lineStyle = 'dashed'; })).toEqual({ direction: 'inbound', _style: { 'line-style': 'dashed' } });
    });

    it('is removed when the user picks source to target', () => {
        expect(edited((data) => { data.direction = 'source-to-target'; })).toBeUndefined();
    });
});
