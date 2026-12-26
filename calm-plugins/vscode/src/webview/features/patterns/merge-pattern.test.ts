import { describe, expect, it } from 'vitest';
import { flowToCalm } from '../../transforms/calm-editor-transformer';
import { applyPatternTo, withPattern } from './merge-pattern';

const node = (id: string) => ({ 'unique-id': id, 'node-type': 'service', name: id, description: id });
const flow = (id: string, transitions: object[] = []) => ({ 'unique-id': id, name: id, description: id, transitions });

describe('applyPatternTo', () => {
    const current = () => ({ nodes: [node('a')], relationships: [], flows: [flow('f1')], metadata: { patterns: ['one'] } });
    const pattern = { nodes: [node('a'), node('b')], flows: [flow('f2')] };

    it('adds what the document does not have, by ID', () => {
        const merged = applyPatternTo(current(), pattern, 'two') as ReturnType<typeof current>;

        expect(merged.nodes.map((n) => n['unique-id'])).toEqual(['a', 'b']);
        expect(merged.flows.map((f) => f['unique-id'])).toEqual(['f1', 'f2']);
        expect(merged.metadata.patterns).toEqual(['one', 'two']);
    });

    it('changes nothing it was given, so that a second attempt starts from the same document', () => {
        const doc = current();
        const snapshot = structuredClone(doc);
        const first = applyPatternTo(doc, pattern, 'two');
        const second = applyPatternTo(doc, pattern, 'two');

        expect(doc).toEqual(snapshot);
        expect(second).toEqual(first);
    });

    it('does not write into the flows of the canvas store', () => {
        const storeFlows = [flow('f1')];
        const doc = flowToCalm([], [], {}, storeFlows) as Record<string, unknown>;

        applyPatternTo(doc, pattern, 'two');

        expect(storeFlows.map((f) => f['unique-id'])).toEqual(['f1']);
    });

    it('does not add an empty list of flows that the document did not have', () => {
        expect(applyPatternTo({ nodes: [] }, { nodes: [node('a')] }, 'p')).not.toHaveProperty('flows');
    });
});

describe('withPattern', () => {
    it('records a pattern once, without changing the metadata it was given', () => {
        const patterns = ['one'];
        const doc = { metadata: { patterns } };

        expect(withPattern(doc, 'one')).toEqual({ metadata: { patterns: ['one'] } });
        expect(withPattern(doc, 'two')).toEqual({ metadata: { patterns: ['one', 'two'] } });
        expect(patterns).toEqual(['one']);
    });

    it.each([
        ['object', (patterns: unknown) => ({ owner: 'a', patterns })],
        ['list', (patterns: unknown) => [{ owner: 'a' }, { patterns }]],
    ])('leaves a `patterns` value of the user in %s metadata', (_form, metadata) => {
        for (const value of ['web', { team: 'payments' }, [1, 2], null]) {
            const doc = { metadata: metadata(value) };
            expect(withPattern(doc, 'api')).toEqual({ metadata: metadata(value) });
        }
    });
});
