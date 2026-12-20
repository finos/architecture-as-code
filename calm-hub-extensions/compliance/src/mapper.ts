import type { CalmArchitectureSchema, CalmNodeSchema, CalmRelationshipSchema } from '@finos/calm-models/types';
import { compareIds } from './inputs.js';
import { classificationKey, type Objective, type Rule, type RuleSet, type Scalar } from './rule-set.js';
import type { Assessment } from './threat-model.js';

const mapperVersion = '1.0.0';

interface SchemaReference {
    url: string;
    domain: string;
    control: string;
    version: string;
}

export interface HubRequirementSchema extends Readonly<SchemaReference> {
    readonly latest: boolean;
    readonly requirementIds: readonly string[];
}

type Element =
    | { scope: 'node'; value: CalmNodeSchema }
    | { scope: 'relationship'; value: CalmRelationshipSchema };

type RequirementOutcome =
    | { outcome: 'Declared'; matchedControls: (SchemaReference & { controlId: string })[] }
    | { outcome: 'Reuse existing'; matchedSchemas: SchemaReference[] }
    | { outcome: 'Undetermined'; missingFields: string[] }
    | { outcome: 'Define new' | 'Not applicable' };

interface Signal {
    field: string;
    value: Scalar;
}

function schemaReference({ url, domain, control, version }: HubRequirementSchema): SchemaReference {
    return { url, domain, control, version };
}

function applicability(element: Element, rule: Rule): {
    signals: Signal[];
    outcome?: RequirementOutcome;
} {
    const signals: Signal[] = [];
    const typeField = element.scope === 'node' ? 'node-type' : 'relationship-type';
    const matches = element.scope === rule.scope && (element.scope === 'node'
        ? element.value['node-type'] === rule.appliesWhen.type
        : Object.prototype.hasOwnProperty.call(element.value['relationship-type'], rule.appliesWhen.type));
    if (!matches) return { signals, outcome: { outcome: 'Not applicable' } };
    signals.push({ field: typeField, value: rule.appliesWhen.type });

    const rawMetadata = element.value.metadata;
    const metadata = Array.isArray(rawMetadata)
        ? Object.fromEntries(rawMetadata.flatMap(entry => Object.entries(entry)))
        : rawMetadata ?? {};
    const missingFields: string[] = [];
    let mismatch = false;
    for (const [key, expected] of Object.entries(rule.appliesWhen.metadata ?? {}).sort(([a], [b]) => compareIds(a, b))) {
        const field = `metadata.${key}`;
        if (!Object.prototype.hasOwnProperty.call(metadata, key)) {
            missingFields.push(field);
        } else if (metadata[key] === expected) {
            signals.push({ field, value: expected });
        } else {
            mismatch = true;
        }
    }
    if (mismatch) return { signals, outcome: { outcome: 'Not applicable' } };
    if (missingFields.length) return { signals, outcome: { outcome: 'Undetermined', missingFields } };
    return { signals };
}

function checkControls(
    element: Element, requirementId: string, exactSchemas: ReadonlyMap<string, HubRequirementSchema>,
    latestByRequirement: ReadonlyMap<string, readonly SchemaReference[]>
): RequirementOutcome {
    const matchedControls = Object.entries(element.value.controls ?? {}).sort(([a], [b]) => compareIds(a, b))
        .flatMap(([controlId, control]) => {
            const urls = [...new Set(control.requirements.map(entry => entry['requirement-url']))].sort(compareIds);
            return urls.flatMap(url => {
                const schema = exactSchemas.get(url);
                return schema?.requirementIds.includes(requirementId) ? [{ controlId, ...schemaReference(schema) }] : [];
            });
        });
    if (matchedControls.length) return { outcome: 'Declared', matchedControls };
    const candidates = latestByRequirement.get(requirementId);
    return candidates?.length
        ? { outcome: 'Reuse existing', matchedSchemas: [...candidates] }
        : { outcome: 'Define new' };
}

export function mapCompliance(
    architecture: CalmArchitectureSchema, assessment: Assessment, ruleSet: RuleSet,
    schemas: readonly HubRequirementSchema[]
) {
    const elements = new Map<string, Element>();
    for (const node of architecture.nodes ?? []) elements.set(node['unique-id'], { scope: 'node', value: node });
    for (const relationship of architecture.relationships ?? []) {
        elements.set(relationship['unique-id'], { scope: 'relationship', value: relationship });
    }
    const exactSchemas = new Map<string, HubRequirementSchema>();
    const latestByRequirement = new Map<string, SchemaReference[]>();
    for (const schema of [...schemas].sort((a, b) => compareIds(a.url, b.url))) {
        if (exactSchemas.has(schema.url)) throw new Error(`Duplicate requirement schema URL ${schema.url}.`);
        exactSchemas.set(schema.url, schema);
        if (!schema.latest) continue;
        for (const id of new Set(schema.requirementIds)) {
            const candidates = latestByRequirement.get(id) ?? [];
            candidates.push(schemaReference(schema));
            latestByRequirement.set(id, candidates);
        }
    }

    const objectives = new Map(ruleSet.objectives.map(objective => [objective.id, objective]));
    const mappings = new Map(ruleSet.mappings.map(mapping => [classificationKey(mapping.classification), mapping.cccThreats]));
    const findings = [...assessment.threats].sort(([a], [b]) => compareIds(a, b)).map(([threatId, threat]) => {
        const selected = threat.classifications.flatMap(classification => mappings.get(classificationKey(classification)) ?? []);
        const cccThreatIds = [...new Set(selected.map(mapping => mapping.id))].sort(compareIds);
        const objectiveIds = [...new Set(selected.flatMap(mapping => mapping.objectives.map(entry => entry.objective)))].sort(compareIds);
        const rules = objectiveIds.flatMap(id => {
            const objective = objectives.get(id) as Objective;
            return [...objective.requirements].sort((a, b) => compareIds(a.requirementId, b.requirementId))
                .map(rule => ({ objective, rule }));
        });
        return {
            threatId,
            name: threat.name,
            cccThreatIds,
            elements: [...threat.elements].sort(compareIds).map(id => {
                const element = elements.get(id);
                if (!element) throw new Error(`Unknown assessment element ${id}.`);
                const target = { id, scope: element.scope };
                if (!rules.length) return { ...target, outcome: 'Unmapped' as const, requirements: [] };
                return {
                    ...target,
                    requirements: rules.map(({ objective, rule }) => {
                        const { signals, outcome } = applicability(element, rule);
                        return {
                            ruleId: rule.id,
                            objectiveId: objective.id,
                            objectiveName: objective.name,
                            requirementId: rule.requirementId,
                            requirementName: rule.name,
                            scope: rule.scope,
                            guidance: rule.guidance,
                            ...(rule.preferredSchemaUrl && { preferredSchemaUrl: rule.preferredSchemaUrl }),
                            signals,
                            ...(outcome ?? checkControls(element, rule.requirementId, exactSchemas, latestByRequirement)),
                        };
                    }),
                };
            }),
        };
    });

    return {
        formatVersion: 1 as const,
        assessmentId: assessment.id,
        assessmentRevision: assessment.revision,
        flowId: assessment.flowId,
        catalog: ruleSet.catalog,
        mapperVersion,
        ruleSetVersion: ruleSet.version,
        notes: [
            'The report covers the reviewed subset of the pinned CCC catalog.',
            'TLP applicability is not evaluated.',
        ],
        findings,
    };
}
