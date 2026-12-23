import { randomUUID } from 'node:crypto';
import type { HubClient } from './hub-client.js';
import { architectureInput, isRecord } from './inputs.js';
import { mapCompliance } from './mapper.js';
import { decorator, findingType, reportType, validateAssessment, validateReport } from './payload-schemas.js';
import { Problem } from './problem.js';
import { loadRuleSet } from './rule-set-store.js';
import { readAssessment } from './threat-model.js';

export type Report = ReturnType<typeof mapCompliance>;
const assessmentType = 'threat-model';

export class Compliance {
    constructor(private readonly hub: HubClient, private readonly domains: readonly string[], private readonly reviewer: string) {}

    target(namespace: string, resourceId: string, version: string) {
        return this.hub.architectureTarget(namespace, resourceId, version);
    }

    async latestReport(namespace: string, target: string): Promise<Report | undefined> {
        const [current] = await this.hub.decorators(namespace, target, reportType);
        if (!current) return undefined;
        if (!validateReport(current.value.data)) throw new Problem(502, 'The saved compliance report is invalid');
        return (current.value.data as { report: Report }).report;
    }

    assessments(namespace: string, target: string) {
        return this.hub.decorators(namespace, target, assessmentType);
    }

    async run(namespace: string, target: string): Promise<Report> {
        const document = await this.hub.architecture(target);
        const assessments = await this.assessments(namespace, target);
        if (assessments.length !== 1) throw new Problem(422, 'Expected one STRIDE assessment for this version');
        let architecture;
        let assessment;
        try {
            architecture = architectureInput(document);
            const { id, value } = assessments[0];
            const envelope = {
                $schema: value.schema, type: value.type, 'unique-id': value.uniqueId, target: value.target,
                'target-type': value.targetType, 'applies-to': value.appliesTo, data: value.data,
            };
            if (!validateAssessment(envelope)) throw new Problem(422, 'Invalid STRIDE assessment');
            const url = new URL(target, 'http://calm-hub');
            assessment = readAssessment(architecture, envelope, url, url, id);
        } catch {
            throw new Problem(422, 'The architecture or its STRIDE assessment is invalid');
        }

        const { ruleSet, ruleSetHash } = await loadRuleSet(this.hub, namespace, this.reviewer);
        const schemas = await this.hub.requirements(architecture, this.domains);
        const report = mapCompliance(architecture, assessment, ruleSet, schemas);
        const runId = randomUUID();
        const savedReport = decorator(reportType, runId, target, { report, runId, ruleSetHash });
        const findings = report.findings.map(({ threatId, name, elements }) => ({
            threatId,
            value: decorator(findingType, `${assessment.id}:${threatId}`, target, {
                assessmentId: assessment.id, assessmentRevision: assessment.revision,
                threatId, label: name, status: 'identified',
            }, elements.map(element => element.id)),
        }));

        const existing = await this.hub.decorators(namespace, target, findingType);
        const ids = new Map<string, number>();
        for (const { id, value } of existing) {
            if (isRecord(value.data) && typeof value.data.threatId === 'string' && !ids.has(value.data.threatId)) {
                ids.set(value.data.threatId, id);
            }
        }
        await this.hub.saveDecorator(namespace, savedReport);
        for (const { threatId, value } of findings) {
            await this.hub.saveDecorator(namespace, value, ids.get(threatId));
        }
        return report;
    }
}
