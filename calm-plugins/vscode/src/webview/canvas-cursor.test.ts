import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Nodes set their own cursor on elements inside them, so a rule for the node alone leaves the cursor
// unchanged where the pointer is. Each rule must reach every element under the canvas.
describe('the drop cursor rules', () => {
    const css = readFileSync(new URL('./canvas.css', import.meta.url), 'utf8');

    it.each(['deployed-in', 'composed-of'])('apply to every element of the canvas for %s, and win over their own cursor', (type) => {
        const rule = css.match(new RegExp(`\\.calm-drop-${type},\\s*\\.calm-drop-${type} \\*\\s*\\{([^}]*)\\}`));

        expect(rule, `a rule for .calm-drop-${type} *`).not.toBeNull();
        expect(rule![1]).toMatch(/cursor:\s*url\("data:image\/svg\+xml,[^"]+"\)\s*3 2,\s*copy\s*!important/);
    });
});
