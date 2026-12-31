// Pure, framework-free helpers for building and enriching CALM control entries.
// Shared by ControlsList (rendering), App (attach + webview enrichment), the
// ControlPicker, and StandardNodeCreator so control shape logic lives in one
// testable place.

import type {
    ParsedRequirement,
    RequirementIdentity,
} from '../../extension/services/requirement-parser';
import type { ControlIdentity } from '../../extension/types/messages';
import { tagsFromIdentity } from '../../extension/services/hub-client';
import { makeControlMapKey } from '../../extension/services/control-curie';

export interface ControlRequirement {
    'requirement-url'?: string;
    'config-url'?: string;
    config?: Record<string, unknown>;
}

export interface ControlEntry {
    description?: string;
    requirements?: ControlRequirement[];
    /** `validation` is the copy of the requirement that older canvas versions wrote. */
    metadata?: Record<string, unknown> & { validation?: unknown };
    /** Hub identity from the picker, used to resolve enrichment without parsing the CURIE. */
    hubIdentity?: ControlIdentity;
}

/** Base fields seeded into inline config from a requirement's identity constants. */
export function seedBaseConstants(
    identity: RequirementIdentity
): Record<string, string> {
    return {
        'control-id': identity.controlId,
        name: identity.name,
        description: identity.description,
    };
}

/** The requirement now lives in canvas state, so the copy that older versions wrote is removed. */
export function stripValidationMetadata(control: ControlEntry): ControlEntry {
    if (!control?.metadata || !('validation' in control.metadata)) return control;
    const metadata = { ...control.metadata };
    delete metadata.validation;
    const result: ControlEntry = { ...control, metadata };
    if (Object.keys(metadata).length === 0) delete result.metadata;
    return result;
}

/** A control that the user adds by hand. A requirement needs `config` or `config-url`, so it has none yet. */
export function newControl(): ControlEntry {
    return { description: '', requirements: [] };
}

export const isEntry = (value: unknown) => !!value && typeof value === 'object' && !Array.isArray(value);

/** The requirements that are objects. A file can hold any JSON, and the schema check reports the rest. */
export function requirementsOf(control: { requirements?: unknown }): ControlRequirement[] {
    return Array.isArray(control.requirements) ? (control.requirements.filter(isEntry) as ControlRequirement[]) : [];
}

/** Whether a value can be written to the first requirement without replacing what the file has. */
export function canSetValue(control: { requirements?: unknown }): boolean {
    const { requirements } = control;
    if (requirements === undefined) return true;
    if (!Array.isArray(requirements)) return false;
    if (requirements.length === 0) return true;
    const first: unknown = requirements[0];
    if (!isEntry(first)) return false;
    const { 'requirement-url': url, 'config-url': configUrl } = first as Record<string, unknown>;
    return [url, configUrl].every((value) => value === undefined || typeof value === 'string');
}

/** The first requirement's `requirement-url`, if any. */
export function getRequirementUrl(control: ControlEntry): string | undefined {
    const url: unknown = control?.requirements?.[0]?.['requirement-url'];
    return typeof url === 'string' ? url : undefined;
}

/**
 * Key of a resolved requirement in canvas state. Tagged GitHub controls can share a CURIE, so
 * their key adds the Hub identity, as `makeControlMapKey` does. Other controls use the
 * requirement-url itself, which keeps local paths that differ only in punctuation apart.
 */
export function requirementCacheKey(ref: string, identity?: ControlIdentity): string {
    const identityKey = makeControlMapKey(ref, identity);
    return identityKey === makeControlMapKey(ref) ? ref : `${ref}#${identityKey}`;
}

/** The Hub identity of a requirement-url. A control keeps only that of its first one, which the picker sets. */
export function getRequirementIdentity(control: ControlEntry, ref: string): ControlIdentity | undefined {
    return ref === getRequirementUrl(control) ? control.hubIdentity : undefined;
}

/** The resolved requirement of one requirement-url of a control, the first by default, if any. */
export function getResolvedRequirement(
    control: ControlEntry,
    resolved: Record<string, ParsedRequirement> = {},
    ref = getRequirementUrl(control)
): ParsedRequirement | undefined {
    return ref ? resolved[requirementCacheKey(ref, getRequirementIdentity(control, ref))] : undefined;
}

/** Whether the first requirement pins a `config-url` (inline config is then read-only). */
export function hasConfigUrl(control: ControlEntry): boolean {
    return typeof control?.requirements?.[0]?.['config-url'] === 'string';
}

/** Read a per-property inline config value from the first requirement. */
export function getPropertyValue(
    control: ControlEntry,
    propName: string
): unknown {
    return control?.requirements?.[0]?.config?.[propName];
}

/** Immutably set a per-property inline config value on the first requirement. */
export function setPropertyValue(
    control: ControlEntry,
    propName: string,
    value: unknown
): ControlEntry {
    if (!canSetValue(control)) return control;
    const reqs = [...(control.requirements ?? [])];
    if (reqs.length === 0) reqs.push({ 'requirement-url': '' });
    const config = { ...(reqs[0].config ?? {}) };
    config[propName] = value;
    reqs[0] = { ...reqs[0], config };
    return { ...control, requirements: reqs };
}

/**
 * Build a fresh control entry from a resolved requirement and its reference.
 * Seeds base identity constants into the inline config so `calm validate` accepts it.
 */
export function buildControlEntry(
    ref: string,
    parsed: ParsedRequirement,
    identity?: ControlIdentity
): ControlEntry {
    return {
        ...(tagsFromIdentity(identity) ? { hubIdentity: identity } : {}),
        description: parsed.identity.description,
        requirements: [
            {
                'requirement-url': ref,
                config: seedBaseConstants(parsed.identity),
            },
        ],
    };
}

/**
 * Seed any missing base constants from a resolved requirement — preserving values
 * the user has already filled in — and drop a `metadata.validation` copy.
 * Used by the webview enrichment flow after `requestControlResolve` succeeds.
 */
export function enrichControlWithRequirement(
    control: ControlEntry,
    parsed: ParsedRequirement
): ControlEntry {
    const reqs = [...(control.requirements ?? [])];
    if (reqs.length === 0) reqs.push({ 'requirement-url': '' });
    if (!reqs[0]['config-url']) {
        const config = { ...(reqs[0].config ?? {}) };
        const base = seedBaseConstants(parsed.identity);
        for (const [k, v] of Object.entries(base)) {
            if (config[k] === undefined) config[k] = v;
        }
        reqs[0] = { ...reqs[0], config };
    }

    const description =
        !control.description || control.description.trim() === ''
            ? parsed.identity.description
            : control.description;

    return stripValidationMetadata({
        ...control,
        description,
        requirements: reqs,
    });
}

/** Whether a control has a requirement-url whose requirement schema is not resolved yet. */
export function needsEnrichment(
    control: ControlEntry,
    resolved: Record<string, ParsedRequirement> = {}
): boolean {
    return !!getRequirementUrl(control) && !getResolvedRequirement(control, resolved)?.schema;
}

/** Sort ascending Hub versions and return the latest (last element), or undefined. */
export function latestVersion(versions: string[]): string | undefined {
    return versions.length > 0 ? versions[versions.length - 1] : undefined;
}
