import { describe, it, expect } from 'vitest';
import { joinEdgeMetadata, splitEdgeMetadata } from './edge-metadata';

describe('splitEdgeMetadata', () => {
    it('gives the defaults when there is no metadata', () => {
        expect(splitEdgeMetadata(undefined)).toEqual({ lineStyle: 'solid', routing: 'bezier', edgeMetadata: {} });
    });

    it('holds line-style and routing apart from the other fields', () => {
        expect(splitEdgeMetadata({ 'line-style': 'dashed', owner: 'team', routing: 'step' }))
            .toEqual({ lineStyle: 'dashed', routing: 'step', edgeMetadata: { owner: 'team' } });
    });

    it('reads line-style and routing from their own element of array metadata', () => {
        expect(splitEdgeMetadata([{ owner: 'team' }, { 'line-style': 'dashed' }, { tier: 1 }]))
            .toEqual({ lineStyle: 'dashed', routing: 'bezier', edgeMetadata: { 0: { owner: 'team' }, 1: { tier: 1 } } });
    });
});

describe('joinEdgeMetadata', () => {
    it.each([
        { 'source-handle': 'right-source', 'target-handle': 'left-target', direction: 'none', owner: 'team' },
        [{ owner: 'team' }, { 'source-handle': 'right-source', direction: 'target-to-source' }],
    ])('round-trips saved handle and direction fields without changing the metadata shape', (original) => {
        expect(joinEdgeMetadata(splitEdgeMetadata(original), original)).toBe(original);
    });

    it('saves edited handles and direction in array metadata without discarding other elements', () => {
        const original = [{ owner: 'team' }, { 'line-style': 'dashed' }];
        expect(joinEdgeMetadata({
            ...splitEdgeMetadata(original),
            sourceHandle: 'right-source',
            targetHandle: 'left-target',
            direction: 'none',
        }, original)).toEqual([{
            owner: 'team', direction: 'none',
            _style: { 'line-style': 'dashed', 'source-handle': 'right-source', 'target-handle': 'left-target' },
        }]);
    });

    it.each([
        ['no metadata', undefined],
        ['empty metadata', {}],
        ['explicit defaults', { 'line-style': 'solid', routing: 'bezier' }],
        ['other fields', { owner: 'team', 'line-style': 'dashed' }],
        ['array metadata', [{ owner: 'team' }, { 'line-style': 'dashed' }]],
    ])('returns the original when the canvas did not change %s', (_name, original) => {
        expect(joinEdgeMetadata(splitEdgeMetadata(original), original)).toBe(original);
    });

    it('puts _style back in its original position', () => {
        const original = { _style: { 'line-style': 'dashed' }, owner: 'team' };
        expect(Object.keys(joinEdgeMetadata({ ...splitEdgeMetadata(original), lineStyle: 'dotted' }, original)!))
            .toEqual(['_style', 'owner']);
    });

    it('leaves out default line-style and routing after an edit', () => {
        expect(joinEdgeMetadata({ lineStyle: 'solid', routing: 'bezier', edgeMetadata: { owner: 'x' } }, { owner: 'team' }))
            .toEqual({ owner: 'x' });
    });

    it('removes metadata that the canvas emptied', () => {
        expect(joinEdgeMetadata({ edgeMetadata: {} }, { owner: 'team' })).toBeUndefined();
    });

    it('keeps array metadata an array when the line style changes', () => {
        const original = [{ owner: 'team' }];
        expect(joinEdgeMetadata({ ...splitEdgeMetadata(original), lineStyle: 'dotted' }, original))
            .toEqual([{ owner: 'team', _style: { 'line-style': 'dotted' } }]);
    });

    it('removes an older style element of array metadata when the style returns to the defaults', () => {
        const original = [{ owner: 'team' }, { 'line-style': 'dotted' }];
        expect(joinEdgeMetadata({ ...splitEdgeMetadata(original), lineStyle: 'solid' }, original))
            .toEqual([{ owner: 'team' }]);
    });

    it('adds a named field to array metadata in an element of its own', () => {
        const original = [{ owner: 'team' }];
        const fields = splitEdgeMetadata(original);
        expect(joinEdgeMetadata({ ...fields, edgeMetadata: { ...fields.edgeMetadata, tier: 'gold' } }, original))
            .toEqual([{ owner: 'team' }, { tier: 'gold' }]);
    });

    it('moves every older style element of array metadata into _style', () => {
        const original = [{ routing: 'step' }, { 'line-style': 'dashed' }, { owner: 'team' }];
        const fields = splitEdgeMetadata(original);
        expect(fields).toMatchObject({ lineStyle: 'dashed', routing: 'step' });
        expect(joinEdgeMetadata({ ...fields, lineStyle: 'dotted' }, original))
            .toEqual([{ owner: 'team', _style: { 'line-style': 'dotted', routing: 'step' } }]);
    });

    it('keeps each element of array metadata an object when a value is typed over one', () => {
        const original = [{ owner: 'team' }, { tier: 1 }];
        const fields = splitEdgeMetadata(original);
        expect(joinEdgeMetadata({ ...fields, edgeMetadata: { ...fields.edgeMetadata, 0: 'gold' } }, original))
            .toEqual([{ 0: 'gold' }, { tier: 1 }]);
    });

    it('removes array metadata that the canvas emptied', () => {
        expect(joinEdgeMetadata({ edgeMetadata: {} }, [{ owner: 'team' }])).toBeUndefined();
    });
});

