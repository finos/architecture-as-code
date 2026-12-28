import type { CalmArchitecture } from '../transforms/calm-editor-transformer';
import type { ParsedRequirement } from '../../extension/services/requirement-parser';
import { getResolvedRequirement, type ControlEntry, type ControlRequirement } from '../panels/control-metadata';
import { validateCalmArchitecture, type SchemaOptions, type ValidationIssue as CoreIssue } from '../../core/validation.js';
import { checkRequirementConfig } from './requirement-validator';

export interface ValidationIssue {
    severity: 'error' | 'warning' | 'info';
    message: string;
    nodeId?: string;
    relationshipId?: string;
    controlId?: string;
}

export type ResolvedRequirements = Record<string, ParsedRequirement>;

/** The canvas uses the ids of an issue, and the Problems panel uses its JSON pointers. */
export type HostIssue = ValidationIssue & Pick<CoreIssue, 'path' | 'property' | 'relatedPath'>;

/**
 * Validate the inline config of each requirement of a control against its resolved schema. A
 * requirement that is not resolved, or does not compile, gets a warning: the canvas did not check it.
 */
export function validateControlConfig(
    controlId: string,
    control: ControlEntry,
    scopeLabel: string,
    nodeId?: string,
    resolved: ResolvedRequirements = {},
    ownerPath = ''
): HostIssue[] {
    const requirements: unknown = control?.requirements;
    if (!Array.isArray(requirements)) return [];
    const controlPath = `${ownerPath}/controls/${controlId.replace(/~/g, '~0').replace(/\//g, '~1')}`;
    return requirements.flatMap((requirement: ControlRequirement | undefined, index) =>
        validateRequirement(controlId, control, requirement, scopeLabel, nodeId, resolved, `${controlPath}/requirements/${index}`));
}

function validateRequirement(
    controlId: string,
    control: ControlEntry,
    requirement: ControlRequirement | undefined,
    scopeLabel: string,
    nodeId: string | undefined,
    resolved: ResolvedRequirements,
    pointer: string
): HostIssue[] {
    const requirementUrl = requirement?.['requirement-url'];
    // The schema check reports a `requirement-url` that is not a string.
    if (!requirementUrl || typeof requirementUrl !== 'string') return [];
    // A config-url document is not part of the architecture. `calm validate` checks it.
    if (!requirement.config && requirement['config-url']) return [];

    const issue = (severity: ValidationIssue['severity'], message: string): HostIssue =>
        ({ severity, message, nodeId, controlId, path: `${pointer}/${requirement.config ? 'config' : 'requirement-url'}` });

    const schema = getResolvedRequirement(control, resolved, requirementUrl)?.schema;
    if (!schema) {
        return [issue('warning', `Requirement for control "${controlId}" on ${scopeLabel} could not be resolved; config was not validated`)];
    }
    const result = checkRequirementConfig(schema, requirement.config ?? {});
    if (!result.ok) {
        return [issue('warning', `Requirement for control "${controlId}" on ${scopeLabel} could not be compiled (${result.error}); config was not validated`)];
    }
    return result.errors.map((message) => issue('error', `Control "${controlId}" on ${scopeLabel}: ${message}`));
}

/**
 * Control-requirement validation for every node's controls and the architecture-level
 * controls. Structural/schema validation is handled separately by calm-core.
 */
export function validateControls(
    arch: CalmArchitecture,
    resolved: ResolvedRequirements = {}
): HostIssue[] {
    const issues: HostIssue[] = [];

    for (const [index, node] of (Array.isArray(arch.nodes) ? arch.nodes : []).entries()) {
        const controls = node?.controls as
            | Record<string, ControlEntry>
            | undefined;
        if (!controls) continue;
        const id = node['unique-id'] as string | undefined;
        const name = node.name as string | undefined;
        const label = `"${name || id}"`;
        for (const [controlId, control] of Object.entries(controls)) {
            issues.push(
                ...validateControlConfig(controlId, control, label, id, resolved, `/nodes/${index}`)
            );
        }
    }

    const docControls = arch.controls as
        | Record<string, ControlEntry>
        | undefined;
    if (docControls) {
        for (const [controlId, control] of Object.entries(docControls)) {
            issues.push(
                ...validateControlConfig(controlId, control, 'the architecture', undefined, resolved)
            );
        }
    }

    return issues;
}

/**
 * Full canvas validation: CALM meta-schema + semantic rules (via calm-core)
 * combined with the control-requirement checks. calm-core owns
 * structural validation (missing unique-id/name, dangling refs, duplicates, …).
 */
export function validateArchitecture(
    arch: CalmArchitecture,
    resolved: ResolvedRequirements = {},
    schemaOptions: SchemaOptions = {}
): HostIssue[] {
    const issues: HostIssue[] = [];
    try {
        issues.push(
            ...(validateCalmArchitecture(arch as any, schemaOptions) as HostIssue[])
        );
    } catch {
        // calm-core threw on malformed input — the control checks below still run.
    }
    issues.push(...validateControls(arch, resolved));
    // Surface errors first, then warnings, then info.
    const order: Record<string, number> = { error: 0, warning: 1, info: 2 };
    issues.sort((a, b) => (order[a.severity] ?? 3) - (order[b.severity] ?? 3));
    return issues;
}
