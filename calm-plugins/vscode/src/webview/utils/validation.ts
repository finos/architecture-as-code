import type { ValidationIssue } from '../stores/canvas-store';
import type { CalmArchitecture } from '../transforms/calm-editor-transformer';
import type { ParsedRequirement } from '../../extension/services/requirement-parser';
import { getResolvedRequirement, type ControlEntry } from '../panels/control-metadata';
import { validateCalmArchitecture, type SchemaOptions } from '../../core/validation.js';
import { checkRequirementConfig } from './requirement-validator';

export type ResolvedRequirements = Record<string, ParsedRequirement>;

/**
 * Validate a control's inline config against its resolved requirement schema. A control whose
 * requirement is not resolved, or does not compile, gets a warning: the canvas did not check it.
 */
export function validateControlConfig(
    controlId: string,
    control: ControlEntry,
    scopeLabel: string,
    nodeId?: string,
    resolved: ResolvedRequirements = {}
): ValidationIssue[] {
    const requirement = control?.requirements?.[0];
    const requirementUrl = requirement?.['requirement-url'];
    if (!requirementUrl) return [];
    // A config-url document is not part of the architecture. `calm validate` checks it.
    if (!requirement.config && requirement['config-url']) return [];

    const issue = (severity: ValidationIssue['severity'], message: string): ValidationIssue =>
        ({ severity, message, nodeId, controlId });

    const schema = getResolvedRequirement(control, resolved)?.schema;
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
): ValidationIssue[] {
    const issues: ValidationIssue[] = [];

    for (const node of arch.nodes ?? []) {
        const controls = node?.controls as
            | Record<string, ControlEntry>
            | undefined;
        if (!controls) continue;
        const id = node['unique-id'] as string | undefined;
        const name = node.name as string | undefined;
        const label = `"${name || id}"`;
        for (const [controlId, control] of Object.entries(controls)) {
            issues.push(
                ...validateControlConfig(controlId, control, label, id, resolved)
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
): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    try {
        issues.push(
            ...(validateCalmArchitecture(arch as any, schemaOptions) as ValidationIssue[])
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
