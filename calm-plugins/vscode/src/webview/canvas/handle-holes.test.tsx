import { describe, expect, it } from 'vitest';
import { internalsSymbol, type Node } from 'reactflow';
import { holesPath } from './handle-holes';

const handle = (x: number, y: number) => ({ x, y, width: 10, height: 10 });
const node = (type: string, x: number, y: number) => ({
    id: `${type}-${x}`, type, data: {}, position: { x: 0, y: 0 }, positionAbsolute: { x, y },
    [internalsSymbol]: { handleBounds: { source: [handle(45, 95)], target: [handle(45, -5)] } },
}) as unknown as Node;
const holes = (d: string) => d.match(/M[^M]+/g)!.slice(1);

describe('holesPath', () => {
    it('cuts a hole at each connection point of a container, where the container is', () => {
        const d = holesPath([node('container', 100, 200)]);

        expect(holes(d)).toEqual([
            'M145,300a5,5 0 1,0 10,0a5,5 0 1,0 -10,0Z',
            'M145,200a5,5 0 1,0 10,0a5,5 0 1,0 -10,0Z',
        ]);
    });

    it('cuts no hole for another node, or for a node that is not measured yet', () => {
        const unmeasured = { id: 'new', type: 'container', data: {}, position: { x: 0, y: 0 } } as Node;

        expect(holes(holesPath([node('custom', 0, 0), unmeasured]))).toEqual([]);
    });
});
