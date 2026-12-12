import Ajv2020, { type ErrorObject, type ValidateFunction } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import controlRequirementSchema from '@finos/calm-schema/schema/control-requirement.json' with { type: 'json' };
import { CALM_SCHEMA_RELEASE } from '../../core/calm-schema-release';

// Requirements extend the control-requirement meta-schema of the release they were written for.
// It is the same in releases 1.0–1.4, so the bundled copy serves each release's $id.
const RELEASES = new Set(['1.0', '1.1', '1.2', '1.3', '1.4', CALM_SCHEMA_RELEASE]);

const ajv = new Ajv2020({ allErrors: true, strict: false, allowUnionTypes: true });
addFormats.default(ajv);
for (const release of RELEASES) {
    ajv.addSchema({
        ...controlRequirementSchema,
        $id: `https://calm.finos.org/release/${release}/meta/control-requirement.json`,
    });
}

const compiled = new WeakMap<object, ValidateFunction>();

export type RequirementConfigResult =
    | { ok: true; errors: string[] }
    | { ok: false; error: string };

function compile(schema: Record<string, unknown>): ValidateFunction {
    let validate = compiled.get(schema);
    if (!validate) {
        // A requirement's `$schema` names the standard it follows, not a JSON Schema dialect, so
        // Ajv must not load it. `$id` is dropped so that a changed requirement can compile again.
        const body = { ...schema };
        delete body.$schema;
        delete body.$id;
        validate = ajv.compile(body);
        // Ajv also caches each compiled schema object. Every re-resolve gives a new `body`, so drop
        // Ajv's entry: the WeakMap above keeps the function only while the requirement is in use.
        ajv.removeSchema(body);
        compiled.set(schema, validate);
    }
    return validate;
}

function describeError(error: ErrorObject): string {
    const path = error.instancePath.slice(1).replace(/\//g, '.');
    const subject = path ? `property "${path}"` : 'config';
    if (error.keyword === 'required') {
        const missing = (error.params as { missingProperty: string }).missingProperty;
        return `property "${path ? `${path}.` : ''}${missing}" is required`;
    }
    if (error.keyword === 'additionalProperties') {
        const extra = (error.params as { additionalProperty: string }).additionalProperty;
        return `property "${path ? `${path}.` : ''}${extra}" is not allowed`;
    }
    if (error.keyword === 'enum') {
        const allowed = (error.params as { allowedValues: unknown[] }).allowedValues;
        return `${subject} must be one of: ${allowed.map(String).join(', ')}`;
    }
    return `${subject} ${error.message}`;
}

/** Validate control config against its requirement schema, as `calm validate` does. */
export function checkRequirementConfig(
    schema: Record<string, unknown>,
    config: Record<string, unknown>
): RequirementConfigResult {
    let validate: ValidateFunction;
    try {
        validate = compile(schema);
    } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
    if (validate(config)) return { ok: true, errors: [] };
    return { ok: true, errors: [...new Set((validate.errors ?? []).map(describeError))] };
}
