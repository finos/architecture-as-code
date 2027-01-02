/** The `standard-node-*` keys and the link of a template file are old keys. They are not part of the node. */
export function withoutTemplateKeys(metadata: unknown): unknown {
    const strip = (item: unknown) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
        const { 'standard-node-behaviour': _behaviour, 'standard-node-type': _type, 'source-standard-node': _source, 'hub-identity': _identity, ...rest } = item as Record<string, unknown>;
        return rest;
    };
    if (Array.isArray(metadata)) return metadata.map(strip);
    const result = strip(metadata);
    return result && typeof result === 'object' && Object.keys(result).length === 0 ? undefined : result;
}
