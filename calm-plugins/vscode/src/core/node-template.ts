type Item = Record<string, unknown>;

const isItem = (value: unknown): value is Item => !!value && typeof value === 'object' && !Array.isArray(value);

/**
 * The node that a drop copies: the `default` of a node Standard, else the first node of a one-node
 * architecture. A converted file can have both, and then `default` wins.
 */
export function nodeTemplateOf(content: unknown): Item | undefined {
    if (!isItem(content)) return undefined;
    // Other schemas, such as those of decorators, can have a `default` too
    if (isItem(content.default) && typeof content.default['node-type'] === 'string') return content.default;
    const first: unknown = Array.isArray(content.nodes) ? content.nodes[0] : undefined;
    return isItem(first) ? first : undefined;
}
