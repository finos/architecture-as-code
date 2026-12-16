import { readFile } from 'node:fs/promises';
import { load } from 'js-yaml';
import { architectureInput, ruleSetInput } from './inputs.js';
import { evaluate, type Result, type RuleSet } from './rule-mapper.js';

export async function runDemo(
    ruleFile: string,
    evaluation: string,
    validate?: (rules: RuleSet, fixtures: URL) => Promise<void>
): Promise<void> {
    const fixtures = new URL('../fixtures/', import.meta.url);
    const [architectureText, ruleText] = await Promise.all([
        readFile(new URL('architecture/4017-compliance-example.architecture.json', fixtures), 'utf8'),
        readFile(new URL(`ccc-rules/${ruleFile}`, fixtures), 'utf8')
    ]);
    const architecture = architectureInput(JSON.parse(architectureText));
    const ruleSet = ruleSetInput(load(ruleText));
    await validate?.(ruleSet, fixtures);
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
}
