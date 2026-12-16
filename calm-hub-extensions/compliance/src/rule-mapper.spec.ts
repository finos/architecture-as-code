import { validateFrameworkMappings } from './framework-mappings.js';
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

function run(metadata: unknown, requirements: unknown[] = [], mappingRule = rule) {
    const architecture = architectureInput({
        'unique-id': 'fixture',
        nodes: [{
            'unique-id': 'service', 'node-type': 'service', metadata,
            controls: { tls: { requirements } }
        }]
    });
    return evaluate(architecture, [mappingRule]);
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

it('loads mapping rules with omitted, empty, or populated checks', () => {
    const { 'configuration-checks': checks, ...mapping } = rule;
    const input = { 'catalog-release': 'test', 'rule-set-version': '1' };
    const loaded = ruleSetInput({
        ...input, rules: [mapping, { ...mapping, 'configuration-checks': [] }, rule]
    });
    expect(loaded.rules.map(entry => entry['configuration-checks'])).toEqual([[], [], checks]);
    for (const invalid of [null, 'invalid']) {
        expect(() => ruleSetInput({ ...input, rules: [{ ...mapping, 'configuration-checks': invalid }] }))
            .toThrow('rules[0].configuration-checks');
    }

    const metadata = { exposed: true };
    const [mappingRule] = loaded.rules;
    expect(run(metadata, [{ 'requirement-url': url, 'config-url': url }], mappingRule)[0].status)
        .toBe('Compliant');
    expect(run(metadata, [], mappingRule)[0].status).toBe('Non-compliant');
});

it('rejects a local requirement mapped to a different CCC requirement', async () => {
    const requirementUrl = 'https://controls.example.com/encryption-in-transit.requirement.json';
    await expect(validateFrameworkMappings({
        'catalog-release': 'test', 'rule-set-version': '1',
        rules: [{
            ...rule,
            'ccc-requirement-id': 'CCC.Core.CN02.AR01',
            'required-control': { scope: 'same-node', 'accepted-requirement-urls': [requirementUrl] }
        }]
    }, new URL('../fixtures/', import.meta.url))).rejects.toThrow('Invalid FINOS CCC mapping');
});
