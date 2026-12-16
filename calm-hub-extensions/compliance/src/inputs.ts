import type { CalmArchitectureSchema } from '@finos/calm-models/types';
import { isRecord, version, type RuleSet } from './rule-mapper.js';

type DemoArchitecture = CalmArchitectureSchema & { "unique-id": string };

function requireShape(condition: unknown, path: string): asserts condition {
    if (!condition) throw new Error(`Invalid input at ${path}`);
}

function isScalar(value: unknown): boolean {
    return value === null || ['boolean', 'number', 'string'].includes(typeof value);
}

export function architectureInput(input: unknown): DemoArchitecture {
    requireShape(isRecord(input) && typeof input['unique-id'] === 'string', 'architecture.unique-id');
    for (const collection of ['nodes', 'relationships'] as const) {
        const elements = input[collection] ?? [];
        requireShape(Array.isArray(elements), collection);
        for (const [index, element] of elements.entries()) {
            const path = `${collection}[${index}]`;
            requireShape(isRecord(element) && typeof element['unique-id'] === 'string', path);
            requireShape(collection === 'nodes' ? typeof element['node-type'] === 'string'
                : isRecord(element['relationship-type']), `${path}.type`);
            const metadata = element.metadata;
            requireShape(metadata === undefined || isRecord(metadata)
                || (Array.isArray(metadata) && metadata.every(isRecord)), `${path}.metadata`);
            if (element.controls === undefined) continue;
            requireShape(isRecord(element.controls), `${path}.controls`);
            for (const [key, control] of Object.entries(element.controls)) {
                const controlPath = `${path}.controls.${key}`;
                requireShape(isRecord(control) && Array.isArray(control.requirements), controlPath);
                for (const [entryIndex, entry] of control.requirements.entries()) {
                    requireShape(isRecord(entry) && typeof entry['requirement-url'] === 'string'
                        && ((isRecord(entry.config) && entry['config-url'] === undefined)
                            || (entry.config === undefined && typeof entry['config-url'] === 'string')),
                    `${controlPath}.requirements[${entryIndex}]`);
                }
            }
        }
    }
    return input as unknown as DemoArchitecture;
}

export function ruleSetInput(input: unknown): RuleSet {
    requireShape(isRecord(input) && typeof input['catalog-release'] === 'string'
        && typeof input['rule-set-version'] === 'string' && Array.isArray(input.rules), 'ruleset');
    const rules = input.rules.map((rule, index) => {
        const path = `rules[${index}]`;
        requireShape(isRecord(rule) && typeof rule.id === 'string'
            && typeof rule['ccc-requirement-id'] === 'string', path);
        const selector = rule['applies-to'];
        requireShape(isRecord(selector) && (selector.scope === 'node' || selector.scope === 'relationship')
            && typeof selector[`${selector.scope}-type`] === 'string', `${path}.applies-to`);
        requireShape(selector.metadata === undefined || (isRecord(selector.metadata)
            && Object.values(selector.metadata).every(isScalar)), `${path}.applies-to.metadata`);
        const control = rule['required-control'];
        requireShape(isRecord(control) && control.scope === `same-${selector.scope}`, `${path}.required-control`);
        const urls = control['accepted-requirement-urls'];
        requireShape(Array.isArray(urls) && urls.length > 0 && urls.every(url => typeof url === 'string'),
            `${path}.required-control.accepted-requirement-urls`);
        const checks = 'configuration-checks' in rule ? rule['configuration-checks'] : [];
        requireShape(Array.isArray(checks), `${path}.configuration-checks`);
        for (const [checkIndex, check] of checks.entries()) {
            const checkPath = `${path}.configuration-checks[${checkIndex}]`;
            requireShape(isRecord(check) && typeof check.id === 'string'
                && typeof check.field === 'string' && /^\/(?:[^~]|~[01])*$/.test(check.field), checkPath);
            const operators = Object.keys(check).filter(key => key !== 'id' && key !== 'field');
            requireShape(operators.length === 1 && (
                ('equals' in check && isScalar(check.equals))
                || ('minimum-version' in check && version(check['minimum-version']))
                || ('contains-all' in check && Array.isArray(check['contains-all'])
                    && check['contains-all'].length > 0 && check['contains-all'].every(isScalar))
            ), `${checkPath} (expected one supported check operator)`);
        }
        return { ...rule, 'configuration-checks': checks };
    });
    return { ...input, rules } as unknown as RuleSet;
}
