// SPDX-FileCopyrightText: 2026 CalmStudio Contributors
//
// SPDX-License-Identifier: Apache-2.0

/**
 * validation.ts — Shared CALM architecture validation engine.
 *
 * Validates a CalmArchitecture object against:
 *   1. The FINOS CALM meta-schema from the `@finos/calm-schema` package
 *      via Ajv (draft 2020-12).
 *   2. Semantic rules: dangling refs, duplicates, orphan nodes, self-loops.
 *   3. Info-level rules: nodes missing description.
 *
 * Shared between the studio (reactive store) and the MCP server. No Svelte
 * or browser dependencies — pure TypeScript.
 */

import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import type { CalmArchitecture, CalmRelationship } from './types.js';
import { getRelationshipVariant, getReferencedNodeIds } from './helpers.js';

import { CALM_SCHEMAS, rootSchemaId, selectCalmRelease } from './calm-schemas.js';
import { CALM_SCHEMA_RELEASE } from './calm-schema-release.js';
import type { LocalSchema } from './local-schema.js';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface ValidationIssue {
	severity: 'error' | 'warning' | 'info';
	message: string;
	/** unique-id of the node involved, if applicable */
	nodeId?: string;
	/** unique-id of the relationship involved, if applicable */
	relationshipId?: string;
	/** JSON path or schema path context */
	path?: string;
}

// ─── Ajv setup (CALM meta-schemas from @finos/calm-schema) ───────────────────

interface SchemaSet {
	ajv: Ajv2020;
	/** Local schemas that Ajv does not accept. */
	errors: string[];
}

/** The bundled schemas, where a local schema replaces the one with the same `$id`. */
function createSchemaSet(localSchemas: LocalSchema[]): SchemaSet {
	const ajv = new Ajv2020({ allErrors: true, strict: false, allowUnionTypes: true });
	addFormats.default(ajv);
	const schemas = new Map([...CALM_SCHEMAS.values()].flat().map((s) => [s.$id, s]));
	for (const schema of localSchemas) schemas.set(schema.$id, schema);
	const errors: string[] = [];
	for (const schema of schemas.values()) {
		try {
			ajv.addSchema(schema);
		} catch (err) {
			errors.push(`Cannot use local schema "${schema.$id}": ${err instanceof Error ? err.message : String(err)}`);
		}
	}
	return { ajv, errors };
}

const bundled = createSchemaSet([]);
const localSets = new WeakMap<LocalSchema[], SchemaSet>();

function schemaSetFor(localSchemas: LocalSchema[]): SchemaSet {
	if (localSchemas.length === 0) return bundled;
	let set = localSets.get(localSchemas);
	if (!set) {
		set = createSchemaSet(localSchemas);
		localSets.set(localSchemas, set);
	}
	return set;
}

/** The root validator (`calm.json`) of a release. Ajv compiles it on first use and caches it. */
function getCalmValidator({ ajv }: SchemaSet, release: string) {
	const v = ajv.getSchema(rootSchemaId(release));
	if (!v) throw new Error(`CALM ${release} root schema not registered with Ajv`);
	return v;
}

// ─── Schema validation ───────────────────────────────────────────────────────

/** The JSON Schema errors, and warnings about which schema was used. */
function schemaIssues(arch: CalmArchitecture, options: SchemaOptions): ValidationIssue[] {
	const { patternSchema, localSchemas = [] } = options;
	const issues: ValidationIssue[] = [];
	const { release, unknown } = selectCalmRelease((arch as Record<string, unknown>).$schema, patternSchema, localSchemas);
	if (unknown !== undefined) {
		issues.push({
			severity: 'warning',
			message: `Cannot get a CALM release from $schema "${unknown}". Validated against CALM ${release}.`,
			path: '/$schema',
		});
	}
	const set = schemaSetFor(localSchemas);
	for (const message of set.errors) issues.push({ severity: 'warning', message });
	let validateSchema;
	try {
		validateSchema = getCalmValidator(set, release);
	} catch (err) {
		// A local schema can refer to one that is not there.
		const fallback = CALM_SCHEMAS.has(release) ? release : CALM_SCHEMA_RELEASE;
		issues.push({
			severity: 'warning',
			message: `Cannot compile CALM ${release} with the local schemas: ${err instanceof Error ? err.message : String(err)}. Validated against the bundled CALM ${fallback}.`,
		});
		validateSchema = getCalmValidator(bundled, fallback);
	}
	const valid = validateSchema(arch);
	if (!valid && validateSchema.errors) {
		for (const err of validateSchema.errors) {
			issues.push(schemaErrorToIssue(err, arch));
		}
	}

	return issues;
}

/** Only the schema errors, without the canvas's own checks. */
export function schemaErrors(arch: CalmArchitecture, options: SchemaOptions = {}): string[] {
	return schemaIssues(arch, options).filter((i) => i.severity === 'error').map((i) => i.message);
}

// ─── Main validation function ─────────────────────────────────────────────────

