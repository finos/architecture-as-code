import { expect, it } from 'vitest';
import catalog from '../fixtures/ccc-rules/core-v2026.11-requirement-index.json';
import fixture from '../fixtures/ccc-rules/0.1.0.rule-set.json';
import { assessmentFixtureNames, loadAssessmentFixture } from './fixtures.js';
import { mapCompliance, type HubRequirementSchema } from './mapper.js';
import { offlineReport } from './offline-report.js';
import { readRuleSet } from './rule-set.js';

const ruleSetFile = new URL('../fixtures/ccc-rules/0.1.0.rule-set.json', import.meta.url);
const { ruleSet } = readRuleSet(fixture, catalog);

function element(report: ReturnType<typeof mapCompliance>, threatId: string, id: string) {
    return report.findings.find(finding => finding.threatId === threatId)!.elements.find(entry => entry.id === id)!;
}

function requirement(report: ReturnType<typeof mapCompliance>, threat: string, id: string, requirementId: string) {
    return element(report, threat, id).requirements.find(result => result.requirementId === `CCC.Core.${requirementId}`);
}

it('validates schema and produces byte-identical output for each offline fixture', async () => {
    for (const name of await assessmentFixtureNames()) {
        const first = await offlineReport(name, ruleSetFile);
        const second = await offlineReport(name, ruleSetFile);
        expect(JSON.stringify(first.report, null, 2)).toBe(JSON.stringify(second.report, null, 2));
        expect(first.warnings).toEqual([]);
        expect(first.report.formatVersion).toBe(1);
    }
});

it('covers declaration, wrong scope, unknown URLs, missing fields and explicit mismatches', async () => {
    const { report } = await offlineReport('record-audit-event-applicability.decorator.json', ruleSetFile);
    const transit = 'audit-records-exposed-in-transit';
    const storage = 'audit-records-exposed-in-storage';
    expect(requirement(report, transit, 'customer-api-to-audit-api', 'CN01.AR01')).toMatchObject({
        outcome: 'Declared',
        matchedControls: [{ domain: 'demo-common-cloud-controls', url: expect.stringContaining('encryption-in-transit') }],
    });
    expect(requirement(report, transit, 'audit-api-to-audit-db', 'CN01.AR01')).toMatchObject({
        outcome: 'Reuse existing', matchedSchemas: [{ url: expect.stringContaining('encryption-in-transit') }],
    });
    expect(requirement(report, transit, 'customer-api-to-customer-db', 'CN01.AR01')).toMatchObject({
        outcome: 'Undetermined', missingFields: ['metadata.traffic-type'],
    });
    expect(requirement(report, transit, 'audit-api-to-scratch-db', 'CN01.AR01')).toMatchObject({
        outcome: 'Undetermined', missingFields: ['metadata.port-exposed'],
    });
    expect(requirement(report, transit, 'audit-api-to-reporting-db', 'CN01.AR01')).toMatchObject({ outcome: 'Not applicable' });
    expect(requirement(report, storage, 'customer-db', 'CN02.AR01')).toMatchObject({ outcome: 'Declared' });
    expect(requirement(report, storage, 'audit-db', 'CN02.AR01')).toMatchObject({ outcome: 'Reuse existing' });
    expect(requirement(report, storage, 'reporting-db', 'CN02.AR01')).toMatchObject({ outcome: 'Not applicable' });
    expect(requirement(report, storage, 'scratch-db', 'CN02.AR01')).toMatchObject({
        outcome: 'Undetermined', missingFields: ['metadata.data-classification'],
    });
    expect(requirement(report, 'scratch-data-retained', 'scratch-db', 'CN02.AR01')).toMatchObject({
        outcome: 'Undetermined', missingFields: ['metadata.data-classification'],
    });
});

it('uses existing STRIDE and CWE values in both payment versions without adding endpoint targets', async () => {
    for (const name of ['submit-payment-no-controls.stride.threat-model.decorator.json', 'submit-payment.stride.threat-model.decorator.json']) {
        const { report } = await offlineReport(name, ruleSetFile);
        expect(element(report, 't-token-replay', 'api-gateway')).toMatchObject({ outcome: 'Unmapped', requirements: [] });
        expect(requirement(report, 't-submit-flood', 'api-gateway', 'CN15.AR01')).toMatchObject({ outcome: 'Define new' });
        expect(requirement(report, 't-submit-flood', 'mobile-app-to-api-gateway', 'CN15.AR01')).toMatchObject({ outcome: 'Not applicable' });
        expect(requirement(report, 't-bola', 'payments-api', 'CN05.AR01')).toMatchObject({ outcome: 'Define new' });
        const tampering = report.findings.find(finding => finding.threatId === 't-amount-tamper')!;
        expect(tampering.elements.map(entry => entry.id)).toEqual(['mobile-app-to-api-gateway']);
        expect(tampering.elements[0].requirements[0].requirementId).toBe('CCC.Core.CN01.AR01');
    }
});

it('matches exact schema versions for declaration and only latest versions for reuse', async () => {
    const { architecture, assessment } = await loadAssessmentFixture('record-audit-event-applicability.decorator.json');
    const old: HubRequirementSchema = {
        url: 'https://controls.example.com/encryption-at-rest.requirement.json',
        domain: 'demo-common-cloud-controls', control: 'encryption-at-rest', version: '1.0.0',
        latest: false, requirementIds: ['CCC.Core.CN02.AR01'],
    };
    const latest = { ...old, url: 'https://hub.example.com/2.0.0', version: '2.0.0', latest: true, requirementIds: [] };
    const report = mapCompliance(architecture, assessment, ruleSet, [latest, old]);
    const storage = 'audit-records-exposed-in-storage';
    expect(requirement(report, storage, 'customer-db', 'CN02.AR01')).toMatchObject({
        outcome: 'Declared', matchedControls: [{ url: old.url, version: '1.0.0' }],
    });
    expect(requirement(report, storage, 'audit-db', 'CN02.AR01')).toMatchObject({ outcome: 'Define new' });
    const replacement = { ...latest, requirementIds: old.requirementIds };
    const alternate = { ...replacement, url: 'https://another.example.com/1.0.0' };
    const result = mapCompliance(architecture, assessment, ruleSet, [replacement, old, alternate]);
    expect(result).toEqual(mapCompliance(architecture, assessment, ruleSet, [alternate, old, replacement]));
    expect(requirement(result, storage, 'audit-db', 'CN02.AR01')).toMatchObject({
        outcome: 'Reuse existing', matchedSchemas: [{ url: alternate.url }, { url: replacement.url }],
    });
    expect(() => mapCompliance(architecture, assessment, ruleSet, [old, old])).toThrow('Duplicate requirement schema URL');
});

it('matches by exact classification regardless of flow and threat ID', async () => {
    const { architecture, assessment } = await loadAssessmentFixture('submit-payment-no-controls.stride.threat-model.decorator.json');
    const flooding = assessment.threats.get('t-submit-flood')!;
    const changed = { ...assessment, flowId: 'other-flow', threats: new Map([['new-id', flooding]]) };
    const report = mapCompliance(architecture, changed, ruleSet, []);
    expect(requirement(report, 'new-id', 'api-gateway', 'CN15.AR01')).toBeDefined();
    const differentScheme = { ...flooding, classifications: [{ scheme: 'Other', value: 'denial-of-service' }] };
    expect(element(mapCompliance(architecture, {
        ...changed, threats: new Map([['new-id', differentScheme]]),
    }, ruleSet, []), 'new-id', 'api-gateway').outcome).toBe('Unmapped');
});
