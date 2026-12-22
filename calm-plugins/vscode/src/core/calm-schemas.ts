/// <reference types="vite/client" />
import { CALM_SCHEMA_RELEASE } from './calm-schema-release';
import type { LocalSchema } from './local-schema';

/**
 * Every released CALM meta-schema, from the root package.json `calm-schema-<major.minor>` aliases.
 * A new release is bundled when its alias is added, with no change here.
 * Vite inlines the files at build time. The path is relative to this source file, and the packaged
 * extension never reads it.
 */
const files = import.meta.glob<{ $id: string }>('../../../../node_modules/calm-schema-*/schema/*.json', {
    eager: true,
    import: 'default',
});

export const CALM_SCHEMAS = new Map<string, { $id: string }[]>();
for (const [path, schema] of Object.entries(files)) {
    const release = /calm-schema-([^/]+)\/schema\//.exec(path)![1]!;
    CALM_SCHEMAS.set(release, [...(CALM_SCHEMAS.get(release) ?? []), schema]);
}

const META_SCHEMA_URL = /^https:\/\/calm\.finos\.org\/(?:release\/([^/]+)|(draft\/[^/]+))\/meta\/[^/]+\.json#?$/;

/** The `$id` of the root schema of a release, such as `1.4`, or of a draft, such as `draft/2026-03`. */
export function rootSchemaId(release: string): string {
    const folder = release.startsWith('draft/') ? release : `release/${release}`;
    return `https://calm.finos.org/${folder}/meta/calm.json`;
}

/** A `$schema` that is not a CALM meta-schema can name a pattern, which declares the release. */
export function namesPattern(schema: unknown): schema is string {
    return typeof schema === 'string' && !/^https:\/\/calm\.finos\.org\/(release|draft)\/[^/]+\/meta\//.test(schema);
}

/**
 * The release to validate a document against: a bundled one, or one that the local schemas add. A
 * document with no `$schema` gets the latest one. `unknown` is a `$schema` that leads to no known
 * release, which also gets the latest.
 *
 * @param patternSchema the `$schema` of the pattern that `schema` names
 */
export function selectCalmRelease(
    schema: unknown,
    patternSchema?: string,
    localSchemas: LocalSchema[] = [],
): { release: string; unknown?: string } {
    if (schema === undefined) return { release: CALM_SCHEMA_RELEASE };
    const declared = namesPattern(schema) ? patternSchema : schema;
    const match = typeof declared === 'string' ? META_SCHEMA_URL.exec(declared) : null;
    const release = match?.[1] ?? match?.[2];
    return release && (CALM_SCHEMAS.has(release) || localSchemas.some((s) => s.$id === rootSchemaId(release)))
        ? { release }
        : { release: CALM_SCHEMA_RELEASE, unknown: typeof schema === 'string' ? schema : JSON.stringify(schema) };
}

interface CoreSchema {
    defs?: Record<string, { enum?: string[]; properties?: Record<string, { $ref?: string; enum?: string[] }> }>;
}

/**
 * The values that a release allows for `protocol` on a relationship: empty for any value, or
 * undefined when the release has no such property.
 */
export function protocolValues(release: string, localSchemas: LocalSchema[] = []): string[] | undefined {
    const id = rootSchemaId(release).replace(/calm\.json$/, 'core.json');
    const core = (localSchemas.find((s) => s.$id === id) ?? CALM_SCHEMAS.get(release)?.find((s) => s.$id === id)) as
        CoreSchema | undefined;
    const property = core?.defs?.relationship?.properties?.protocol;
    if (!property) return undefined;
    const target = property.$ref ? core?.defs?.[property.$ref.replace('#/defs/', '')] : property;
    return target?.enum ?? [];
}