describe('_style', () => {
    it('is read from object and array metadata, and wins over the older keys', () => {
        expect(splitEdgeMetadata({ routing: 'step', _style: { routing: 'straight' }, owner: 'a' }))
            .toMatchObject({ routing: 'straight', edgeMetadata: { owner: 'a' } });
        expect(splitEdgeMetadata([{ owner: 'a', _style: { 'line-style': 'dashed' } }]))
            .toMatchObject({ lineStyle: 'dashed', edgeMetadata: { 0: { owner: 'a' } } });
    });

    it('takes the older keys of object metadata when the style changes', () => {
        const original = { owner: 'a', routing: 'step', direction: 'none' };

        expect(joinEdgeMetadata({ ...splitEdgeMetadata(original), lineStyle: 'dashed' }, original))
            .toEqual({ owner: 'a', direction: 'none', _style: { 'line-style': 'dashed', routing: 'step' } });
    });

    it('keeps the count of a list whose only element was for the style', () => {
        const original = [{ routing: 'step' }];

        expect(joinEdgeMetadata({ ...splitEdgeMetadata(original), routing: 'straight' }, original))
            .toEqual([{ _style: { routing: 'straight' } }]);
    });

    it('stays in the element that has it, and keeps keys that the canvas does not edit', () => {
        const original = [{ owner: 'a' }, { tier: 1, _style: { routing: 'step', width: 2 } }];

        expect(joinEdgeMetadata({ ...splitEdgeMetadata(original), routing: 'bezier' }, original))
            .toEqual([{ owner: 'a' }, { tier: 1, _style: { width: 2 } }]);
    });

    it('reads back a direction that was written beside other data', () => {
        const original = [{ owner: 'a' }];
        const written = joinEdgeMetadata({ ...splitEdgeMetadata(original), direction: 'none' }, original);

        expect(written).toEqual([{ owner: 'a', direction: 'none' }]);
        expect(splitEdgeMetadata(written)).toMatchObject({ direction: 'none', edgeMetadata: { 0: { owner: 'a' } } });
        expect(joinEdgeMetadata({ ...splitEdgeMetadata(written), direction: 'source-to-target' }, written))
            .toEqual([{ owner: 'a' }]);
    });

    it('leaves a direction of the user beside other data', () => {
        expect(splitEdgeMetadata([{ owner: 'a', direction: 'inbound' }]))
            .toMatchObject({ edgeMetadata: { 0: { owner: 'a', direction: 'inbound' } } });
    });

    it.each([
        ['another item', [{ owner: 'a', direction: 'inbound' }, { owner: 'b' }, { direction: 'none' }]],
        ['a new item, when no item is free', [{ owner: 'a', direction: 'inbound' }, { direction: 'none' }]],
    ])('writes its direction to %s, and keeps the one of the user', (_to, original) => {
        const written = joinEdgeMetadata({ ...splitEdgeMetadata(original), lineStyle: 'dashed' }, original) as Array<Record<string, unknown>>;

        expect(written[0]).toMatchObject({ owner: 'a', direction: 'inbound' });
        expect(splitEdgeMetadata(written)).toMatchObject({ direction: 'none', lineStyle: 'dashed' });
    });

    it.each([
        ['two items', [{ owner: 'a', direction: 'target-to-source' }, { owner: 'b', direction: 'none' }]],
        ['an item and a style item', [{ owner: 'a', direction: 'target-to-source' }, { direction: 'none' }]],
    ])('keeps each direction of %s when only the style changes', (_form, original) => {
        const written = joinEdgeMetadata({ ...splitEdgeMetadata(original), lineStyle: 'dashed' }, original) as Array<Record<string, unknown>>;

        expect(written.map((item) => item['direction'])).toEqual(['target-to-source', 'none']);
        expect(splitEdgeMetadata(written)).toMatchObject({ lineStyle: 'dashed', direction: splitEdgeMetadata(original).direction });
    });

    it.each([
        ['one direction item', [{ direction: 'none' }], 'none'],
        ['two direction items', [{ direction: 'none' }, { direction: 'target-to-source' }], 'target-to-source'],
    ])('keeps %s, and adds no item for the style', (_form, original, shown) => {
        const written = joinEdgeMetadata({ ...splitEdgeMetadata(original), lineStyle: 'dashed' }, original) as Array<Record<string, unknown>>;

        expect(written.map((item) => item['direction'])).toEqual(original.map((item) => item.direction));
        expect(splitEdgeMetadata(written)).toMatchObject({ direction: shown, lineStyle: 'dashed' });

        // A second save starts from what the first wrote
        const again = joinEdgeMetadata({ ...splitEdgeMetadata(written), lineStyle: 'dotted' }, written) as Array<Record<string, unknown>>;
        expect(again.map((item) => item['direction'])).toEqual(original.map((item) => item.direction));
        expect(splitEdgeMetadata(again)).toMatchObject({ direction: shown, lineStyle: 'dotted' });
    });

    it('replaces the direction of an item that has the style and nothing else', () => {
        const original = [{ direction: 'none', _style: { 'line-style': 'dashed' } }];
        const written = joinEdgeMetadata({ ...splitEdgeMetadata(original), direction: 'target-to-source' }, original);

        expect(written).toEqual([{ direction: 'target-to-source', _style: { 'line-style': 'dashed' } }]);
    });
});
