import { readFile } from 'node:fs/promises';
import { isRecord, type RuleSet } from './rule-mapper.js';

export async function validateFrameworkMappings(rules: RuleSet, fixtures: URL): Promise<void> {
    const mapping: unknown = JSON.parse(await readFile(new URL('url-mapping-framework.json', fixtures), 'utf8'));
    if (!isRecord(mapping)) throw new Error('Invalid framework URL mapping.');

    for (const rule of rules.rules) {
        for (const url of rule['required-control']['accepted-requirement-urls']) {
            const path = mapping[url];
            if (typeof path !== 'string' || !/^controls-req-framework\/[\w.-]+\.json$/.test(path)) {
                throw new Error(`Missing local framework requirement for ${url}.`);
            }
            const requirement: unknown = JSON.parse(await readFile(new URL(path, fixtures), 'utf8'));
            if (!isRecord(requirement) || requirement.$id !== url
                || !Array.isArray(requirement['framework-mappings'])
                || !requirement['framework-mappings'].some(entry => isRecord(entry)
                    && entry.framework === 'FINOS CCC'
                    && entry['requirement-id'] === rule['ccc-requirement-id'])) {
                throw new Error(`Invalid FINOS CCC mapping for ${url}, expected ${rule['ccc-requirement-id']}.`);
            }
        }
    }
}
