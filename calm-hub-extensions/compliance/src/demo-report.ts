import { readFile } from 'node:fs/promises';
import { load } from 'js-yaml';
import { architectureInput, ruleSetInput } from './inputs.js';
import { evaluate, type Result, type RuleSet } from './rule-mapper.js';
import type { CalmArchitectureSchema } from '@finos/calm-models/types';

export const configurationRuleFile = 'legacy/4017-ccc-mapping-rules.yaml';
export const declarationRuleFile = 'ccc-rules/4017-ccc-alternative-mapping-rules.yaml';

export async function loadRules(fixtures: URL, ruleFile: string): Promise<RuleSet> {
    return ruleSetInput(load(await readFile(new URL(ruleFile, fixtures), 'utf8')));
}

export async function runDemo(
    ruleFile: string,
    evaluation: string,
    additionalReport?: (architecture: CalmArchitectureSchema, rules: RuleSet, architectureFile: URL, fixtures: URL) => Promise<string[]>
): Promise<void> {
    const fixtures = new URL('../fixtures/', import.meta.url);
    const architectureFile = new URL('architecture/4017-compliance-example.architecture.json', fixtures);
    const [architectureText, ruleSet] = await Promise.all([
        readFile(architectureFile, 'utf8'),
        loadRules(fixtures, ruleFile)
    ]);
    const architecture = architectureInput(JSON.parse(architectureText));
    const additionalLines = await additionalReport?.(architecture, ruleSet, architectureFile, fixtures);
    const results = evaluate(architecture, ruleSet.rules);
    const statuses = ['Compliant', 'Non-compliant', 'Undetermined'] as const;
    const groups: Record<Result['status'], Result[]> = {
        'Non-compliant': [],
        Undetermined: [],
        Compliant: []
    };
    for (const result of results) groups[result.status].push(result);
    console.log('CCC compliance report');
    console.log(`Architecture  ${architecture['unique-id']}`);
    console.log(`Catalog       FINOS CCC ${ruleSet['catalog-release']} · Rule set ${ruleSet['rule-set-version']}`);
    console.log(`Evaluation    ${evaluation}`);
    console.log(`\n${groups.Compliant.length} compliant · `
        + `${groups['Non-compliant'].length} non-compliant · ${groups.Undetermined.length} undetermined`);

    for (const status of statuses) {
        const entries = groups[status];
        if (entries.length === 0) continue;
        console.log(`\n${status.toUpperCase()} (${entries.length})`);
        for (const { scope, elementId, requirementId, ruleId, reasons } of entries) {
            const label = scope === 'node' ? 'Node' : 'Relationship';
            const description = ruleId.replaceAll('-', ' ');
            if (status === 'Compliant') {
                console.log(`  ${elementId} · ${label} · ${requirementId} · ${description}`);
                continue;
            }
            console.log(`\n  ${elementId}`);
            console.log(`    ${label} · ${requirementId} · ${description}`);
            for (const reason of reasons) {
                const urls = reason.match(/https?:\/\/[^\s)]+?(?=\.?(?:\)|\s|$))/g) ?? [];
                const finding = reason.replace(/ \(https?:\/\/[^)]+\)/g, '')
                    .replace(/ for https?:\/\/.*$/, '.');
                console.log(`    • ${finding}`);
                for (const url of urls) console.log(`      ${url}`);
            }
        }
    }
    if (additionalLines?.length) console.log(`\n${additionalLines.join('\n')}`);
}
