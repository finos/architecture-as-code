import type { ElementNode, TextNode } from 'svg-parser';

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** The SVG library gives entities as they are written. */
function decodeEntities(text: string): string {
    return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-z]+);/g, (written, name: string) => {
        if (name[0] !== '#') return ENTITIES[name] ?? written;
        const code = name[1] === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

/**
 * The text of a `<text>` or `<foreignObject>`, as plain text: no tag or script is kept. A `<br>` is a new line.
 * In SVG text each `<tspan>` is a word or a line of the same label, and in HTML the spaces are in the text.
 */
export function labelText(element: ElementNode): string {
    const separator = element.tagName === 'foreignObject' ? '' : ' ';
    const collect = (node: ElementNode | TextNode | string): string => {
        if (typeof node === 'string') return '';
        if (node.type === 'text') return decodeEntities(String(node.value ?? '')).replace(/\s+/g, ' ');
        if (node.tagName === 'br') return '\n';
        if (node.tagName === 'script' || node.tagName === 'style') return '';
        return node.children.map(collect).join(separator);
    };
    return collect(element).split('\n').map((line) => line.replace(/ +/g, ' ').trim()).filter(Boolean).join('\n');
}

/** The SVG library reads XML, and HTML in a label can leave these tags open. */
export const closeHtmlTags = (svg: string): string => svg.replace(/<(br|hr|img)\b([^<>]*?)\/?>/gi, '<$1$2/>');
