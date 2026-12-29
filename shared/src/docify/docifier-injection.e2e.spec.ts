import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { Docifier } from './docifier.js';

// Closes a ``` fence, so that the tag after it would be raw HTML on the page.
const hostile = (lineBreak: string) => ['x', '```', '', '<iframe></iframe>', '', '```text'].join(lineBreak);

function rawHtmlLines(markdown: string): string[] {
    let fenced = false;
    return markdown.split(/\r\n|\r|\n/).filter((line) => {
        if (/^ {0,3}```/.test(line)) fenced = !fenced;
        return !fenced && line.includes('<iframe');
    });
}

describe('Docifier website with hostile CALM text', () => {
    let dir: string;

    beforeAll(() => {
        dir = mkdtempSync(join(tmpdir(), 'calm-docify-injection-'));
    });

    afterAll(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    it.each([
        ['LF', '\n'],
        ['CRLF', '\r\n'],
        ['CR', '\r'],
    ])('keeps text with %s line breaks out of the page HTML', async (label, lineBreak) => {
        const text = hostile(lineBreak);
        const node = (id: string) => ({ 'unique-id': id, 'node-type': 'service', name: text, description: text });
        const architecture = {
            nodes: [node('a'), node('b')],
            relationships: [{
                'unique-id': 'a-b',
                description: text,
                protocol: 'HTTPS',
                'relationship-type': { connects: { source: { node: 'a' }, destination: { node: 'b' } } },
            }],
            flows: [{
                'unique-id': 'f',
                name: text,
                description: text,
                transitions: [{ 'relationship-unique-id': 'a-b', 'sequence-number': 1, description: text }],
            }],
        };
        const input = join(dir, `${label}.json`);
        const output = join(dir, label);
        writeFileSync(input, JSON.stringify(architecture));

        await new Docifier('WEBSITE', input, output).docify();

        const pages = readdirSync(join(output, 'docs'), { recursive: true, encoding: 'utf-8' })
            .filter((file) => file.endsWith('.md'));
        expect(pages).toHaveLength(5);
        const leaks = pages.flatMap((page) =>
            rawHtmlLines(readFileSync(join(output, 'docs', page), 'utf-8')).map((line) => `${page}: ${line}`));
        expect(leaks).toEqual([]);
    });

    it('links only safe ADR URLs', async () => {
        const input = join(dir, 'adrs.json');
        const output = join(dir, 'adrs');
        writeFileSync(input, JSON.stringify({ nodes: [], relationships: [], adrs: ['https://example.com/adr', 'data:text/html,x'] }));

        await new Docifier('WEBSITE', input, output).docify();

        const index = readFileSync(join(output, 'docs/index.md'), 'utf-8');
        expect(index).toContain('- [https://example.com/adr](https://example.com/adr)');
        expect(index).toContain('- data:text/html,x');
        expect(index).not.toContain('](data:');
    });
});