export interface SchemaOptions {
	/** The `$schema` of the pattern that the document's `$schema` names. */
	patternSchema?: string;
	/** The schemas from `calm.schemas.additionalFolders`. */
	localSchemas?: LocalSchema[];
}

/**
 * Validate a CalmArchitecture and return all issues found.
 * Issues are sorted by severity: errors first, then warnings, then info.
 */
export function validateCalmArchitecture(arch: CalmArchitecture, options: SchemaOptions = {}): ValidationIssue[] {
	const issues: ValidationIssue[] = [];

	// 1. JSON Schema validation against the release that the document declares
	issues.push(...schemaIssues(arch, options));

	// 2. Semantic validation (only if basic structure is valid enough to traverse)
	// relationships is optional in the schema, so a document with no key still gets these checks
	if (Array.isArray(arch.nodes) && (arch.relationships === undefined || Array.isArray(arch.relationships))) {
		issues.push(...runSemanticRules(arch));
	}

	// Sort: errors first, then warnings, then info
	const severityOrder = { error: 0, warning: 1, info: 2 };
	issues.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

	return issues;
}

// ─── Schema error → ValidationIssue ──────────────────────────────────────────

function schemaErrorToIssue(
	err: { instancePath: string; message?: string; keyword?: string },
	arch: CalmArchitecture,
): ValidationIssue {
	const path = err.instancePath;
	const message = err.message ?? 'Schema validation error';

	const nodeMatch = path.match(/^\/nodes\/(\d+)/);
	const relMatch = path.match(/^\/relationships\/(\d+)/);

	let nodeId: string | undefined;
	let relationshipId: string | undefined;

	if (nodeMatch) {
		const idx = parseInt(nodeMatch[1]!, 10);
		const node = arch.nodes?.[idx];
		if (node && node['unique-id']) nodeId = node['unique-id'];
	} else if (relMatch) {
		const idx = parseInt(relMatch[1]!, 10);
		const rel = arch.relationships?.[idx];
		if (rel && rel['unique-id']) relationshipId = rel['unique-id'];
	}

	return {
		severity: 'error',
		message: path ? `${path}: ${message}` : message,
		...(nodeId !== undefined ? { nodeId } : {}),
		...(relationshipId !== undefined ? { relationshipId } : {}),
		path,
	};
}

const isObject = <T>(value: T): value is T & Record<string, unknown> => !!value && typeof value === 'object';

// ─── Semantic rules ───────────────────────────────────────────────────────────

function runSemanticRules(arch: CalmArchitecture): ValidationIssue[] {
	const issues: ValidationIssue[] = [];
	const nodeIds = new Set<string>();

	// The schema errors report malformed entries. The rules below skip them so that they cannot throw.
	const archNodes = (arch.nodes ?? []).filter(isObject);
	const archRelationships = (arch.relationships ?? []).filter(isObject);

	// Duplicate node unique-ids
	const seenNodeIds = new Set<string>();
	for (const node of archNodes) {
		if (!node['unique-id']) continue;
		if (seenNodeIds.has(node['unique-id'])) {
			issues.push({
				severity: 'error',
				message: `Duplicate node unique-id: "${node['unique-id']}"`,
				nodeId: node['unique-id'],
			});
		} else {
			seenNodeIds.add(node['unique-id']);
			nodeIds.add(node['unique-id']);
		}
	}

	// Duplicate relationship unique-ids
	const seenRelIds = new Set<string>();
	for (const rel of archRelationships) {
		if (!rel['unique-id']) continue;
		if (seenRelIds.has(rel['unique-id'])) {
			issues.push({
				severity: 'error',
				message: `Duplicate relationship unique-id: "${rel['unique-id']}"`,
				relationshipId: rel['unique-id'],
			});
		} else {
			seenRelIds.add(rel['unique-id']);
		}
	}

	// Per-relationship rules
	const connectedNodeIds = new Set<string>();
	for (const rel of archRelationships) {
		issues.push(...validateRelationshipReferences(rel, nodeIds, connectedNodeIds));
	}

	// Per-node rules
	for (const node of archNodes) {
		const nodeId = node['unique-id'];
		if (nodeId && !connectedNodeIds.has(nodeId)) {
			issues.push({
				severity: 'warning',
				message: `Node "${nodeId}" is not referenced by any relationship`,
				nodeId,
			});
		}
		if (nodeId && (typeof node.description !== 'string' || node.description.trim() === '')) {
			issues.push({
				severity: 'info',
				message: `Node "${nodeId}" has no description`,
				nodeId,
			});
		}
	}

	// Flow rules
	const flows = (arch as Record<string, unknown>).flows as Array<Record<string, unknown>> | undefined;
	if (flows && Array.isArray(flows)) {
		const flowIds = new Set<string>();
		for (const flow of flows.filter(isObject)) {
			const fid = flow['unique-id'] as string;
			if (fid && flowIds.has(fid)) {
				issues.push({ severity: 'error', message: `Duplicate flow unique-id: "${fid}"` });
			} else if (fid) {
				flowIds.add(fid);
			}
			const transitions = Array.isArray(flow.transitions) ? flow.transitions.filter(isObject) : undefined;
			if (flow.transitions === undefined || (Array.isArray(flow.transitions) && flow.transitions.length === 0)) {
				issues.push({ severity: 'warning', message: `Flow "${flow.name ?? fid}" has no transitions` });
			}
			if (transitions) {
				for (const t of transitions) {
					const refId = t['relationship-unique-id'] as string;
					if (refId && !seenRelIds.has(refId)) {
						issues.push({
							severity: 'error',
							message: `Flow "${flow.name ?? fid}" references unknown relationship "${refId}"`,
						});
					}
				}
				const seqNums = transitions.map((t) => t['sequence-number'] as number).filter((n) => typeof n === 'number').sort((a, b) => a - b);
				for (let i = 1; i < seqNums.length; i++) {
					if (seqNums[i] - seqNums[i - 1] > 1) {
						issues.push({
							severity: 'warning',
							message: `Flow "${flow.name ?? fid}" has a sequence gap: ${seqNums[i - 1]} → ${seqNums[i]}`,
						});
					}
				}
			}
		}
	}

	return issues;
}

