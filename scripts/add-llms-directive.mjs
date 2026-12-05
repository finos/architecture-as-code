#!/usr/bin/env node

/**
 * Puts a pointer to llms.txt at the top of each Markdown copy that
 * docusaurus-plugin-llms writes, so an agent that opens one page can find
 * the docs index. It reads the copies from the links in llms.txt, so static
 * .md files in the build are not changed.
 *
 * Usage: node scripts/add-llms-directive.mjs <build dir>
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export function directive(indexUrl) {
    return `> For the complete documentation index, see [llms.txt](${indexUrl}).\n\n`;
}

export function addLlmsDirective(buildDir) {
    const index = readFileSync(join(buildDir, 'llms.txt'), 'utf8');
    const links = [...index.matchAll(/\]\((https?:\/\/[^)\s]+\.md)\)/g)].map((m) => new URL(m[1]));
    const changed = [];
    for (const link of links) {
        const file = join(buildDir, decodeURIComponent(link.pathname));
        if (!existsSync(file)) {
            throw new Error(`${link.href} is in llms.txt, but ${file} does not exist`);
        }
        const text = directive(new URL('/llms.txt', link).href);
        const content = readFileSync(file, 'utf8');
        if (!content.startsWith(text)) {
            writeFileSync(file, text + content);
            changed.push(file);
        }
    }
    return changed;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    const buildDir = process.argv[2];
    if (!buildDir) {
        console.error('Usage: node scripts/add-llms-directive.mjs <build dir>');
        process.exit(1);
    }
    const changed = addLlmsDirective(buildDir);
    console.log(`Added the llms.txt directive to ${changed.length} Markdown copies.`);
}
