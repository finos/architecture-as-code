import { readFile } from 'node:fs/promises';
import { verifyCatalogSource } from './catalog.js';
import { draftRuleSet } from './draft-rule-set.js';

const [, , catalogFile] = process.argv;
if (!catalogFile || process.argv.length !== 3) {
    throw new Error('Usage: draft-rule-set <path to pinned Core controls.yaml>');
}

const catalogYaml = await readFile(catalogFile, 'utf8');
verifyCatalogSource(catalogYaml);
console.log(JSON.stringify(await draftRuleSet(catalogYaml), null, 2));
