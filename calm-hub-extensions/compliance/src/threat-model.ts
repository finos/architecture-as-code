import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { load } from 'js-yaml';
import type { CalmArchitectureSchema } from '@finos/calm-models/types';
import { configurationRuleFile, loadRules } from './demo-report.js';
import { validateFrameworkMappings } from './framework-mappings.js';
import { evaluate, isRecord, type RuleSet } from './rule-mapper.js';

function requireInput(condition: unknown, message: string): asserts condition {
    if (!condition) throw new Error(message);
}

function isId(value: unknown): value is string {
    return typeof value === 'string' && value.trim().length > 0;
}

function isIdList(value: unknown): value is string[] {
    return Array.isArray(value) && value.length > 0 && value.every(isId)
        && new Set(value).size === value.length;
}

function readAssessment(architecture: CalmArchitectureSchema, decorator: unknown, decoratorFile: URL, architectureFile: URL) {
    requireInput(isRecord(decorator) && decorator.type === 'threat-model'
        && isDeepStrictEqual(decorator['target-type'], ['architecture'])
        && isIdList(decorator.target) && decorator.target.length === 1
        && new URL(decorator.target[0], decoratorFile).href === architectureFile.href,
    'Threat model must target the demo architecture.');
    const data = decorator.data;
    requireInput(isRecord(data) && isId(data.flow) && data.methodology === 'STRIDE'
        && Array.isArray(data.threats) && isIdList(decorator['applies-to']),
    'Invalid STRIDE threat model.');
    const flow = architecture.flows?.find(candidate => candidate['unique-id'] === data.flow);
    requireInput(flow, `Unknown threat model flow ${data.flow}.`);
    const elements = new Set([
        ...(architecture.nodes ?? []).map(node => node['unique-id']),
        ...(architecture.relationships ?? []).map(relationship => relationship['unique-id'])
    ]);
    const appliesTo = new Set(decorator['applies-to']);
    requireInput(appliesTo.has(data.flow), `Threat model applies-to must include flow ${data.flow}.`);
    for (const id of appliesTo) {
        requireInput(id === data.flow || elements.has(id), `Unknown threat model element ${id}.`);
    }
    const boundaries = data['trust-boundaries'] ?? [];
    requireInput(Array.isArray(boundaries), 'Invalid threat model trust boundaries.');
    const boundaryIds = new Set<string>();
    for (const boundary of boundaries) {
        requireInput(isRecord(boundary) && isId(boundary['unique-id']) && isId(boundary.name)
            && isIdList(boundary.elements), 'Invalid threat model trust boundary.');
        const id = boundary['unique-id'];
        requireInput(!boundaryIds.has(id), `Duplicate trust boundary ${id}.`);
        boundaryIds.add(id);
        for (const element of boundary.elements) {
            requireInput(elements.has(element) && appliesTo.has(element), `Invalid trust boundary element ${element}.`);
        }
    }
    const sequenceNumbers = new Set(flow.transitions.map(transition => transition['sequence-number']));
    const threats = new Map<string, { name: string; elements: string[] }>();
    for (const threat of data.threats) {
        requireInput(isRecord(threat) && isId(threat['unique-id']) && isId(threat.name)
            && isIdList(threat['applies-to']), 'Invalid threat in threat model.');
        const id = threat['unique-id'];
        requireInput(!threats.has(id), `Duplicate threat ${id}.`);
        for (const element of threat['applies-to']) {
            requireInput(elements.has(element) && appliesTo.has(element), `Invalid element ${element} on threat ${id}.`);
        }
        const steps = threat['sequence-numbers'];
        requireInput(steps === undefined || (Array.isArray(steps) && steps.length > 0
            && new Set(steps).size === steps.length && steps.every(step => sequenceNumbers.has(step))),
        `Invalid transition sequence number on threat ${id}.`);
        threats.set(id, { name: threat.name, elements: threat['applies-to'] });
    }
    return { flow, threats };
}

