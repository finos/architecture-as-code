import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { offlineReport } from './offline-report.js';

const [, , assessment, rules] = process.argv;
if (!assessment || process.argv.length > 4) {
    throw new Error('Usage: offline-report <assessment fixture filename> [absolute path to a rule-set JSON file]');
}
const ruleSetFile = rules
    ? pathToFileURL(resolve(rules))
    : new URL('../fixtures/ccc-rules/0.1.0.rule-set.json', import.meta.url);
const { report, warnings } = await offlineReport(assessment, ruleSetFile);
for (const warning of warnings) console.error(warning);
console.log(JSON.stringify(report, null, 2));
