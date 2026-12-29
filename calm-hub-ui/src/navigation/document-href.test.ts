import { describe, it, expect } from 'vitest';
import { documentHref } from './document-href.js';

describe('documentHref', () => {
    it('resolves a relative URL against the Hub', () => {
        const path = '/api/calm/domains/ai-governance/controls/12/requirement/versions/1.0.0';

        expect(documentHref(path)).toBe(`${window.location.origin}${path}`);
    });

    it('keeps an http or https URL', () => {
        expect(documentHref('https://example.com/a')).toBe('https://example.com/a');
    });

    it.each(['javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,x', 'file:///etc/hosts', 'http://[', '', 42])(
        'gives no link for %j',
        (url) => {
            expect(documentHref(url)).toBeUndefined();
        }
    );
});
