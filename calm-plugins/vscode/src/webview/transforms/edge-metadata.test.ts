import { describe, it, expect } from 'vitest';
import { joinEdgeMetadata, splitEdgeMetadata } from './edge-metadata';
import type { EdgeMetadataFields } from './edge-metadata';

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
            .toEqual({ lineStyle: 'dashed', routing: 'bezier', edgeMetadata: [{ owner: 'team' }, {}, { tier: 1 }] });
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
        }, original)).toEqual([
            { owner: 'team', direction: 'none' },
            { _style: { 'line-style': 'dashed', 'source-handle': 'right-source', 'target-handle': 'left-target' } },
        ]);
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

    it('empties an older style element of array metadata when the style returns to the defaults', () => {
        const original = [{ owner: 'team' }, { 'line-style': 'dotted' }];
        expect(joinEdgeMetadata({ ...splitEdgeMetadata(original), lineStyle: 'solid' }, original))
            .toEqual([{ owner: 'team' }, {}]);
    });

    it('moves every older style element of array metadata into _style', () => {
        const original = [{ routing: 'step' }, { 'line-style': 'dashed' }, { owner: 'team' }];
        const fields = splitEdgeMetadata(original);
        expect(fields).toMatchObject({ lineStyle: 'dashed', routing: 'step' });
        expect(joinEdgeMetadata({ ...fields, lineStyle: 'dotted' }, original))
            .toEqual([{ _style: { 'line-style': 'dotted', routing: 'step' } }, {}, { owner: 'team' }]);
    });

    it('removes array metadata that the canvas emptied', () => {
        expect(joinEdgeMetadata({ edgeMetadata: [] }, [{ owner: 'team' }])).toBeUndefined();
    });
});

