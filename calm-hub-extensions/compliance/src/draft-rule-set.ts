import { readFile } from 'node:fs/promises';
import { load } from 'js-yaml';
import { catalogSource, readCatalog } from './catalog.js';
import { assessmentFixtureNames, fixtures, loadAssessmentFixture, readJson } from './fixtures.js';
import { compareIds } from './inputs.js';

export async function draftRuleSet(catalogYaml: string) {
    const [strideYaml, links, names] = await Promise.all([
        readFile(new URL('threat-model/stride-to-ccc.yaml', fixtures), 'utf8'),
        readJson(new URL('mappings/finos-ccc-threat-control-objectives-v2026.11.json', fixtures)),
        assessmentFixtureNames(),
    ]);
    const { mappings } = load(strideYaml) as { mappings: Record<string, { threat_id: string }[]> };
    const { threats } = links as { threats: {
        'threat-id': string;
        'control-objectives': { 'control-id': string; 'control-description': string }[];
    }[] };
    const catalog = new Map(readCatalog(catalogYaml).map(objective => [objective.id, objective]));
    const assessments = await Promise.all(names.map(async name => (await loadAssessmentFixture(name)).assessment));
    return {
        catalog: catalogSource,
        ruleSetVersion: '0.1.0',
        assessments: assessments.map(assessment => ({
            id: assessment.id,
            flowId: assessment.flowId,
            threats: [...assessment.threats].sort(([a], [b]) => compareIds(a, b)).map(([id, threat]) => {
                const candidates = new Set(threat.classifications.filter(entry => entry.scheme === 'STRIDE').flatMap(({ value }) =>
                    (mappings[value.replaceAll('-', '_')] ?? []).map(entry => entry.threat_id)));
                return {
                    id,
                    ...threat,
                    candidates: [...candidates].sort(compareIds).map(threatId => ({
                        id: threatId,
                        objectives: (threats.find(entry => entry['threat-id'] === threatId)?.['control-objectives'] ?? [])
                            .map(link => {
                                const objective = catalog.get(link['control-id']);
                                return objective ?? {
                                    id: link['control-id'],
                                    description: link['control-description'],
                                    outsidePinnedCatalog: true,
                                };
                            }),
                    })),
                };
            }),
        })),
    };
}
