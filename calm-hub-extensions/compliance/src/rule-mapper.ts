import type { CalmArchitectureSchema, CalmControlsSchema } from '@finos/calm-models/types';

type Value = string | number | boolean | null;
type Check = { id: string; field: string } & (
    { equals: Value } | { 'minimum-version': string } | { 'contains-all': Value[] }
);

export type Rule = {
    id: string;
    'ccc-requirement-id': string;
    'applies-to': { metadata?: Record<string, Value> } & (
        { scope: 'node'; 'node-type': string } |
        { scope: 'relationship'; 'relationship-type': string }
    );
    'required-control': {
        scope: 'same-node' | 'same-relationship';
        'accepted-requirement-urls': string[];
    };
    'configuration-checks': Check[];
};

export type RuleSet = {
    'catalog-release': string;
    'rule-set-version': string;
    rules: Rule[];
};

export type Result = {
    scope: 'node' | 'relationship';
    elementId: string;
    ruleId: string;
    requirementId: string;
    status: 'Compliant' | 'Non-compliant' | 'Undetermined';
    reasons: string[];
};

export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function version(value: unknown): [bigint, bigint] | undefined {
    if (typeof value !== 'string' || !/^\d+\.\d+$/.test(value)) return undefined;
    const [major, minor] = value.split('.');
    return [BigInt(major), BigInt(minor)];
}

function fieldAt(config: Record<string, unknown>, pointer: string): unknown {
    let value: unknown = config;
    for (const token of pointer.slice(1).split('/')) {
        const key = token.replaceAll('~1', '/').replaceAll('~0', '~');
        if (Array.isArray(value) && /^(0|[1-9]\d*)$/.test(key)) {
            value = value[Number(key)];
        } else {
            value = isRecord(value) && Object.prototype.hasOwnProperty.call(value, key)
                ? value[key] : undefined;
        }
    }
    return value;
}

function checkConfig(config: Record<string, unknown>, check: Check): string[] {
    const actual = fieldAt(config, check.field);
    const observed = actual === undefined ? 'is missing' : `is ${JSON.stringify(actual)}`;
    const finding = `${check.id}: ${check.field} ${observed}.`;
    if ('equals' in check) {
        return actual === check.equals ? [] : [`${finding} Expected ${JSON.stringify(check.equals)}.`];
    }
    if ('contains-all' in check) {
        const missing = check['contains-all'].filter(value => !Array.isArray(actual) || !actual.includes(value));
        return missing.length ? [`${finding} Missing required entries ${JSON.stringify(missing)}.`] : [];
    }
    const minimum = check['minimum-version'];
    const [major, minor] = version(minimum)!;
    const parsed = version(actual);
    return parsed && (parsed[0] > major || (parsed[0] === major && parsed[1] >= minor))
        ? [] : [`${finding} Expected version ${minimum} or higher.`];
}

function controlFindings(controls: CalmControlsSchema | undefined, rule: Rule): string[] {
    const accepted = rule['required-control']['accepted-requirement-urls'];
    const candidates = Object.entries(controls ?? {}).flatMap(([key, control]) =>
        control.requirements.flatMap((entry, index) => {
            if (!accepted.includes(entry['requirement-url'])) return [];
            if (rule['configuration-checks'].length === 0) return [[]];
            const findings = 'config' in entry
                ? rule['configuration-checks'].flatMap(check => checkConfig(entry.config, check))
                : [`Configuration is external (${entry['config-url']}). Required inline evidence is unavailable.`];
            return [findings.map(finding => `${key} requirement ${index + 1}: ${finding}`)];
        })
    );
    if (candidates.length === 0) return [`Missing same-element control for ${accepted.join(' or ')}.`];
    return candidates.some(findings => findings.length === 0) ? [] : candidates.flat();
}

export function evaluate(architecture: CalmArchitectureSchema, rules: Rule[]): Result[] {
    return rules.flatMap(rule => {
        const selector = rule['applies-to'];
        const elements = selector.scope === 'node'
            ? (architecture.nodes ?? []).filter(node => node['node-type'] === selector['node-type'])
            : (architecture.relationships ?? []).filter(relationship =>
                Object.prototype.hasOwnProperty.call(relationship['relationship-type'], selector['relationship-type'])
            );
        return elements.flatMap((element): Result[] => {
            const metadata = Array.isArray(element.metadata)
                ? Object.assign({}, ...element.metadata) as Record<string, unknown>
                : element.metadata ?? {};
            const predicates = Object.entries(selector.metadata ?? {});
            const missing = predicates.filter(([key]) => !Object.prototype.hasOwnProperty.call(metadata, key));
            if (predicates.some(([key, expected]) =>
                Object.prototype.hasOwnProperty.call(metadata, key) && metadata[key] !== expected
            )) return [];
            const reasons = missing.length
                ? missing.map(([key]) => `Missing applicability metadata ${key}.`)
                : controlFindings(element.controls, rule);
            return [{
                scope: selector.scope,
                elementId: element['unique-id'],
                ruleId: rule.id,
                requirementId: rule['ccc-requirement-id'],
                status: missing.length ? 'Undetermined' : reasons.length ? 'Non-compliant' : 'Compliant',
                reasons
            }];
        });
    });
}
