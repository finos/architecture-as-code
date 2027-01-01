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

/**
 * The template of a palette entry: that of a node Standard, or of a one-node architecture. Other
 * files and Hub Standards are not node definitions.
 */
export function paletteTemplateOf(content: unknown): Item | undefined {
    const template = nodeTemplateOf(content);
    if (!template) return undefined;
    const { default: standard, nodes } = content as Item;
    if (template === standard) return template;
    return (nodes as unknown[]).length === 1 && typeof template['node-type'] === 'string' ? template : undefined;
}
