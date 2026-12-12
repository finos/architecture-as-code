#!/usr/bin/env node

/**
 * Puts a pointer to llms.txt at the top of each Markdown copy that
 * docusaurus-plugin-llms writes, so an agent that opens one page can find
 * the docs index. It reads the copies from the list entries in llms.txt, so
 * links in descriptions and static .md files in the build are not changed.
 *
 * Usage: node scripts/add-llms-directive.mjs <build dir> [base URL, default /]
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

// "- [Title](https://site/page.md)" at the start of a line. The destination may hold
// parentheses (guide_(intro).md); a description after it may hold other links.
const ENTRY = /^- \[(?:[^\]\\]|\\.)*\]\((\S+?\.md)\)(?::|$)/gm;

export function directive(indexUrl) {
    return `> For the complete documentation index, see [llms.txt](${indexUrl}).\n\n`;
}

export function addLlmsDirective(buildDir, baseUrl = '/') {
    const root = resolve(buildDir);
    const index = readFileSync(resolve(root, 'llms.txt'), 'utf8');
    const changed = [];
    for (const [, destination] of index.matchAll(ENTRY)) {
        const link = new URL(destination);
        const pathname = decodeURIComponent(link.pathname);
        if (!pathname.startsWith(baseUrl)) {
            throw new Error(`${link.href} in llms.txt is not under the base URL ${baseUrl}`);
        }
        const file = resolve(root, pathname.slice(baseUrl.length));
        if (!file.startsWith(root + sep)) {
            throw new Error(`${link.href} in llms.txt points outside ${root}`);
        }
        if (!existsSync(file)) {
            throw new Error(`${link.href} is in llms.txt, but ${file} does not exist`);
        }
        const text = directive(new URL(`${baseUrl}llms.txt`, link).href);
        const content = readFileSync(file, 'utf8');
        if (!content.startsWith(text)) {
            writeFileSync(file, text + content);
            changed.push(file);
        }
    }
    return changed;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    const [buildDir, baseUrl] = process.argv.slice(2);
    if (!buildDir) {
        console.error('Usage: node scripts/add-llms-directive.mjs <build dir> [base URL]');
        process.exit(1);
    }
    const changed = addLlmsDirective(buildDir, baseUrl);
    console.log(`Added the llms.txt directive to ${changed.length} Markdown copies.`);
}
