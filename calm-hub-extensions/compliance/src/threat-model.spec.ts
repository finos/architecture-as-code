import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';
import { expect, it } from 'vitest';
import { configurationRuleFile, loadRules } from './demo-report.js';
import { architectureInput } from './inputs.js';
import { threatModelReport } from './threat-model.js';

const fixtures = new URL('../fixtures/', import.meta.url);
const architectureFile = new URL('architecture/4017-compliance-example.architecture.json', fixtures);
const decoratorFile = new URL('threat-model/record-audit-event.decorator.json', fixtures);
const mappingFile = new URL('threat-model/record-audit-event.mappings.yaml', fixtures);

async function sample() {
    const [declarations, checks] = await Promise.all([
        loadRules(fixtures, '4017-ccc-alternative-mapping-rules.yaml'),
        loadRules(fixtures, configurationRuleFile)
    ]);
    const fixture = {
        architecture: architectureInput(JSON.parse(readFileSync(architectureFile, 'utf8'))),
        decorator: JSON.parse(readFileSync(decoratorFile, 'utf8')),
        mapping: load(readFileSync(mappingFile, 'utf8')) as {
            mappings: Record<'threat-id' | 'element-id' | 'rule-id', string>[];
        }
    };
    return {
        ...fixture,
        checks,
        report: () => threatModelReport(fixture.architecture, fixture.decorator, fixture.mapping, declarations,
            checks, decoratorFile, architectureFile).join('\n')
    };
}

it.each([
    ['target', 'other.architecture.json', 'Threat model must target'],
    ['flow', 'other-flow', 'Unknown threat model flow'],
    ['element', 'other-element', 'Unknown threat model element'],
    ['sequence number', 9, 'Invalid transition sequence number']
] as const)('rejects an invalid %s reference', async (field, value, error) => {
    const { decorator, report } = await sample();
    switch (field) {
        case 'target':
            decorator.target = [value];
            break;
        case 'flow':
            decorator.data.flow = value;
            break;
        case 'element':
            decorator['applies-to'].push(value);
            break;
        case 'sequence number':
            decorator.data.threats[0]['sequence-numbers'] = [value];
            break;
    }
    expect(report).toThrow(error);
});

it.each([
    ['threat-id', 'unknown-threat', 'Unknown threat'],
    ['element-id', 'audit-db', 'outside the scope of threat'],
    ['rule-id', 'unknown-rule', 'Expected one declaration rule']
] as const)('rejects an invalid mapping %s', async (field, value, error) => {
    const { mapping, report } = await sample();
    mapping.mappings[0][field] = value;
    expect(report).toThrow(error);
});

it('rejects duplicate mappings', async () => {
    const { mapping, report } = await sample();
    mapping.mappings.push(mapping.mappings[0]);
    expect(report).toThrow('Duplicate CCC mapping');
});

it('rejects configuration rules that disagree with the declaration rules', async () => {
    const { checks, report } = await sample();
    checks.rules.find(rule => rule.id === 'restricted-database-encryption')!['ccc-requirement-id'] = 'other-requirement';
    expect(report).toThrow('Inconsistent declaration and configuration rules for restricted-database-encryption');
});

it('distinguishes threats without mappings, selector mismatches, and missing metadata', async () => {
    const { architecture, mapping, report } = await sample();
    mapping.mappings.pop();
    const link = architecture.relationships!.find(relationship => relationship['unique-id'] === 'customer-api-to-audit-api')!;
    link.metadata = { 'port-exposed': false, 'traffic-type': 'non-ssh' };
    expect(report()).toContain('Control declaration  Not applicable to this element');
    expect(report()).toContain('No CCC mapping configured');
    link.metadata = { 'traffic-type': 'non-ssh' };
    expect(report()).toContain('Control declaration  Undetermined');
    expect(report()).toContain('Missing applicability metadata port-exposed.');
});
