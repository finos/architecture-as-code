import { describe, it, expect } from 'vitest';
import type { Node } from 'reactflow';
import { containerAt, dropTargetAt, makeContainment, otherContainmentType, joinTypeOf, pointerOf } from './containment';

const container = (id: string, x: number, y: number, extra: Partial<Node> = {}): Node =>
    ({ id, type: 'container', position: { x, y }, width: 100, height: 100, data: {}, ...extra });

describe('containerAt', () => {
    it('gives the container drawn on top: the deepest, then the last', () => {
        const nodes = [
            container('C', 0, 0, { width: 300, height: 300 }),
            container('N', 50, 50, { parentId: 'C', zIndex: 1 }),
            // Added later from the palette, at the top level: last, but drawn under N
            container('P', 60, 60),
        ];

        expect(containerAt({ x: 70, y: 70 }, nodes)?.id).toBe('N');
        expect(containerAt({ x: 155, y: 155 }, nodes)?.id).toBe('P');
        expect(containerAt({ x: 10, y: 10 }, nodes)?.id).toBe('C');
        expect(containerAt({ x: 500, y: 500 }, nodes)).toBeUndefined();
    });

    it('ignores nodes that are not containers', () => {
        expect(containerAt({ x: 10, y: 10 }, [{ ...container('n', 0, 0), type: 'service' }])).toBeUndefined();
    });
});

const plain = (id: string, x: number, y: number, extra: Partial<Node> = {}): Node =>
    ({ id, type: 'service', position: { x, y }, width: 100, height: 40, data: { calmId: id }, ...extra });

describe('dropTargetAt', () => {
    const dragged = plain('a', 500, 500);
    const excluded = new Set(['a']);

    it('gives a plain node that the point is in', () => {
        expect(dropTargetAt({ x: 150, y: 120 }, [plain('b', 100, 100), dragged], excluded)?.id).toBe('b');
        expect(dropTargetAt({ x: 250, y: 120 }, [plain('b', 100, 100), dragged], excluded)).toBeUndefined();
    });

    it('prefers a plain node over the container that holds it, because it is drawn above', () => {
        const nodes = [container('C', 0, 0, { width: 300, height: 300 }), plain('b', 100, 100, { parentId: 'C', zIndex: 1 }), dragged];

        expect(dropTargetAt({ x: 110, y: 110 }, nodes, excluded)?.id).toBe('b');
        expect(dropTargetAt({ x: 10, y: 10 }, nodes, excluded)?.id).toBe('C');
    });

    it('does not make an actor a container, and gives the container under it instead', () => {
        const actor = plain('actor', 100, 100, { data: { calmType: 'actor' } });
        const held = plain('actor', 100, 100, { parentId: 'C', zIndex: 1, data: { calmType: 'actor' } });

        expect(dropTargetAt({ x: 110, y: 110 }, [actor, dragged], excluded)).toBeUndefined();
        expect(dropTargetAt({ x: 110, y: 110 }, [container('C', 0, 0, { width: 300, height: 300 }), held, dragged], excluded)?.id).toBe('C');
    });

    it('still makes a node of another type a container', () => {
        const system = plain('s', 100, 100, { data: { calmType: 'system' } });

        expect(dropTargetAt({ x: 110, y: 110 }, [system, dragged], excluded)?.id).toBe('s');
    });

    it('gives a second drawing of a node, and never the dragged node', () => {
        const copy = plain('b-copy', 100, 100, { data: { calmId: 'b' } });

        expect(dropTargetAt({ x: 520, y: 510 }, [dragged], excluded)).toBeUndefined();
        expect(dropTargetAt({ x: 110, y: 110 }, [copy, dragged], excluded)?.id).toBe('b-copy');
    });
});

describe('makeContainment', () => {
    it('turns a plain node into a container that is large enough, and puts the node in it', () => {
        const out = makeContainment('b', ['a'], [plain('b', 100, 100), plain('a', 130, 110)]);
        const [parent, child] = [out[0]!, out[1]!];

        expect(parent).toMatchObject({ type: 'container', width: 400, height: 300, style: { width: 400, height: 300 }, data: { containmentType: 'deployed-in' } });
        expect(child).toMatchObject({ parentId: 'b', position: { x: 30, y: 30 } });
    });

    it('puts a node inside the container when its corner was outside', () => {
        const [, left] = makeContainment('b', ['a'], [plain('b', 100, 100), plain('a', 40, 30)]);
        const [, right] = makeContainment('b', ['a'], [plain('b', 100, 100), plain('a', 900, 700)]);
        const [, inner] = makeContainment('C', ['a'], [container('C', 0, 0, { width: 300, height: 200 }), plain('a', 290, 190)]);

        expect(left).toMatchObject({ position: { x: 0, y: 30 } });
        expect(right).toMatchObject({ position: { x: 300, y: 260 } });
        expect(inner).toMatchObject({ position: { x: 200, y: 160 } });
    });

    it('uses the size of a plain node that is larger than a new container, when it keeps the node inside', () => {
        const big = plain('b', 0, 0, { width: 700, height: 500 });
        const [, child] = makeContainment('b', ['a'], [big, plain('a', 500, 400)]);
        const [, far] = makeContainment('b', ['a'], [big, plain('a', 900, 900)]);

        expect(child).toMatchObject({ position: { x: 500, y: 400 } });
        expect(far).toMatchObject({ position: { x: 600, y: 460 } });
    });

    it('keeps the size of a container that is larger', () => {
        const big = plain('b', 0, 0, { width: 700, height: 500 });

        expect(makeContainment('b', ['a'], [big, plain('a', 5, 5)])[0]).toMatchObject({ width: 700, height: 500 });
    });
});

describe('pointerOf', () => {
    it('reads a mouse event and a touch event, and gives nothing for an event without a position', () => {
        expect(pointerOf({ clientX: 4, clientY: 5 })).toEqual({ x: 4, y: 5 });
        expect(pointerOf({ changedTouches: [{ clientX: 6, clientY: 7 }] })).toEqual({ x: 6, y: 7 });
        expect(pointerOf({})).toBeUndefined();
        expect(pointerOf(null)).toBeUndefined();
        expect(pointerOf({ clientX: '4', clientY: 5 })).toBeUndefined();
    });
});

describe('the type of a new membership', () => {
    it('is that of the members now, then that of the container, then deployed-in', () => {
        const member = (type: string) => plain('m', 0, 0, { parentId: 'C', data: { calmId: 'm', membershipChoice: { C: type } } });

        expect(joinTypeOf('C', [container('C', 0, 0), member('composed-of')])).toBe('composed-of');
        expect(joinTypeOf('C', [container('C', 0, 0, { data: { containmentType: 'composed-of' } })])).toBe('composed-of');
        expect(joinTypeOf('C', [container('C', 0, 0)])).toBe('deployed-in');
        expect(otherContainmentType('deployed-in')).toBe('composed-of');
        expect(otherContainmentType('composed-of')).toBe('deployed-in');
    });

    it('is the one given, also for a plain node that becomes a container', () => {
        const [parent, child] = makeContainment('b', ['a'], [plain('b', 100, 100), plain('a', 130, 110)], 'composed-of');

        expect(parent!.data).toMatchObject({ containmentType: 'composed-of' });
        expect(child!.data).toMatchObject({ membershipChoice: { b: 'composed-of' } });
    });
});
