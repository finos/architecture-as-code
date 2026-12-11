import { describe, expect, it } from 'vitest';
import { isArchivable } from './archive.js';

describe('isArchivable', () => {
    it.each(['architectures', 'patterns', 'flows', 'standards', 'interfaces', 'timelines', 'adrs'])(
        'allows %s, which has metadata routes by namespace',
        (segment) => expect(isArchivable(segment)).toBe(true)
    );

    it.each(['controls', 'documents', 'decorators', ''])('refuses %s', (segment) => {
        expect(isArchivable(segment)).toBe(false);
    });
});
