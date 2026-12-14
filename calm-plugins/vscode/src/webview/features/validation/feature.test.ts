import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Node } from 'reactflow';
import { useCanvasStore } from '../../stores/canvas-store';
import type { CanvasFeatureRuntime } from '../types';
import { validationFeature } from './feature';

const resolve = vi.hoisted(() => vi.fn());
vi.mock('../../stores/sync-bridge', () => ({ requestControlResolve: resolve }));

const drawing = (id: string): Node => ({
    id, type: 'service', position: { x: 0, y: 0 },
    data: { calmId: 'svc', calmType: 'service', label: 'Service', description: 'd', metadata: { 'source-standard-node': 'std' } },
});

describe('Validate action', () => {
    beforeEach(() => {
        useCanvasStore.setState({
            documentControls: {}, flows: [], resolvedRequirements: {}, validationIssues: [],
            standardNodes: [{ id: 'std', controls: { gw: { description: 'Gateway', requirements: [{ 'requirement-url': './gw.json', config: {} }] } } }],
        });
        resolve.mockImplementation((_ref, callback) => callback({
            ok: true,
            parsed: { identity: { controlId: 'gw', name: 'Gateway', description: '' }, properties: {}, schema: { type: 'object', required: ['gateway'] } },
        }));
    });

    it('resolves inherited requirements and marks every drawing without adding the controls', async () => {
        let nodes = [drawing('svc'), drawing('svc-copy')];
        const runtime = {
            getCurrentNodes: () => nodes,
            getCurrentEdges: () => [],
            setNodes: (update: (current: Node[]) => Node[]) => { nodes = update(nodes); },
        } as unknown as CanvasFeatureRuntime;

        validationFeature.toolbarActions![0].execute!(runtime);

        await vi.waitFor(() => expect(useCanvasStore.getState().validationIssues).toContainEqual(
            expect.objectContaining({ severity: 'error', message: expect.stringContaining('gateway') })));
        expect(nodes.map((n) => n.data.validationErrors)).toEqual([1, 1]);
        expect(nodes.map((n) => n.data.controls)).toEqual([undefined, undefined]);
    });
});
