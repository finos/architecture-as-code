import { expect, it } from 'vitest';
import catalog from '../fixtures/ccc-rules/core-v2026.11-requirement-index.json';
import fixture from '../fixtures/ccc-rules/0.1.0.rule-set.json';
import { readRuleSet } from './rule-set.js';

it('copies and freezes the approved rule set and all nested values', () => {
    const input = structuredClone(fixture);
    const { ruleSet, warnings } = readRuleSet(input, catalog);
    expect(warnings).toEqual([]);
    input.objectives[0].requirements[0].name = 'Changed';
    expect(ruleSet.objectives[0].requirements[0].name).toBe(fixture.objectives[0].requirements[0].name);
    expect(Object.isFrozen(ruleSet.objectives[0].requirements[0].guidance)).toBe(true);
    expect(Object.isFrozen(ruleSet.mappings[0].classification)).toBe(true);
});

it.each([
    ['flowId', 'flow-submit-payment'],
    ['threatId', 't-submit-flood'],
])('rejects the former per-assessment key %s', (field, value) => {
    const input = structuredClone(fixture);
    Object.assign(input.mappings[0], { [field]: value });
    expect(() => readRuleSet(input, catalog)).toThrow('Invalid rule set');
});

it('rejects a catalog pin mismatch', () => {
    const input = structuredClone(fixture);
    input.catalog.release = 'core/core/v2025.11';
    expect(() => readRuleSet(input, catalog)).toThrow('pinned CCC catalog release');
});

it('rejects duplicate classification keys', () => {
    const input = structuredClone(fixture);
    input.mappings.push(structuredClone(input.mappings[0]));
    expect(() => readRuleSet(input, catalog)).toThrow('Duplicate classification mapping');
});

it('rejects unknown and repeated mapped objectives', () => {
    const input = structuredClone(fixture);
    const objectives = input.mappings[0].cccThreats[0].objectives;
    objectives.push({ objective: 'CCC.Core.CN99', description: 'Unknown' });
    expect(() => readRuleSet(input, catalog)).toThrow('Unknown mapped objective CCC.Core.CN99');
    objectives[1] = objectives[0];
    expect(() => readRuleSet(input, catalog)).toThrow('Duplicate mapped objective');
});

it('rejects requirements from the wrong objective and repeated review entries', () => {
    const input = structuredClone(fixture);
    const { skipped, requirements } = input.objectives[0];
    skipped.push({ requirementId: 'CCC.Core.CN02.AR01', reason: 'Wrong objective' });
    expect(() => readRuleSet(input, catalog)).toThrow('Unknown requirement');
    skipped[skipped.length - 1].requirementId = requirements[0].requirementId;
    expect(() => readRuleSet(input, catalog)).toThrow('Duplicate reviewed requirement');
});

it('warns when a selected objective has an unreviewed requirement', () => {
    const input = structuredClone(fixture);
    const omitted = input.objectives[0].skipped.pop()!;
    expect(readRuleSet(input, catalog).warnings).toEqual([
        `Requirement ${omitted.requirementId} is neither included nor skipped.`,
    ]);
});
