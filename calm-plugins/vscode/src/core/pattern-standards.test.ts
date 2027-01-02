import { describe, expect, it } from 'vitest';
import { patternStandardRefs, standardRefs } from './pattern-standards';

const url = (name: string) => `https://hub.example.com/calm/namespaces/acme/standards/${name}/versions/1.0.0`;
const pattern = (...prefixItems: unknown[]) => ({ properties: { nodes: { prefixItems } } });

describe('patternStandardRefs', () => {
    it('finds a Standard in the position, in its allOf and in each alternative, once', () => {
        const refs = patternStandardRefs(pattern(
            { $ref: url('a') },
            { allOf: [{ $ref: url('b') }, { properties: {} }] },
            { oneOf: [{ $ref: url('c') }, { anyOf: [{ $ref: url('a') }] }] },
        ));
        expect(refs).toEqual([url('a'), url('b'), url('c')]);
    });

    it.each([
        'https://calm.finos.org/release/1.2/meta/core.json#/defs/node',
        'standards/payments.json',
        '#/defs/node',
        'file:///calm/namespaces/a/standards/b',
    ])('ignores the reference %s', (ref) => {
        expect(standardRefs({ $ref: ref })).toEqual([]);
    });

    it('ignores a reference that is too long to be a URL of a Standard', () => {
        expect(standardRefs({ $ref: url('a'.repeat(3000)) })).toEqual([]);
    });

    it('takes a URL with a folder query', () => {
        expect(standardRefs({ $ref: `${url('a')}?path=team` })).toHaveLength(1);
    });

    it.each([undefined, null, 'x', {}, pattern(null, 'x', { allOf: 'x', oneOf: 1 })])('takes any JSON: %j', (input) => {
        expect(patternStandardRefs(input)).toEqual([]);
    });
});