/**
 * Per-relationship semantic checks. Handles all five nested variants.
 * Accumulates referenced node ids into `connectedNodeIds` for the
 * orphan-node check downstream.
 */
function validateRelationshipReferences(
	rel: CalmRelationship,
	nodeIds: Set<string>,
	connectedNodeIds: Set<string>,
): ValidationIssue[] {
	const issues: ValidationIssue[] = [];
	const relId = rel['unique-id'];
	const rt = rel['relationship-type'];
	if (!rt || typeof rt !== 'object') {
		issues.push({
			severity: 'error',
			message: `Relationship "${relId ?? '?'}" is missing relationship-type`,
			...(relId ? { relationshipId: relId } : {}),
		});
		return issues;
	}

	const variant = getRelationshipVariant(rt);
	const refs = getReferencedNodeIds(rel);
	for (const id of refs) connectedNodeIds.add(id);

	// Dangling-ref check (uniform across variants)
	if (nodeIds.size > 0) {
		for (const id of refs) {
			if (!nodeIds.has(id)) {
				issues.push({
					severity: 'error',
					message: `Relationship "${relId ?? '?'}" (${variant}) references unknown node "${id}"`,
					...(relId ? { relationshipId: relId } : {}),
				});
			}
		}
	}

	// Variant-specific structural checks
	if (isObject(rt.connects)) {
		const c = rt.connects;
		if (!c.source?.node) {
			issues.push({
				severity: 'error',
				message: `Relationship "${relId ?? '?'}" (connects) is missing source.node`,
				...(relId ? { relationshipId: relId } : {}),
			});
		}
		if (!c.destination?.node) {
			issues.push({
				severity: 'error',
				message: `Relationship "${relId ?? '?'}" (connects) is missing destination.node`,
				...(relId ? { relationshipId: relId } : {}),
			});
		}
		if (c.source?.node && c.destination?.node && c.source.node === c.destination.node) {
			issues.push({
				severity: 'warning',
				message: `Relationship "${relId ?? '?'}" (connects) connects a node to itself`,
				...(relId ? { relationshipId: relId } : {}),
			});
		}
	} else if (isObject(rt['composed-of'])) {
		const co = rt['composed-of'];
		if (!co.container) {
			issues.push({
				severity: 'error',
				message: `Relationship "${relId ?? '?'}" (composed-of) is missing container`,
				...(relId ? { relationshipId: relId } : {}),
			});
		}
		if (!Array.isArray(co.nodes) || co.nodes.length === 0) {
			issues.push({
				severity: 'error',
				message: `Relationship "${relId ?? '?'}" (composed-of) must list at least one child node`,
				...(relId ? { relationshipId: relId } : {}),
			});
		}
	} else if (isObject(rt.interacts)) {
		const i = rt.interacts;
		if (!i.actor) {
			issues.push({
				severity: 'error',
				message: `Relationship "${relId ?? '?'}" (interacts) is missing actor`,
				...(relId ? { relationshipId: relId } : {}),
			});
		}
		if (!Array.isArray(i.nodes) || i.nodes.length === 0) {
			issues.push({
				severity: 'error',
				message: `Relationship "${relId ?? '?'}" (interacts) must list at least one interacted node`,
				...(relId ? { relationshipId: relId } : {}),
			});
		}
	} else if (isObject(rt['deployed-in'])) {
		const d = rt['deployed-in'];
		if (!d.container) {
			issues.push({
				severity: 'error',
				message: `Relationship "${relId ?? '?'}" (deployed-in) is missing container`,
				...(relId ? { relationshipId: relId } : {}),
			});
		}
		if (!Array.isArray(d.nodes) || d.nodes.length === 0) {
			issues.push({
				severity: 'error',
				message: `Relationship "${relId ?? '?'}" (deployed-in) must list at least one deployed node`,
				...(relId ? { relationshipId: relId } : {}),
			});
		}
	}

	return issues;
}