describe('_style', () => {
    it('is read from object and array metadata, and wins over the older keys', () => {
        expect(splitEdgeMetadata({ routing: 'step', _style: { routing: 'straight' }, owner: 'a' }))
            .toMatchObject({ routing: 'straight', edgeMetadata: { owner: 'a' } });
        expect(splitEdgeMetadata([{ owner: 'a', _style: { 'line-style': 'dashed' } }]))
            .toMatchObject({ lineStyle: 'dashed', edgeMetadata: [{ owner: 'a' }] });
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
        expect(splitEdgeMetadata(written)).toMatchObject({ direction: 'none', edgeMetadata: [{ owner: 'a' }] });
        expect(joinEdgeMetadata({ ...splitEdgeMetadata(written), direction: 'source-to-target' }, written))
            .toEqual([{ owner: 'a' }]);
    });

    it('leaves a direction of the user beside other data', () => {
        expect(splitEdgeMetadata([{ owner: 'a', direction: 'inbound' }]))
            .toMatchObject({ edgeMetadata: [{ owner: 'a', direction: 'inbound' }] });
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

    const forms = [
        ['object metadata', { owner: 'a', direction: 'inbound' }],
        ['a list item with data', [{ owner: 'a', direction: 'inbound' }]],
        ['a list item of its own', [{ owner: 'a' }, { direction: 'inbound' }]],
    ] as const;
    const directionsIn = (metadata: unknown) => [metadata].flat().map((item) => (item as Record<string, unknown>)['direction']).filter(Boolean);

    it.each(forms)('keeps a direction that it does not know in %s when the style changes', (_form, original) => {
        const written = joinEdgeMetadata({ ...splitEdgeMetadata(original), lineStyle: 'dashed' }, original);

        expect(directionsIn(written)).toEqual(['inbound']);
        expect(splitEdgeMetadata(written)).toMatchObject({ lineStyle: 'dashed' });
    });

    it('replaces a direction that it does not know when the user picks one', () => {
        const original = { owner: 'a', direction: 'inbound' };
        const pick = (direction: string) => joinEdgeMetadata({ ...splitEdgeMetadata(original), direction }, original);

        expect(pick('none')).toEqual({ owner: 'a', direction: 'none' });
        expect(pick('source-to-target')).toEqual({ owner: 'a' });
    });

    it('keeps a direction that is not text', () => {
        const original = { direction: 2 };

        expect(joinEdgeMetadata({ ...splitEdgeMetadata(original), lineStyle: 'dashed' }, original))
            .toEqual({ direction: 2, _style: { 'line-style': 'dashed' } });
    });
});

describe('array metadata keeps each item in its place', () => {
    const edit = (original: unknown[], change: (fields: EdgeMetadataFields) => Partial<EdgeMetadataFields>) => {
        const fields = splitEdgeMetadata(original);
        return joinEdgeMetadata({ ...fields, ...change(fields) }, original);
    };
    const withField = (at: number, field: Record<string, unknown>) => (fields: EdgeMetadataFields) => ({
        edgeMetadata: (fields.edgeMetadata as object[]).map((item, i) => (i === at ? { ...item, ...field } : item)),
    });

    it('gives one entry for each item', () => {
        expect(splitEdgeMetadata([{ 'line-style': 'dashed' }, { owner: 'team' }, { direction: 'none' }]).edgeMetadata)
            .toEqual([{}, { owner: 'team' }, {}]);
    });

    it('puts a new field in a direction item, and adds no item', () => {
        expect(edit([{ direction: 'none' }], withField(0, { tier: '1' }))).toEqual([{ direction: 'none', tier: '1' }]);
    });

    it('moves an older style to _style in the item that had it', () => {
        expect(edit([{ 'line-style': 'dashed' }, { owner: 'team' }], withField(1, { owner: 'x' })))
            .toEqual([{ _style: { 'line-style': 'dashed' } }, { owner: 'x' }]);
    });

    it('leaves an empty item when the style goes back to the default', () => {
        expect(edit([{ 'line-style': 'dashed' }, { owner: 'team' }], () => ({ lineStyle: 'solid' })))
            .toEqual([{}, { owner: 'team' }]);
    });

    it('changes a direction in its item', () => {
        expect(edit([{ owner: 'team' }, { direction: 'none' }], () => ({ direction: 'target-to-source' })))
            .toEqual([{ owner: 'team' }, { direction: 'target-to-source' }]);
        expect(edit([{ direction: 'none' }, { owner: 'team' }], () => ({ direction: 'source-to-target' })))
            .toEqual([{}, { owner: 'team' }]);
        expect(edit([{ owner: 'team', direction: 'none' }, {}], () => ({ direction: 'target-to-source' })))
            .toEqual([{ owner: 'team', direction: 'target-to-source' }, {}]);
    });

    it('keeps a second _style when a field changes', () => {
        const second = { _style: { 'line-style': 'dotted' } };

        expect(edit([{ _style: { 'line-style': 'dashed' }, owner: 'a' }, second], withField(0, { owner: 'b' })))
            .toEqual([{ _style: { 'line-style': 'dashed' }, owner: 'b' }, second]);
    });

    it.each([
        ['direction', [{ direction: 2 }]],
        ['routing', [{ routing: { owner: 'x' } }]],
    ])('keeps a %s that is not text, when the line style changes', (key, original) => {
        expect(edit(original, () => ({ lineStyle: 'dashed' })))
            .toEqual([{ ...original[0], _style: { 'line-style': 'dashed' } }]);
    });

    it('keeps a routing that is not text in object metadata', () => {
        const original = { routing: { owner: 'x' } };

        expect(joinEdgeMetadata({ ...splitEdgeMetadata(original), lineStyle: 'dashed' }, original))
            .toEqual({ routing: { owner: 'x' }, _style: { 'line-style': 'dashed' } });
    });

    it('does not show a second _style when the style goes back to the default', () => {
        const original = [{ _style: { 'line-style': 'dashed' } }, { _style: { routing: 'straight' } }];

        const saved = edit(original, () => ({ lineStyle: 'solid' }));

        expect(saved).toEqual([{ _style: {} }, original[1]]);
        expect(splitEdgeMetadata(saved)).toMatchObject({ lineStyle: 'solid', routing: 'bezier' });
    });

    it('keeps the direction that counts when the style moves', () => {
        const original = [{ direction: 'none' }, { direction: 'target-to-source', routing: 'step' }];

        const saved = edit(original, () => ({ lineStyle: 'dashed' }));

        expect(splitEdgeMetadata(saved).direction).toBe('target-to-source');
    });
});

describe('array metadata reads as before, and a field edit does not change the line', () => {
    const view = (metadata: unknown) => {
        const { lineStyle, routing, direction = 'source-to-target' } = splitEdgeMetadata(metadata);
        return { lineStyle, routing, direction };
    };
    /** Saves a change to the custom metadata only. */
    const editFields = (original: unknown[], change: (item: Record<string, unknown>, at: number) => Record<string, unknown>) => {
        const fields = splitEdgeMetadata(original);
        const edgeMetadata = (fields.edgeMetadata as Record<string, unknown>[]).map(change);
        return joinEdgeMetadata({ ...fields, edgeMetadata }, original) as Record<string, unknown>[];
    };
    const withoutOwner = ({ owner: _owner, ...rest }: Record<string, unknown>) => rest;
    const addToFirst = (item: Record<string, unknown>, at: number) => (at === 0 ? { ...item, tier: '1' } : item);

    it.each([
        [[{ 'line-style': 'dashed', routing: { owner: 'x' } }], { lineStyle: 'dashed', routing: 'bezier' }],
        [[{ direction: 2, routing: 'step' }], { routing: 'step', direction: 'source-to-target' }],
        [[{ direction: 'none' }, { direction: 'target-to-source', _style: { routing: 'straight' } }], { direction: 'none' }],
        [[{ owner: 'o', direction: 'target-to-source' }, { direction: 'none' }], { direction: 'none' }],
        [[{ direction: 'inbound', routing: 'step' }, { direction: null }], { direction: 'source-to-target' }],
    ])('reads %j', (metadata, expected) => {
        expect(view(metadata)).toMatchObject(expected);
    });

    it('keeps a value that is not text in the panel, and beside the style that moves', () => {
        const original = [{ 'line-style': 'dashed', routing: { owner: 'x' } }];

        expect(splitEdgeMetadata(original).edgeMetadata).toEqual([{ routing: { owner: 'x' } }]);
        expect(editFields(original, addToFirst))
            .toEqual([{ routing: { owner: 'x' }, tier: '1', _style: { 'line-style': 'dashed' } }]);
    });

    it.each([
        [[{ direction: 'none' }, { owner: 'o', direction: 'target-to-source' }]],
        [[{ owner: 'o', 'line-style': 'dashed' }]],
        [[{ owner: 'o', routing: 'step' }]],
        [[{ direction: 2 }, { owner: 'o', direction: 'none' }]],
    ])('keeps the line when the other fields of %j are deleted', (original) => {
        const saved = editFields(original, withoutOwner);

        expect(view(saved)).toEqual(view(original));
        expect(saved).toHaveLength(original.length);
    });

    it('keeps the arrow when a field is added to an item with its own direction', () => {
        const original = [{ direction: 'bidirectional' }];

        const saved = editFields(original, addToFirst);

        expect(saved).toEqual([{ direction: 'bidirectional' }, { tier: '1' }]);
    });

    it('keeps the arrow when a field is added before an item with a direction', () => {
        const original = [{ direction: 2 }, { owner: 'o', direction: 'none' }];

        const saved = editFields(original, addToFirst);

        expect(view(saved)).toEqual(view(original));
        expect(saved).toEqual([{ direction: 2 }, { owner: 'o', direction: 'none', tier: '1' }]);
    });

    it('adds an item for the style when the only item would then lose its arrow', () => {
        const original = [{ direction: 'bidirectional', routing: { owner: 'x' } }];

        const saved = joinEdgeMetadata({ ...splitEdgeMetadata(original), routing: 'step' }, original);

        expect(view(saved)).toMatchObject({ routing: 'step', direction: 'bidirectional' });
        expect(saved).toEqual([...original, { _style: { routing: 'step' } }]);
    });

    it('picks a direction although an item holds one that is not text', () => {
        const original = [{ direction: 2 }];

        const saved = joinEdgeMetadata({ ...splitEdgeMetadata(original), direction: 'none' }, original);

        expect(view(saved).direction).toBe('none');
        expect((saved as Record<string, unknown>[])[0]).toMatchObject({ direction: 2 });
    });
});
