import Ajv2020 from 'ajv/dist/2020.js';
import ruleSetSchema from '../schemas/rule-set.schema.json' with { type: 'json' };
import { catalogSource } from './catalog.js';
import { compareIds } from './inputs.js';

export type Scope = 'node' | 'relationship';
export type Scalar = string | boolean | number | null;

export interface Guidance {
    readonly configuration: string;
    readonly evidence: string;
    readonly drafting: string;
}

export interface Rule {
    readonly id: string;
    readonly requirementId: string;
    readonly name: string;
    readonly scope: Scope;
    readonly appliesWhen: {
        readonly type: string;
        readonly metadata?: Readonly<Record<string, Scalar>>;
    };
    readonly preferredSchemaUrl?: string;
    readonly guidance: Guidance;
}

export interface Objective {
    readonly id: string;
    readonly name: string;
    readonly requirements: readonly Rule[];
    readonly skipped: readonly { readonly requirementId: string; readonly reason: string }[];
}

export interface Classification {
    readonly scheme: string;
    readonly value: string;
}

interface ThreatMapping {
    readonly classification: Classification;
    readonly cccThreats: readonly {
        readonly id: string;
        readonly description: string;
        readonly objectives: readonly { readonly objective: string; readonly description: string }[];
    }[];
}

export function classificationKey({ scheme, value }: Classification): string {
    return JSON.stringify([scheme, value]);
}

export interface CatalogIndex {
    readonly catalog: { readonly [K in keyof typeof catalogSource]: string };
    readonly objectives: Readonly<Record<string, readonly string[]>>;
}

export interface RuleSet {
    readonly framework: 'FINOS CCC';
    readonly version: string;
    readonly catalog: CatalogIndex['catalog'];
    readonly mappings: readonly ThreatMapping[];
    readonly objectives: readonly Objective[];
}

const ajv = new Ajv2020.default({ allErrors: true });
const isRuleSet = ajv.compile<RuleSet>(ruleSetSchema);

function freezeJson(value: object): void {
    for (const child of Object.values(value)) {
        if (child !== null && typeof child === 'object') freezeJson(child);
    }
    Object.freeze(value);
}

function unique(values: Iterable<string>, label: string): Set<string> {
    const seen = new Set<string>();
    for (const value of values) {
        if (seen.has(value)) throw new Error(`Duplicate ${label} ${value}.`);
        seen.add(value);
    }
    return seen;
}

export function readRuleSet(input: unknown, catalog: CatalogIndex): {
    ruleSet: RuleSet;
    warnings: string[];
} {
    if (!isRuleSet(input)) throw new Error(`Invalid rule set: ${ajv.errorsText(isRuleSet.errors)}.`);
    const ruleSet = structuredClone(input);
    for (const key of ['release', 'commit', 'url'] as const) {
        if (ruleSet.catalog[key] !== catalogSource[key] || catalog.catalog[key] !== catalogSource[key]) {
            throw new Error(`Rule set and requirement index must use the pinned CCC catalog ${key}.`);
        }
    }
    const objectiveIds = unique(ruleSet.objectives.map(objective => objective.id), 'objective');
    unique(ruleSet.objectives.flatMap(objective => objective.requirements.map(rule => rule.id)), 'rule');
    unique(ruleSet.mappings.map(mapping => classificationKey(mapping.classification)), 'classification mapping');
    for (const mapping of ruleSet.mappings) {
        unique(mapping.cccThreats.map(threat => threat.id), 'CCC threat');
        for (const threat of mapping.cccThreats) {
            for (const objective of unique(threat.objectives.map(entry => entry.objective), 'mapped objective')) {
                if (!objectiveIds.has(objective)) throw new Error(`Unknown mapped objective ${objective}.`);
            }
        }
    }
    const warnings: string[] = [];
    for (const objective of ruleSet.objectives) {
        const catalogRequirements = catalog.objectives[objective.id];
        if (!catalogRequirements) throw new Error(`Unknown CCC objective ${objective.id}.`);
        const reviewed = unique([...objective.requirements, ...objective.skipped].map(entry => entry.requirementId), 'reviewed requirement');
        for (const id of reviewed) {
            if (!catalogRequirements.includes(id)) throw new Error(`Unknown requirement ${id} for ${objective.id}.`);
        }
        for (const id of catalogRequirements) {
            if (!reviewed.has(id)) warnings.push(`Requirement ${id} is neither included nor skipped.`);
        }
    }
    freezeJson(ruleSet);
    return { ruleSet, warnings: warnings.sort(compareIds) };
}
