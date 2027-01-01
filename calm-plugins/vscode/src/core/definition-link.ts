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
