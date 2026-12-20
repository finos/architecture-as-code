/// <reference types="vite/client" />
import { CALM_SCHEMA_RELEASE } from './calm-schema-release';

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

const META_SCHEMA_URL = /^https:\/\/calm\.finos\.org\/release\/([^/]+)\/meta\/[^/]+\.json#?$/;

/** A `$schema` that is not a CALM meta-schema can name a pattern, which declares the release. */
export function namesPattern(schema: unknown): schema is string {
    return typeof schema === 'string' && !/^https:\/\/calm\.finos\.org\/(release|draft)\/[^/]+\/meta\//.test(schema);
}

/**
 * The bundled release to validate a document against. A document with no `$schema` gets the latest
 * one. `unknown` is a `$schema` that leads to no bundled release, which also gets the latest.
 *
 * @param patternSchema the `$schema` of the pattern that `schema` names
 */
export function selectCalmRelease(schema: unknown, patternSchema?: string): { release: string; unknown?: string } {
    if (schema === undefined) return { release: CALM_SCHEMA_RELEASE };
    const declared = namesPattern(schema) ? patternSchema : schema;
    const release = typeof declared === 'string' ? META_SCHEMA_URL.exec(declared)?.[1] : undefined;
    return release && CALM_SCHEMAS.has(release)
        ? { release }
        : { release: CALM_SCHEMA_RELEASE, unknown: typeof schema === 'string' ? schema : JSON.stringify(schema) };
}
