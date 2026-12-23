import { parseTree, type Node } from 'jsonc-parser';

export interface Span {
    offset: number;
    length: number;
}

const decode = (token: string) => token.replace(/~1/g, '/').replace(/~0/g, '~');

/** The value of a property of an object node. */
function member(node: Node, key: string): Node | undefined {
    if (node.type !== 'object') return undefined;
    return node.children?.find((property) => property.children?.[0]?.value === key)?.children?.[1];
}

/**
 * Gives the span to underline for a JSON pointer: a value, or for an object or a list the shortest
 * text that names it, so that one error does not underline a whole block. A pointer to something
 * that is not there gives the span of the nearest value that is.
 */
export function createLocator(text: string): (pointer?: string, property?: string) => Span {
    const root = parseTree(text);

    return (pointer = '', property) => {
        if (!root) return { offset: 0, length: 0 };
        let node = root;
        for (const token of pointer.split('/').slice(1).map(decode)) {
            const child = node.type === 'array' ? node.children?.[Number(token)] : member(node, token);
            if (!child) break;
            node = child;
        }

        const key = property === undefined ? undefined : member(node, property)?.parent?.children?.[0];
        if (key) return key;
        if (node.type !== 'object' && node.type !== 'array') return node;

        const id = member(node, 'unique-id');
        if (id?.type === 'string') return id;
        if (node.parent?.type === 'property') return node.parent.children![0]!;
        return { offset: node.offset, length: 1 };
    };
}
