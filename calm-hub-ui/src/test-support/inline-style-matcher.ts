import { expect } from 'vitest';

// toHaveStyle reads the computed style, and jsdom resolves var() there. The tests do not load the
// theme variables, so a token such as var(--calm-redesign-tint-bg) never matches. This matcher reads
// the inline style that the component set, and normalizes the expected values the same way.
function toHaveInlineStyle(this: { isNot: boolean }, element: HTMLElement, expected: Record<string, string>) {
    const probe = document.createElement('div');
    const mismatches: string[] = [];
    for (const [property, value] of Object.entries(expected)) {
        const name = property.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
        probe.style.setProperty(name, value);
        const want = probe.style.getPropertyValue(name);
        // jsdom drops a value it cannot parse. Throw, so that "" never equals an unset property, also with .not.
        if (want === '') throw new Error(`toHaveInlineStyle: jsdom cannot parse ${name}: "${value}"`);
        const got = element.style.getPropertyValue(name);
        if (want !== got) mismatches.push(`${name}: expected "${want}", got "${got}"`);
    }
    return {
        pass: mismatches.length === 0,
        message: () =>
            this.isNot
                ? `expected element not to have inline style ${JSON.stringify(expected)}`
                : `expected element to have inline style:\n${mismatches.join('\n')}`,
    };
}

expect.extend({ toHaveInlineStyle });

declare module 'vitest' {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- must match vitest's declaration
    interface Matchers<R extends void | Promise<void> = void | Promise<void>, T = unknown> {
        toHaveInlineStyle(expected: Record<string, string>): R;
    }
}
