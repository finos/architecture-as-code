import { readFile } from 'node:fs/promises';
import Ajv2020 from 'ajv/dist/2020.js';
import reportSchema from '../schemas/compliance-report.schema.json' with { type: 'json' };
import catalog from '../fixtures/ccc-rules/core-v2026.11-requirement-index.json' with { type: 'json' };
import { fixtures, loadAssessmentFixture, readJson } from './fixtures.js';
import { isRecord } from './inputs.js';
import { mapCompliance } from './mapper.js';
import { readRuleSet } from './rule-set.js';

const ajv = new Ajv2020.default({ allErrors: true });
const isReport = ajv.compile(reportSchema);

export async function offlineReport(assessmentFile: string, ruleSetFile: URL): Promise<{
    report: ReturnType<typeof mapCompliance>;
    warnings: string[];
}> {
    const [sample, rules, schemas] = await Promise.all([
        loadAssessmentFixture(assessmentFile),
        readFile(ruleSetFile, 'utf8'),
        fixtureSchemas(),
    ]);
    const { ruleSet, warnings } = readRuleSet(JSON.parse(rules), catalog);
    const report = mapCompliance(sample.architecture, sample.assessment, ruleSet, schemas);
    if (!isReport(report)) throw new Error(`Invalid compliance report: ${ajv.errorsText(isReport.errors)}.`);
    return { report, warnings };
}

async function fixtureSchemas() {
    const localUrls = await readJson(new URL('url-mapping.json', fixtures)) as Record<string, string>;
    const paths = Object.entries(localUrls).filter(([, path]) => path.startsWith('controls-req-framework/'));
    return Promise.all(paths.map(async ([url, path]) => {
        const document = await readJson(new URL(path, fixtures));
        if (!isRecord(document) || document.$id !== url || !Array.isArray(document['framework-mappings'])) {
            throw new Error(`Invalid fixture requirement schema for ${url}.`);
        }
        const requirementIds = document['framework-mappings'].flatMap(entry =>
            isRecord(entry) && entry.framework === 'FINOS CCC' && typeof entry['requirement-id'] === 'string'
                ? [entry['requirement-id']] : []);
        if (!requirementIds.length) throw new Error(`Missing FINOS CCC mappings for ${url}.`);
        return {
            url,
            domain: 'demo-common-cloud-controls',
            control: path.split('/').at(-1)!.replace('.requirement.json', ''),
            version: '1.0.0',
            latest: true,
            requirementIds,
        };
    }));
}
