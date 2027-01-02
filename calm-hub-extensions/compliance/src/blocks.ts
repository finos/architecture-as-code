import { catalogSource } from './catalog.js';
import type { Report } from './run.js';

export function complianceBlocks(version: string, canRun: boolean, report?: Report, assessmentId?: string) {
    const runForm = canRun ? [{ type: 'form', form: 'run' }] : [];
    const summary = {
        type: 'table',
        columns: ['Architecture version', 'Assessment', 'CCC release'],
        rows: [[version, report?.assessmentId ?? assessmentId ?? 'No single linked STRIDE assessment',
            report?.catalog.release ?? catalogSource.release]],
    };
    if (!report) {
        return { hubApi: 0, blocks: [summary, {
            type: 'alert', tone: 'info',
            text: canRun ? 'Run compliance analysis to see findings for this version.' : 'No compliance report is saved for this version.',
        }, ...runForm] };
    }

    const rows = report.findings.flatMap(threat => threat.elements.flatMap(element =>
        'outcome' in element
            ? [[threat.name, element.id, '', element.outcome, '']]
            : element.requirements.map(requirement => [
                threat.name, element.id, `${requirement.requirementId} ${requirement.requirementName}`,
                requirement.outcome === 'Declared' ? 'Control declared' : requirement.outcome,
                'missingFields' in requirement ? requirement.missingFields.join(', ')
                    : 'matchedControls' in requirement ? requirement.matchedControls.map(match => match.url).join(', ')
                        : 'matchedSchemas' in requirement ? requirement.matchedSchemas.map(match => match.url).join(', ')
                            : '',
            ])));
    return { hubApi: 0, blocks: [
        summary,
        { type: 'alert', tone: 'info', text: `${report.findings.length} assessed threats. Configuration values are not checked.` },
        { type: 'table', columns: ['Threat', 'Element', 'Requirement', 'Outcome', 'Evidence or missing fields'], rows },
        ...runForm,
    ] };
}
