import { describe, expect, it } from 'vitest';
import { hasArchitectureShape } from './problem.js';

const withRelationship = (extra: object) => ({ relationships: [{ 'unique-id': 'r', 'relationship-type': {}, ...extra }] });

describe('hasArchitectureShape', () => {
    it('accepts a protocol of any type, because schema 1.4 does not check it', () => {
        expect(hasArchitectureShape(withRelationship({ protocol: 'gRPC' }))).toBe(true);
        expect(hasArchitectureShape(withRelationship({ protocol: { name: 'gRPC' } }))).toBe(true);
    });

    it('rejects a description that is not text', () => {
        expect(hasArchitectureShape(withRelationship({ description: 1 }))).toBe(false);
    });
});
