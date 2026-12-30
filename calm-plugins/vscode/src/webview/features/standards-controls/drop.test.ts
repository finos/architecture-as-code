import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Node } from 'reactflow';
import { handleStandardNodeDrop } from './drop';
import { useCanvasStore } from '../../stores/canvas-store';
import { flowToCalm, setLastParsedArch } from '../../transforms/calm-editor-transformer';
import type { StandardNodeDef } from '../../../core/asset-types';
import type { CanvasFeatureDropContext } from '../types';

/** Drops `standard` on an empty canvas and gives the node as the save writes it. */
function drop(standard: Partial<StandardNodeDef>, used: string[] = []) {
    const definition = { id: 'payments', name: 'Payments', behaviour: 'create-node', controls: {}, nodeType: 'service', ...standard };
    useCanvasStore.setState({ standardNodes: [definition] });
    const addNode = vi.fn<(node: Node) => void>();
    const postMessage = vi.fn();
    const data: Record<string, string> = {
        'application/standard-node-id': definition.id,
        'application/standard-node-behaviour': definition.behaviour,
    };
    handleStandardNodeDrop({
        dataTransfer: { getData: (type: string) => data[type] ?? '' },
        screenToFlowPosition: (position: { x: number; y: number }) => position,
        clientX: 0,
        clientY: 0,
        usedIds: () => used,
        addNode,
        postMessage,
        enrichNodeControls: vi.fn(),
        getCurrentNodes: () => [],
    } as unknown as CanvasFeatureDropContext);
    setLastParsedArch(null);
    return { saved: flowToCalm([addNode.mock.calls[0]![0]], []).nodes![0]!, postMessage };
}

const template = {
    'unique-id': 'payments',
    'node-type': 'service',
    name: 'Payments',
    description: 'Processes payments',
    owner: 'payments-team',
    details: { 'detailed-architecture': 'payments.json' },
    interfaces: [{ 'unique-id': 'https', port: 443 }, { 'unique-id': 'grpc' }],
    metadata: { 'standard-node-behaviour': 'create-node', 'standard-node-type': 'infrastructure', cost: 'x' },
};

afterEach(() => useCanvasStore.setState({ standardNodes: [] }));

describe('handleStandardNodeDrop', () => {
    it('copies the whole node, with a new ID', () => {
        const { saved, postMessage } = drop({ template });

        expect(saved).toEqual({
            ...template,
            'unique-id': expect.stringMatching(/^service-\d+$/),
            metadata: { cost: 'x', 'source-standard-node': 'payments' },
        });
        expect(postMessage).not.toHaveBeenCalled();
    });

    it('gives an interface a new ID only when the file has that ID', () => {
        const { saved } = drop({ template }, ['https']);

        expect(saved.interfaces).toEqual([{ 'unique-id': 'https-1', port: 443 }, { 'unique-id': 'grpc' }]);
    });

    it('copies the whole node of a Hub Standard and records its origin', () => {
        const { saved, postMessage } = drop({ template, namespace: 'acme', sha: 'abc' });

        expect(saved).toMatchObject({ owner: 'payments-team', 'definition-id': 'acme:standards:payments@abc' });
        expect(saved.metadata).toEqual({ cost: 'x' });
        expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({ curie: 'acme:standards:payments@abc' }));
    });

    it('ignores a Hub template that is not an object', () => {
        const { saved } = drop({ template: 'text' as never, namespace: 'acme', sha: 'abc' });

        expect(saved).not.toHaveProperty('0');
        expect(saved.name).toBe('Payments');
    });

    it('makes a node from the palette entry when the Standard holds none', () => {
        const { saved } = drop({ template: null, description: 'From the palette' });

        expect(saved).toEqual({
            'unique-id': expect.any(String),
            'node-type': 'service',
            name: 'Payments',
            description: 'From the palette',
            interfaces: [],
            metadata: { 'source-standard-node': 'payments' },
        });
    });
});
