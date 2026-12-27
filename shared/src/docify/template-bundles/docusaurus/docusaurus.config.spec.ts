import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

// The config resolves the generated site's sidebars.js, so it is loaded with a stub require.
function loadConfig() {
    const module = { exports: {} as { markdown?: { format?: string } } };
    const stubRequire = Object.assign(() => ({}), { resolve: (path: string) => path });
    new Function('module', 'require', readFileSync(join(__dirname, 'docusaurus.config.js'), 'utf-8'))(module, stubRequire);
    return module.exports;
}

type MarkdownNode = { type: string; url?: string; alt?: string; value?: string; children?: MarkdownNode[] };

// Runs the configured remark plugin on a link, image or definition.
function rewrite(type: string, url: string): MarkdownNode {
    const config = loadConfig() as unknown as {
        presets: [string, { docs: { beforeDefaultRemarkPlugins: (() => (tree: MarkdownNode) => void)[] } }][];
    };
    const target: MarkdownNode = { type, url, alt: 'alt' };
    config.presets[0][1].docs.beforeDefaultRemarkPlugins[0]()({ type: 'root', children: [{ type: 'paragraph', children: [target] }] });
    return target;
}

describe('docusaurus template bundle config', () => {
    it('renders the generated .md pages as plain Markdown, not MDX', () => {
        expect(loadConfig().markdown?.format).toBe('detect');
    });

    it.each(['../../secret', '%2e%2e/secret', '.%2E/secret', '..%2fsecret', '@site/../secret', '.\t./secret', 'a/..\\secret',
        '@site/package.json', '%40site/package.json', '@si\tte/package.json', ' @site/package.json',
        'nodes/a.js?!/etc/hosts', 'nodes/a.md%3F!/etc/hosts', 'nodes/a.md?x', 'nodes/a.md!/etc/hosts', '%',
        'nodes/x%252F%252e%252e%252Fsecret.txt.md', 'unspecified:../../secret', 'unspe\tcified:../../secret'])(
        'removes the target %j from links, definitions and images',
        (url) => {
            expect(rewrite('link', url).url).toBe('#');
            expect(rewrite('definition', url).url).toBe('#');
            expect(rewrite('image', url)).toMatchObject({ type: 'text', value: 'alt' });
        }
    );

    it.each(['nodes/a.md', './a.md', '#controls', '#a?', 'nodes/urn:a@b.md', 'a%20b.md', 'mailto:a@example.com?subject=x',
        'https://example.com/a?b=../c', 'https://github.com/o/r/compare/a...b', '//example.com/adr?id=1', '//example.com/100%',
        'slack://channel?id=1', 'data:image/svg+xml,%3C%3Fxml'])('keeps the target %j', (url) => {
        expect(rewrite('link', url).url).toBe(url);
        expect(rewrite('image', url).type).toBe('image');
    });

    // With 'detect', an .mdx page would still be compiled as MDX.
    it('writes no .mdx page', () => {
        const bundle = JSON.parse(readFileSync(join(__dirname, 'index.json'), 'utf-8')) as { templates: { output: string }[] };
        expect(bundle.templates.map((t) => t.output).filter((output) => output.endsWith('.mdx'))).toEqual([]);
    });
});
