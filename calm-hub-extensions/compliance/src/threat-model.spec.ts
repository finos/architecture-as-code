import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { fixtures } from './fixtures.js';
import { architectureInput } from './inputs.js';
import { readAssessment } from './threat-model.js';

const architectureFile = new URL('architecture/4017-compliance-example.architecture.json', fixtures);
const decoratorFile = new URL('threat-model/record-audit-event.decorator.json', fixtures);

interface AssessmentFixture {
    'unique-id'?: string;
    target: string[];
    'applies-to': string[];
    data: {
        flow: string;
        'trust-boundaries': unknown;
        threats: { 'applies-to': string[]; 'sequence-numbers'?: number[]; classification: unknown[] }[];
    };
}

function sample() {
    const architecture = architectureInput(JSON.parse(readFileSync(architectureFile, 'utf8')));
    const decorator = JSON.parse(readFileSync(decoratorFile, 'utf8')) as AssessmentFixture;
    return { decorator, read: () => readAssessment(architecture, decorator, decoratorFile, architectureFile, 2) };
}

it('keeps the identity, revision, flow, elements and original classifications', () => {
    const assessment = sample().read();
    expect(assessment).toMatchObject({
        id: 'record-audit-event-threat-model', revision: 2, flowId: 'flow-record-audit-event',
    });
    expect(assessment.threats.get('audit-records-exposed-in-transit')).toMatchObject({
        elements: ['customer-api-to-audit-api'],
        classifications: [{ scheme: 'STRIDE', value: 'information-disclosure' }],
    });
});

it.each([
    [d => { d.target = ['other.architecture.json']; }, 'Threat model must target'],
    [d => { delete d['unique-id']; }, 'Missing threat model unique-id'],
    [d => { d.data.flow = 'other-flow'; }, 'Unknown threat model flow'],
    [d => { d['applies-to'].shift(); }, 'must include flow'],
    [d => { d['applies-to'].push('other-element'); }, 'Unknown threat model element'],
    [d => { d.data['trust-boundaries'] = 5; }, 'Invalid threat model trust boundaries'],
    [d => { d.data['trust-boundaries'] = [{}]; }, 'Invalid threat model trust boundary'],
    [d => { d.data['trust-boundaries'] = [{ 'unique-id': 'x', name: 'x', elements: ['missing'] }]; },
        'Invalid trust boundary element'],
    [d => { d.data.threats[0]['applies-to'] = ['other-element']; }, 'Invalid element'],
    [d => { d.data.threats.push(d.data.threats[0]); }, 'Duplicate threat'],
    [d => { d.data.threats[0]['sequence-numbers'] = [9]; }, 'Invalid transition sequence number'],
    [d => { d.data.threats[0].classification = [{ scheme: 'STRIDE' }]; }, 'Invalid classification'],
    [d => { d.data.threats[0].classification = [{ scheme: 'CWE', value: 'CWE-639' }]; }, 'Missing STRIDE'],
] satisfies [(decorator: AssessmentFixture) => void, string][])('rejects malformed assessment input (%s)', (edit, error) => {
    const { decorator, read } = sample();
    edit(decorator);
    expect(read).toThrow(error);
});
