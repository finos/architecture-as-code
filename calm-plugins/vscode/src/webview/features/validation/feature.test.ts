import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Node } from 'reactflow';
import { useCanvasStore } from '../../stores/canvas-store';
import type { CanvasFeatureRuntime } from '../types';
import { validationFeature } from './feature';
import { setLastParsedArch } from '../../transforms/calm-editor-transformer';

const resolve = vi.hoisted(() => vi.fn());
const patternSchema = vi.hoisted(() => vi.fn());
vi.mock('../../stores/sync-bridge', () => ({ requestControlResolve: resolve, requestPatternSchema: patternSchema }));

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

    it('validates against the release of the pattern that $schema names', async () => {
        setLastParsedArch({ $schema: './my.pattern.json' });
        patternSchema.mockResolvedValue('https://calm.finos.org/release/1.2/meta/calm.json');
        const runtime = { getCurrentNodes: () => [], getCurrentEdges: () => [], setNodes: vi.fn() } as unknown as CanvasFeatureRuntime;

        validationFeature.toolbarActions![0].execute!(runtime);

        await vi.waitFor(() => expect(useCanvasStore.getState().validationIssues).not.toEqual([]));
        expect(patternSchema).toHaveBeenCalledWith('./my.pattern.json');
        expect(useCanvasStore.getState().validationIssues.filter((i) => i.severity !== 'info')).toEqual([]);
        setLastParsedArch(null);
    });
});
