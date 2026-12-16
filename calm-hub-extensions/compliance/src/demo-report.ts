import { readFile } from 'node:fs/promises';
import { load } from 'js-yaml';
import { architectureInput, ruleSetInput } from './inputs.js';
import { evaluate, type RuleSet } from './rule-mapper.js';

export async function runDemo(ruleFile: string, validate?: (rules: RuleSet, fixtures: URL) => Promise<void>): Promise<void> {
    const fixtures = new URL('../fixtures/', import.meta.url);
    const [architectureText, ruleText] = await Promise.all([
        readFile(new URL('architecture/4017-compliance-example.architecture.json', fixtures), 'utf8'),
        readFile(new URL(`ccc-rules/${ruleFile}`, fixtures), 'utf8')
    ]);
    const architecture = architectureInput(JSON.parse(architectureText));
    const ruleSet = ruleSetInput(load(ruleText));
    await validate?.(ruleSet, fixtures);
    const results = evaluate(architecture, ruleSet.rules);
    console.log(`${architecture['unique-id']} | FINOS CCC ${ruleSet['catalog-release']} | rule set ${ruleSet['rule-set-version']}`);
    const counts = { Compliant: 0, 'Non-compliant': 0, Undetermined: 0 };
    for (const result of results) {
        counts[result.status]++;
        console.log(`${result.scope} ${result.elementId} | ${result.requirementId} | ${result.ruleId} | ${result.status}`);
        for (const reason of result.reasons) console.log(`  ${reason}`);
    }
    console.log(`${counts.Compliant} compliant, ${counts['Non-compliant']} non-compliant, ${counts.Undetermined} undetermined`);
}

