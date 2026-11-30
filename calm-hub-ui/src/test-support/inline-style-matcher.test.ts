import { describe, expect, it } from 'vitest';

function styled(style: Record<string, string>): HTMLElement {
    const element = document.createElement('div');
    Object.assign(element.style, style);
    return element;
}

describe('toHaveInlineStyle', () => {
    it('passes when each inline value matches, including var() tokens', () => {
        const element = styled({ color: 'var(--calm-redesign-body-alt)', backgroundColor: 'var(--color-interaction)' });
        expect(element).toHaveInlineStyle({ color: 'var(--calm-redesign-body-alt)', backgroundColor: 'var(--color-interaction)' });
    });

    it('fails and names the property when a value differs', () => {
        const element = styled({ color: 'var(--calm-redesign-body-alt)' });
        expect(() => expect(element).toHaveInlineStyle({ color: 'var(--calm-redesign-muted)' })).toThrow(
            'color: expected "var(--calm-redesign-muted)", got "var(--calm-redesign-body-alt)"'
        );
    });

    it('fails when the property is not set inline', () => {
        expect(() => expect(styled({})).toHaveInlineStyle({ color: 'var(--calm-redesign-muted)' })).toThrow();
    });

    it('supports .not', () => {
        const element = styled({ backgroundColor: 'var(--calm-redesign-tint-bg)' });
        expect(element).not.toHaveInlineStyle({ backgroundColor: 'var(--calm-redesign-badge-bg)' });
        expect(() => expect(element).not.toHaveInlineStyle({ backgroundColor: 'var(--calm-redesign-tint-bg)' })).toThrow();
    });

    it('throws when jsdom cannot parse the expected value, also with .not', () => {
        const message = 'toHaveInlineStyle: jsdom cannot parse color: "not-a-colour"';
        expect(() => expect(styled({})).toHaveInlineStyle({ color: 'not-a-colour' })).toThrow(message);
        expect(() => expect(styled({})).not.toHaveInlineStyle({ color: 'not-a-colour' })).toThrow(message);
    });

    it('normalizes the expected value as the browser does', () => {
        expect(styled({ color: '#ffffff' })).toHaveInlineStyle({ color: '#ffffff' });
    });
});
