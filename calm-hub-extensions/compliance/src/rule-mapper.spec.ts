import { describe, expect, it } from 'vitest';
import { architectureInput, ruleSetInput } from './inputs.js';
import { evaluate, type Rule } from './rule-mapper.js';

const url = 'https://example.com/control';
const rule: Rule = {
    id: 'tls',
    'ccc-requirement-id': 'CCC.Core.CN01.AR01',
    'applies-to': { scope: 'node', 'node-type': 'service', metadata: { exposed: true } },
    'required-control': { scope: 'same-node', 'accepted-requirement-urls': [url] },
    'configuration-checks': [
        { id: 'enabled', field: '/enabled', equals: true },
        { id: 'version', field: '/version', 'minimum-version': '1.3' }
    ]
};

function run(metadata: unknown, requirements: unknown[] = []) {
    const architecture = architectureInput({
        'unique-id': 'fixture',
        nodes: [{
            'unique-id': 'service', 'node-type': 'service', metadata,
            controls: { tls: { requirements } }
        }]
    });
    return evaluate(architecture, [rule]);
}

describe('evaluate', () => {
    it('skips a known mismatch and reports missing metadata', () => {
        expect(run({ exposed: false })).toEqual([]);
        expect(run({})[0]).toMatchObject({ status: 'Undetermined', reasons: ['Missing applicability metadata exposed.'] });
    });

    it('matches requirement URLs exactly', () => {
        expect(run({ exposed: true }, [{ 'requirement-url': url + '/other', config: {} }])[0].reasons[0])
            .toContain('Missing same-element control');
    });

    it('compares version components numerically', () => {
        expect(run({ exposed: true }, [{ 'requirement-url': url, config: { enabled: true, version: '1.10' } }])[0].status)
            .toBe('Compliant');
    });

    it('keeps evidence from different entries independent', () => {
        const [result] = run({ exposed: true }, [
            { 'requirement-url': url, config: { enabled: true } },
            { 'requirement-url': url, config: { version: '1.3' } }
        ]);
        expect(result.status).toBe('Non-compliant');
        expect(result.reasons).toEqual([
            expect.stringContaining('/version is missing'), expect.stringContaining('/enabled is missing')
        ]);
    });

    it('rejects unsupported configuration checks', () => {
        expect(() => ruleSetInput({
            'catalog-release': 'test', 'rule-set-version': '1',
            rules: [{ ...rule, 'configuration-checks': [{ id: 'bad', field: '/enabled', regex: '.*' }] }]
        })).toThrow('expected one supported check operator');
    });
});
