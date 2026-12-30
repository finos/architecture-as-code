import { describe, expect, it } from 'vitest';
import { nodeTemplateOf } from './node-template';

const node = { 'node-type': 'service', name: 'Payments' };
const other = { 'node-type': 'system', name: 'Old' };

describe('nodeTemplateOf', () => {
    it('reads a node Standard', () => {
        expect(nodeTemplateOf({ $id: 'x', default: node })).toBe(node);
    });

    it('reads a one-node architecture', () => {
        expect(nodeTemplateOf({ nodes: [node] })).toBe(node);
    });

    it('prefers `default` when a file has both', () => {
        expect(nodeTemplateOf({ default: node, nodes: [other] })).toBe(node);
    });

    it.each([undefined, null, 'text', [], {}, { nodes: [] }, { nodes: ['text'] }, { nodes: {} }, { default: { colour: 'red' } }])(
        'finds no node in %j', (content) => {
            expect(nodeTemplateOf(content)).toBeUndefined();
        });
});
