import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Node } from 'reactflow';
import { handleStandardNodeDrop } from './drop';
import { standardSource } from '../../../extension/services/standard-identity';
import { useCanvasStore } from '../../stores/canvas-store';
import { flowToCalm, setLastParsedArch } from '../../transforms/calm-editor-transformer';
import type { StandardNodeDef } from '../../../core/asset-types';
import type { CanvasFeatureDropContext } from '../types';

/** Drops `standard` on an empty canvas and gives the node as the save writes it. */
function drop(standard: Partial<StandardNodeDef>, used: string[] = []) {
    const definition = { id: 'payments', name: 'Payments', controls: {}, nodeType: 'service', ...standard };
    useCanvasStore.setState({ standardNodes: [definition] });
    const addNode = vi.fn<(node: Node) => void>();
    const postMessage = vi.fn();
    const data: Record<string, string> = {
        'application/standard-node-id': definition.id,
        'application/standard-node-source': JSON.stringify(standardSource(definition)),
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
            metadata: { cost: 'x' },
            'definition-id': 'payments',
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

    it.each(['acme:standards:other@1', 'other'])('overwrites the definition-id %s and the older link of a workspace file', (id) => {
        const { saved, postMessage } = drop({ template: { ...template, 'definition-id': id, metadata: { 'source-standard-node': 'other' } } });

        expect(saved['definition-id']).toBe('payments');
        expect(saved).not.toHaveProperty('metadata');
        expect(postMessage).not.toHaveBeenCalled();
    });

    it('writes the older key for a file name that cannot be a definition-id', () => {
        const { saved } = drop({ template, id: 'a:b' });

        expect(saved).not.toHaveProperty('definition-id');
        expect(saved.metadata).toMatchObject({ 'source-standard-node': 'a:b' });
    });

    it('does not let a Hub Standard name a local file', () => {
        const { saved } = drop({ template: { ...template, 'definition-id': 'local' }, namespace: 'acme', id: '42', sha: 'abc' });

        expect(saved).not.toHaveProperty('definition-id');
    });

    it('keeps the Hub definition-id of a Hub Standard that has none of its own, without its identity', () => {
        const { saved, postMessage } = drop({
            template: { ...template, 'definition-id': 'acme:standards:other@1' },
            namespace: 'acme', id: '42', sha: 'abc', hubId: '42', tags: { variant: 'dev' },
        });

        expect(saved['definition-id']).toBe('acme:standards:other@1');
        const message = postMessage.mock.calls[0]![0] as Record<string, unknown>;
        expect(message.curie).toBe('acme:standards:other@1');
        expect(message).not.toHaveProperty('hubId');
        expect(message).not.toHaveProperty('variant');
    });

    it('names the folder and variant of a Hub Standard in the definition-id, not in hub-identity', () => {
        const { saved, postMessage } = drop({
            template: { ...template, metadata: { 'hub-identity': { hubId: 'old' } } },
            namespace: 'acme', sha: 'abc', hubId: 'team/payments', tags: { path: 'team', variant: 'dev' },
        });

        const id = 'acme:standards:payments@abc?path=team&variant=dev';
        expect(saved['definition-id']).toBe(id);
        expect(saved).not.toHaveProperty('metadata');
        expect(postMessage).toHaveBeenCalledWith({ type: 'resolveDefinitionId', nodeId: saved['unique-id'], curie: id });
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
            'definition-id': 'payments',
        });
    });
});

describe('a drag of one of several standards with the same file name', () => {
    const entry = (name: string, namespace?: string): StandardNodeDef =>
        ({ id: 'api', name, controls: {}, nodeType: 'service', namespace, hubId: namespace && '1' });
    const catalogue = [entry('Local'), entry('Team A', 'team-a'), entry('Team B', 'team-b')];

    const dropped = (source: string) => {
        useCanvasStore.setState({ standardNodes: catalogue });
        const addNode = vi.fn<(node: Node) => void>();
        const data: Record<string, string> = { 'application/standard-node-id': 'api', 'application/standard-node-source': source };
        handleStandardNodeDrop({
            dataTransfer: { getData: (type: string) => data[type] ?? '' },
            screenToFlowPosition: (position: { x: number; y: number }) => position,
            usedIds: () => [],
            addNode,
            postMessage: vi.fn(),
            enrichNodeControls: vi.fn(),
            getCurrentNodes: () => [],
        } as unknown as CanvasFeatureDropContext);
        return addNode.mock.calls[0]?.[0].data.label as string | undefined;
    };

    it.each(catalogue)('adds $name', (standard) => {
        expect(dropped(JSON.stringify(standardSource(standard)))).toBe(standard.name);
    });

    it.each(['', 'text', 'null', JSON.stringify({ namespace: 'gone', hubId: '1' })])('adds nothing for the source %j', (source) => {
        expect(dropped(source)).toBeUndefined();
    });

    it('says why when the dragged entry has gone', () => {
        dropped(JSON.stringify({ namespace: 'gone', hubId: '1' }));
        expect(useCanvasStore.getState().rejectedEdit).toEqual([expect.stringContaining('no longer in the palette')]);
        useCanvasStore.setState({ rejectedEdit: null });
    });
});
