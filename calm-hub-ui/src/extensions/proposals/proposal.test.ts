import { describe, expect, it } from 'vitest';
import { parseProposal, parseProposalEvent, suggestedName, suggestedVersion } from './proposal.js';

const base = { label: 'Imported', resourceType: 'architectures', document: { nodes: [] } };

describe('parseProposal', () => {
    it('accepts the shape that Hub accepts', () => {
        expect(parseProposal(base)).toEqual(base);
        const target = { namespace: 'finos.payments', id: 'payments', baseVersion: '1.0.0' };
        expect(parseProposal({ ...base, target })).toEqual({ ...base, target });
        expect(parseProposal({ ...base, target: { namespace: 'finos', id: '7' } })?.target).toEqual({ namespace: 'finos', id: '7' });
    });

    it.each([
        ['a pattern', { ...base, resourceType: 'patterns' }],
        ['a document that is an array', { ...base, document: [] }],
        ['an empty label', { ...base, label: ' ' }],
        ['a label over 200 code points', { ...base, label: 'x'.repeat(201) }],
        ['a control character', { ...base, label: 'a\u0007' }],
        ['an extra field', { ...base, extra: 1 }],
        ['a base version with no id', { ...base, target: { namespace: 'finos', baseVersion: '1.0.0' } }],
        ['a bad namespace', { ...base, target: { namespace: 'fin os' } }],
        ['a bad id', { ...base, target: { namespace: 'finos', id: '-x' } }],
        ['a target field that Hub does not know', { ...base, target: { namespace: 'finos', version: '1' } }],
    ])('refuses %s', (_name, value) => {
        expect(parseProposal(value)).toBeUndefined();
    });

    it('counts a label in code points, as Hub does', () => {
        expect(parseProposal({ ...base, label: '\u{1D11E}'.repeat(200) })).toBeDefined();
    });

    it('reads a chat event and ignores data that is not JSON', () => {
        expect(parseProposalEvent(JSON.stringify(base))).toEqual(base);
        expect(parseProposalEvent('{')).toBeUndefined();
    });
});

describe('suggestions', () => {
    it('suggests a snapshot: the first for a new architecture and the next minor one for a new version', () => {
        expect(suggestedVersion()).toBe('1.0.0-SNAPSHOT');
        expect(suggestedVersion('1.9.3')).toBe('1.10.0-SNAPSHOT');
        expect(suggestedVersion('2-0-0')).toBe('2.1.0-SNAPSHOT');
    });

    it('makes a name that Hub accepts from the label', () => {
        expect(suggestedName('Payments Platform (v2)!')).toBe('payments-platform-v2');
        expect(suggestedName('2026 plan')).toBe('plan');
        expect(suggestedName('---')).toBe('proposed-architecture');
    });
});