export function threatModelReport(
    architecture: CalmArchitectureSchema,
    decorator: unknown,
    mapping: unknown,
    mappingRules: RuleSet,
    configurationRules: RuleSet,
    decoratorFile: URL,
    architectureFile: URL
): string[] {
    const { flow, threats } = readAssessment(architecture, decorator, decoratorFile, architectureFile);
    requireInput(isRecord(mapping) && Array.isArray(mapping.mappings), 'Invalid threat-to-CCC mappings.');
    requireInput(mappingRules['catalog-release'] === configurationRules['catalog-release'],
        'Declaration and configuration rules must use the same CCC catalog release.');
    const seen = new Set<string>();
    const findings = new Map<string, string[]>();
    for (const entry of mapping.mappings) {
        requireInput(isRecord(entry) && isId(entry['threat-id']) && isId(entry['element-id']) && isId(entry['rule-id']),
            'Invalid threat-to-CCC mapping entry.');
        const { 'threat-id': threatId, 'element-id': elementId, 'rule-id': ruleId } = entry;
        const threat = threats.get(threatId);
        requireInput(threat, `Unknown threat ${threatId} in CCC mapping.`);
        requireInput(threat.elements.includes(elementId), `Element ${elementId} is outside the scope of threat ${threatId}.`);
        const key = JSON.stringify([threatId, elementId, ruleId]);
        requireInput(!seen.has(key), `Duplicate CCC mapping for ${threatId}, ${elementId}, and ${ruleId}.`);
        seen.add(key);
        const declarationRules = mappingRules.rules.filter(rule => rule.id === ruleId);
        const checkRules = configurationRules.rules.filter(rule => rule.id === ruleId);
        requireInput(declarationRules.length === 1, `Expected one declaration rule for ${ruleId}.`);
        requireInput(checkRules.length === 1, `Expected one configuration rule for ${ruleId}.`);
        const [declarationRule] = declarationRules;
        const [checkRule] = checkRules;
        requireInput(declarationRule['configuration-checks'].length === 0 && checkRule['configuration-checks'].length > 0
            && declarationRule['ccc-requirement-id'] === checkRule['ccc-requirement-id']
            && isDeepStrictEqual(declarationRule['applies-to'], checkRule['applies-to'])
            && isDeepStrictEqual(declarationRule['required-control'], checkRule['required-control']),
        `Inconsistent declaration and configuration rules for ${ruleId}.`);
        const declaration = evaluate(architecture, [declarationRule]).find(result => result.elementId === elementId);
        const configuration = declaration?.status === 'Compliant'
            ? evaluate(architecture, [checkRule]).find(result => result.elementId === elementId)
            : undefined;
        const rows = findings.get(threatId) ?? [];
        rows.push(
            `    ${elementId} · ${declarationRule['ccc-requirement-id']}`,
            ...declarationRule['required-control']['accepted-requirement-urls'].map(url => `      CALM requirement  ${url}`),
            `      Control declaration  ${declaration?.status ?? 'Not applicable to this element'}`,
            `      Configuration check  ${configuration?.status ?? 'Not evaluated'}`,
            ...((configuration ?? declaration)?.reasons ?? []).map(reason => `        • ${reason}`)
        );
        findings.set(threatId, rows);
    }
    return [
        'THREAT MODEL',
        `Flow  ${flow.name} · ${flow['unique-id']}`,
        ...Array.from(threats, ([id, threat]) => [
            '',
            `  ${threat.name} · ${id}`,
            ...(findings.get(id) ?? ['    No CCC mapping configured'])
        ]).flat()
    ];
}

export async function loadThreatModelReport(
    architecture: CalmArchitectureSchema, rules: RuleSet, architectureFile: URL, fixtures: URL
): Promise<string[]> {
    const decoratorFile = new URL('threat-model/record-audit-event.decorator.json', fixtures);
    const [decorator, mapping, configurationRules] = await Promise.all([
        readFile(decoratorFile, 'utf8'),
        readFile(new URL('threat-model/record-audit-event.mappings.yaml', fixtures), 'utf8'),
        loadRules(fixtures, configurationRuleFile),
        validateFrameworkMappings(rules, fixtures)
    ]);
    return threatModelReport(architecture, JSON.parse(decorator), load(mapping), rules, configurationRules,
        decoratorFile, architectureFile);
}
