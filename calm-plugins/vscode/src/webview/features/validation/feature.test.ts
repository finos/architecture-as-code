import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Node } from 'reactflow';
import { useCanvasStore } from '../../stores/canvas-store';
import type { CanvasFeatureRuntime } from '../types';
import { validationFeature } from './feature';
import { setLastParsedArch } from '../../transforms/calm-editor-transformer';

const resolve = vi.hoisted(() => vi.fn());
const schemas = vi.hoisted(() => vi.fn());
vi.mock('../../stores/sync-bridge', () => ({ requestControlResolve: resolve, requestSchemas: schemas }));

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
        schemas.mockResolvedValue({ localSchemas: [] });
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
        schemas.mockResolvedValue({ patternSchema: 'https://calm.finos.org/release/1.2/meta/calm.json', localSchemas: [] });
        const runtime = { getCurrentNodes: () => [], getCurrentEdges: () => [], setNodes: vi.fn() } as unknown as CanvasFeatureRuntime;

        validationFeature.toolbarActions![0].execute!(runtime);

        await vi.waitFor(() => expect(useCanvasStore.getState().validationIssues).not.toEqual([]));
        expect(schemas).toHaveBeenCalledWith('./my.pattern.json');
        expect(useCanvasStore.getState().validationIssues.filter((i) => i.severity !== 'info')).toEqual([]);
        setLastParsedArch(null);
    });

    it('discards the result of a request that a newer one has replaced', async () => {
        let finishFirst!: () => void;
        const release = 'https://calm.finos.org/release/1.2/meta/calm.json';
        schemas.mockReturnValueOnce(new Promise((done) => { finishFirst = () => done({ patternSchema: release, localSchemas: [] }); }));
        schemas.mockResolvedValueOnce({ patternSchema: release, localSchemas: [] });
        const runtime = () => ({ getCurrentNodes: () => [], getCurrentEdges: () => [], setNodes: vi.fn() });
        const [first, second] = [runtime(), runtime()];

        setLastParsedArch({ $schema: './first.pattern.json' });
        validationFeature.toolbarActions![0].execute!(first as unknown as CanvasFeatureRuntime);
        setLastParsedArch({ $schema: './second.pattern.json' });
        validationFeature.toolbarActions![0].execute!(second as unknown as CanvasFeatureRuntime);
        await vi.waitFor(() => expect(second.setNodes).toHaveBeenCalled());
        const afterSecond = useCanvasStore.getState().validationIssues;

        finishFirst();
        await new Promise((done) => setTimeout(done, 0));

        expect(first.setNodes).not.toHaveBeenCalled();
        expect(useCanvasStore.getState().validationIssues).toBe(afterSecond);
        setLastParsedArch(null);
    });
});
