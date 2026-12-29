import { buildThemeClassDefsString, buildThemeFrontMatter } from './widgets/block-architecture/core/themes/theme-builder';
import { ThemeColors } from './widgets/block-architecture/types';

// The templates put these values unescaped inside a ``` fence, which a line break could close.
const oneLine = (text: string): string => text.replace(/[\r\n]+/g, ' ');

/** Markdown that shows a URL as text. */
const markdownText = (text: string): string =>
    text
        .replace(/[\\`*_[\]()!~|]/g, '\\$&')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

/** True for http, https and relative URLs. A scheme is whatever comes before a `:` in the first path segment. */
const isSafeLinkUrl = (url: string): boolean =>
    // eslint-disable-next-line no-control-regex
    !/[\s\x00-\x1f\x7f]/.test(url) && (/^https?:/i.test(url) || !/^[^/?#]*:/.test(url));

/** Characters that would end a Markdown link destination early, or that Markdown would decode. */
const markdownDestination = (url: string): string =>
    url
        .replace(/[()<>\\]/g, ch => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`)
        .replace(/&/g, '&amp;');

// Helper keys must stay in alphabetical order — enforced by widget-helpers.spec.ts.
export function registerGlobalTemplateHelpers(): Record<string, (...args: unknown[]) => unknown> {
    return {
        currentDate: (): string => new Date().toISOString().split('T')[0],
        currentTimestamp: (): string => new Date().toISOString(),
        eachInMap: (map: unknown, options: unknown): string => {
            let result = '';
            if (
                typeof map === 'object' &&
                map !== null &&
                typeof options === 'object' &&
                options !== null &&
                'fn' in options &&
                typeof (options as Record<string, unknown>).fn === 'function'
            ) {
                const fn = (options as { fn: (context: unknown) => string }).fn;
                for (const key in map as Record<string, unknown>) {
                    if (Object.prototype.hasOwnProperty.call(map, key)) {
                        const value = (map as Record<string, unknown>)[key];
                        const context: Record<string, unknown> =
                            typeof value === 'object' && value !== null
                                ? { ...value, key }
                                : { key };
                        result += fn(context);
                    }
                }
            }
            return result;
        },
        eq: (a: unknown, b: unknown): boolean => a === b,
        gt: (a: unknown, b: unknown): boolean => {
            const an = typeof a === 'number' ? a : Number(a);
            const bn = typeof b === 'number' ? b : Number(b);
            return an > bn;
        },
        instanceOf: (value: unknown, className: unknown): boolean =>
            typeof className === 'string' &&
            typeof value === 'object' &&
            value !== null &&
            'constructor' in value &&
            (value as { constructor: { name: string } }).constructor.name === className,
        isArray: (value: unknown): boolean => Array.isArray(value),
        isObject: (value: unknown): boolean =>
            typeof value === 'object' && value !== undefined && value !== null && !Array.isArray(value),
        json: (obj: unknown): string => JSON.stringify(obj, null, 2),
        kebabCase: (str: unknown): string => {
            if (typeof str !== 'string') return '';
            return str
                .trim()
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/^-+|-+$/g, '');
        },
        kebabToTitleCase: (str: unknown): string => {
            if (typeof str !== 'string') return '';
            return str
                .split('-')
                .map(w => w.charAt(0).toUpperCase() + w.slice(1))
                .join(' ');
        },
        length: (value: unknown): number => {
            if (Array.isArray(value) || typeof value === 'string') return value.length;
            if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
                return Object.keys(value).length;
            }
            return 0;
        },
        linkId: (item: unknown): string => {
            if (typeof item !== 'object' || item === null) return '';
            const { id, sourceId } = item as { id?: unknown; sourceId?: unknown };
            const linkTarget = sourceId ?? id;
            return typeof linkTarget === 'string' ? linkTarget : '';
        },
        lookup: (obj: unknown, key: unknown): unknown => {
            if (obj && (typeof key === 'string' || typeof key === 'number')) {
                return (obj as Record<string | number, unknown>)[key];
            }
            return undefined;
        },
        markdownLink: (url: unknown): string => {
            if (typeof url !== 'string') return '';
            const text = markdownText(oneLine(url));
            return isSafeLinkUrl(url) ? `[${text}](${markdownDestination(url)})` : text;
        },
        mermaidId: (id: unknown): string => {
            if (typeof id !== 'string' || !id) return 'node_empty';

            // Sanitize: replace non-word chars (except hyphen, colon, dot) with underscore
            const sanitized = id.replace(/[^\w\-:.]/g, '_');

            // Mermaid reserved words that need prefixing
            const reservedWords = ['graph', 'subgraph', 'end', 'click', 'call', 'class', 'classDef',
                'style', 'linkStyle', 'direction', 'TB', 'BT', 'RL', 'LR', 'TD', 'BR'];

            // Check if any reserved word appears as a complete word in the ID
            // Word boundaries are: start of string, end of string, or delimiters (-, _, ., :)
            for (const reserved of reservedWords) {
                // Create regex to match the reserved word at word boundaries
                // \b doesn't work well with hyphens, so we explicitly check boundaries
                const pattern = new RegExp(
                    `(^|[-_.:])${reserved.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[-_.:])`,
                    'i'
                );

                if (pattern.test(sanitized)) {
                    return `node_${sanitized}`;
                }
            }

            return sanitized;
        },
        mermaidInitConfig: (layoutEngine: unknown): string => {
            const layout = typeof layoutEngine === 'string' && ['dagre', 'elk'].includes(layoutEngine) 
                ? layoutEngine 
                : 'elk';
            return `%%{init: {"layout": "${layout}", "flowchart": {"htmlLabels": false}}}%%`;
        },
        mermaidQuotedText: (text: unknown): string => {
            if (typeof text !== 'string') return '';
            // Mermaid still decodes #\w+; entities inside quotes, opens a markdown string on "` ,
            // and leaves #quot; as &quot; on edges and subgraphs when htmlLabels is false.
            return oneLine(text)
                .replace(/^`/, '\u200B`')
                .replace(/#(?=\w+;)/g, '#\u200B')
                .replace(/"/g, '\'');
        },
        mermaidSequenceText: (text: unknown): string => {
            if (typeof text !== 'string') return '';
            // Sequence diagram participant names break on `#`, `;`, `:`, `,`, `<`, `>` and newlines;
            // brackets, parens, quotes, pipes, `&`, and `'` are valid as-is.
            const escapes: Record<string, string> = {
                '#': '#35;',
                ';': '#59;',
                ':': '#58;',
                ',': '#44;',
                '<': '#60;',
                '>': '#62;',
            };
            return oneLine(text)
                .replace(/[#;:,<>]/g, ch => escapes[ch]);
        },
        mermaidText: (text: unknown): string => {
            if (typeof text !== 'string') return '';
            // Escape characters that have special meaning in unquoted Mermaid text (e.g. sequenceDiagram)
            const escapes: Record<string, string> = {
                '#': '#35;',
                ';': '#59;',
                '(': '#40;',
                ')': '#41;',
                '[': '#91;',
                ']': '#93;',
                '{': '#123;',
                '}': '#125;',
                '|': '#124;',
                '"': '#quot;',
            };
            return oneLine(text).replace(/[#;()[\]{}|"]/g, ch => escapes[ch]);
        },
        ne: (a: unknown, b: unknown): boolean => a !== b,
        nodeLabel: (id: unknown, nodeNames: unknown): string => {
            if (typeof id !== 'string' || !id) return '';
            if (nodeNames && typeof nodeNames === 'object') {
                const name = (nodeNames as Record<string, unknown>)[id];
                if (typeof name === 'string' && name) return name;
            }
            return id;
        },
        notEmpty: (value: unknown): boolean => {
            if (value == null) return false;
            if (Array.isArray(value)) return value.length > 0;
            if (typeof value === 'object') {
                if (value instanceof Map || value instanceof Set) return value.size > 0;
                return Object.keys(value).length > 0;
            }
            if (typeof value === 'string') return value.trim().length > 0;
            return Boolean(value);
        },
        or: (...args: unknown[]): boolean => {
            const maybeOptions = args[args.length - 1];

            const isHandlebarsOptions = (obj: unknown): obj is { fn: (...args: unknown[]) => unknown } =>
                typeof obj === 'object' &&
                obj !== null &&
                'fn' in obj &&
                typeof (obj as { fn: unknown }).fn === 'function';

            const actualArgs = isHandlebarsOptions(maybeOptions) ? args.slice(0, -1) : args;

            return actualArgs.some(Boolean);
        },
        themeClassDefs: (themeColors: unknown, renderNodeTypeShapes: unknown): string => {
            if (
                typeof themeColors === 'object' &&
                themeColors !== null &&
                typeof renderNodeTypeShapes === 'boolean'
            ) {
                return buildThemeClassDefsString(themeColors as ThemeColors, renderNodeTypeShapes);
            }
            return '';
        },
        themeFrontMatter: (themeColors: unknown): string => {
            if (typeof themeColors === 'object' && themeColors !== null) {
                return buildThemeFrontMatter(themeColors as ThemeColors);
            }
            return '';
        },
    };
}
