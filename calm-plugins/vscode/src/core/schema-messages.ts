/** Turns Ajv errors into messages that a person can act on. */

import type { ErrorObject } from 'ajv';
import type { CalmArchitecture } from './types.js';
import type { ValidationIssue } from './validation.js';

const isCombinator = ({ keyword }: ErrorObject) => keyword === 'anyOf' || keyword === 'oneOf';

const within = (path: string, parent: string) => path === parent || path.startsWith(`${parent}/`);

/**
 * Ajv reports every failed branch of an `anyOf` or `oneOf`. Keep only the errors of the closest
 * branch, or one error that names the choices when each branch only needs a different property.
 */
export function collapseBranches(errors: ErrorObject[]): ErrorObject[] {
	const result: ErrorObject[] = [];
	for (const error of errors) {
		if (!isCombinator(error)) {
			result.push(error);
			continue;
		}
		// The branch errors come directly before the combinator. Errors of a `$ref` do not have
		// its schema path, so only another local path marks the end.
		const branches: ErrorObject[] = [];
		while (result.length > 0) {
			const last = result[result.length - 1]!;
			const local = last.schemaPath.startsWith('#') && !last.schemaPath.startsWith(`${error.schemaPath}/`);
			if (local || !within(last.instancePath, error.instancePath)) break;
			branches.unshift(result.pop()!);
		}
		const groups = new Map<string, ErrorObject[]>();
		for (const branch of branches) {
			const key = branch.schemaPath.slice(0, branch.schemaPath.lastIndexOf('/'));
			groups.set(key, [...(groups.get(key) ?? []), branch]);
		}
		const all = [...groups.values()];
		const choices = all.every((g) => g.length === 1 && g[0]!.keyword === 'required' && g[0]!.instancePath === error.instancePath);
		if (all.length > 1 && choices) {
			result.push({ ...error, keyword: 'oneRequired', params: { choices: all.map((g) => g[0]!.params.missingProperty) } });
		} else if (all.length > 0) {
			result.push(...all.reduce((best, g) => (g.length < best.length ? g : best)));
		} else {
			result.push(error);
		}
	}
	return result;
}

const quoted = (values: unknown[]) => values.map((v) => JSON.stringify(v)).join(', ');

function describe({ keyword, params, message }: ErrorObject): string {
	switch (keyword) {
		case 'required':
			return `missing required property "${params.missingProperty}"`;
		case 'additionalProperties':
			return `property "${params.additionalProperty}" is not allowed`;
		case 'enum':
			return `must be one of: ${quoted(params.allowedValues)}`;
		case 'const':
			return `must be ${quoted([params.allowedValue])}`;
		case 'type':
			return `must be of type ${String(params.type)}`;
		case 'minItems':
			return `must have at least ${String(params.limit)} item${params.limit === 1 ? '' : 's'}`;
		case 'oneRequired':
			return `must have one of: ${quoted(params.choices)}`;
		default:
			return message ?? 'does not match the schema';
	}
}

const decode = (token: string) => token.replace(/~1/g, '/').replace(/~0/g, '~');

const KINDS: Record<string, string> = { nodes: 'Node', relationships: 'Relationship', flows: 'Flow' };

/** Names the place of an error, such as `Node "api" › interfaces[0]`. */
function subject(tokens: string[], arch: CalmArchitecture): string {
	const [collection, index, ...rest] = tokens;
	const entry = (arch as unknown as Record<string, Array<Record<string, unknown>> | undefined>)[collection ?? '']?.[Number(index)];
	const id = entry?.['unique-id'];
	const named = KINDS[collection ?? ''] && typeof id === 'string';
	const path = (named ? rest : tokens).reduce(
		(text, token) => (/^\d+$/.test(token) ? `${text}[${token}]` : text ? `${text}.${token}` : token),
		'',
	);
	return [named ? `${KINDS[collection!]} "${id}"` : '', path].filter(Boolean).join(' › ');
}

export function schemaErrorToIssue(error: ErrorObject, arch: CalmArchitecture): ValidationIssue {
	const tokens = error.instancePath.split('/').slice(1).map(decode);
	const where = subject(tokens, arch);
	const text = describe(error);
	const { missingProperty, additionalProperty } = error.params as { missingProperty?: string; additionalProperty?: string };

	const id = (collection: 'nodes' | 'relationships') =>
		tokens[0] === collection ? arch[collection]?.[Number(tokens[1])]?.['unique-id'] : undefined;
	const nodeId = id('nodes');
	const relationshipId = id('relationships');

	return {
		severity: 'error',
		message: where ? `${where}: ${text}` : text.charAt(0).toUpperCase() + text.slice(1),
		...(nodeId ? { nodeId } : {}),
		...(relationshipId ? { relationshipId } : {}),
		path: missingProperty ? `${error.instancePath}/${missingProperty}` : error.instancePath,
		...(additionalProperty ? { property: additionalProperty } : {}),
	};
}
