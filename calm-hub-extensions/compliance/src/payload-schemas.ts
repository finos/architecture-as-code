import Ajv2020 from 'ajv/dist/2020.js';
import decorators from '@finos/calm-schema/schema/decorators.json' with { type: 'json' };
import reportSchema from '../schemas/compliance-report.schema.json' with { type: 'json' };
import assessmentSchema from '../schemas/stride-assessment.schema.json' with { type: 'json' };
import storedReportSchema from '../schemas/stored-report.schema.json' with { type: 'json' };
import findingSchema from '../schemas/threat-finding.schema.json' with { type: 'json' };
import { Problem } from './problem.js';

const ajv = new Ajv2020.default({ strict: false });
const decoratorSchema = decorators.$id + '#/defs/decorator';
const validateEnvelope = ajv.addSchema(decorators).compile({ $ref: decoratorSchema });
const validateReport = ajv.addSchema(reportSchema, 'compliance-report.schema.json').compile(storedReportSchema);
const validateFinding = ajv.compile(findingSchema);
const validateStride = ajv.compile(assessmentSchema);

export const reportType = 'compliance-report';
export const findingType = 'compliance-threat-finding';
export const ruleSetType = 'compliance-rule-set';
export const ruleSetTarget = '/compliance/rule-sets/ccc-core';

const segmentPatterns = {
    namespace: /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*$/,
    resourceId: /^[A-Za-z0-9_-]+$/,
    version: /^\d+(?:\.\d+\.\d+|-\d+-\d+)(?:-SNAPSHOT)?$/,
};

export function requireSegment(kind: keyof typeof segmentPatterns, value: string) {
    if (!segmentPatterns[kind].test(value)) throw new Problem(400, `Invalid ${kind}`);
    return value;
}

export function requireTarget(target: string) {
    if (!/^[A-Za-z0-9_/.-]+$/.test(target)) throw new Problem(400, 'Invalid decorator target');
}

export function decorator(type: string, id: string, target: string, data: object, appliesTo?: string[]) {
    requireTarget(target);
    const envelope = {
        $schema: decoratorSchema,
        'unique-id': id,
        type,
        target: [target],
        'target-type': ['architecture'],
        ...(appliesTo !== undefined && { 'applies-to': appliesTo }),
        data,
    };
    if (!validateEnvelope(envelope)
        || (type === reportType && !validateReport(data))
        || (type === findingType && !validateFinding(data))) {
        throw new Problem(500, 'Invalid compliance decorator');
    }
    return envelope;
}

export function validateAssessment(value: unknown) {
    return validateEnvelope(value) && validateStride(value);
}

export { validateReport };
