import { metadataValue } from '../webview/transforms/metadata-key';

/** A plain `definition-id` is the name of a workspace file, without its extension. */
export function isLocalDefinition(id: unknown): boolean {
    return typeof id === 'string' && id !== '' && !/[:/]/.test(id);
}

/** A `definition-id` of the form `namespace:standards:name@version`. A pattern can leave out the version. */
export function isHubDefinition(id: unknown): id is string {
    return typeof id === 'string' && /^[^:/?]+:standards:[^/?]+(\?.*)?$/.test(id);
}

/**
 * The node definition that a node links to by name. A `definition-id` wins over the older
 * `source-standard-node`, which can also name a CALM Hub Standard.
 */
export function definitionLink(definitionId: unknown, metadata: unknown): { name: string; localOnly: boolean } | undefined {
    if (isLocalDefinition(definitionId)) return { name: definitionId as string, localOnly: true };
    if (isHubDefinition(definitionId)) return undefined;
    const source = metadataValue(metadata, 'source-standard-node');
    return typeof source === 'string' && source ? { name: source, localOnly: false } : undefined;
}

interface Qualifiers {
    path?: string;
    variant?: string;
}

/** The CALM Reference of a Standard. A query names the folder and variant of a file that has them. */
export function hubReference(namespace: string, name: string, version: string, qualifiers?: Qualifiers): string {
    // A tag comes from CALM Hub. Unlike `encodeURIComponent`, this cannot throw on one.
    const parameters = new URLSearchParams();
    if (qualifiers?.path) parameters.set('path', qualifiers.path);
    if (qualifiers?.variant) parameters.set('variant', qualifiers.variant);
    const query = parameters.toString().replace(/%2F/g, '/');
    return `${namespace}:standards:${name}@${version}${query ? `?${query}` : ''}`;
}

/**
 * Takes the query off a CALM Reference first, because a folder name can contain `@` or `:`. As on CALM
 * Hub, an empty `path` is the root folder and an empty `variant` is no variant. An absent one is any.
 */
export function splitReference(id: string): { reference: string; qualifiers?: Qualifiers } {
    const at = id.indexOf('?');
    if (at === -1) return { reference: id };
    const query = new URLSearchParams(id.slice(at + 1));
    const path = query.get('path') ?? undefined;
    const variant = query.get('variant') ?? undefined;
    const named = path !== undefined || variant !== undefined;
    return { reference: id.slice(0, at), ...(named ? { qualifiers: { path, variant } } : {}) };
}
