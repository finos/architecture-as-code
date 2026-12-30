import { describe, expect, it } from 'vitest';
import {
    findStandardNode,
    persistedStandardIdentity,
    STANDARD_IDENTITY_METADATA_KEY,
    standardIdentity,
    standardKey,
} from './standard-identity';
import type { StandardNodeDef } from './workspace-asset-service';

const tagged = (overrides: Partial<StandardNodeDef> = {}): StandardNodeDef => ({
    id: 'api',
    name: 'Api',
    behaviour: 'create-node',
    controls: {},
    nodeType: 'service',
    namespace: 'finos',
    hubId: 'standards/api',
    tags: { path: 'standards' },
    sha: 'sha1',
    ...overrides,
});

describe('standardIdentity', () => {
    it('carries hubId and tags only for tagged Hub standards', () => {
        expect(standardIdentity(tagged({ tags: { path: 'standards/team', variant: 'dev' } })))
            .toEqual({ hubId: 'standards/api', path: 'standards/team', variant: 'dev' });
    });

    it('returns undefined for local and untagged Hub standards', () => {
        expect(standardIdentity(tagged({ namespace: undefined, hubId: undefined, tags: undefined }))).toBeUndefined();
        expect(standardIdentity(tagged({ tags: undefined }))).toBeUndefined();
    });
});

describe('persistedStandardIdentity', () => {
    const dataWith = (identity: unknown) => ({ metadata: { [STANDARD_IDENTITY_METADATA_KEY]: identity } });

    it('reads the identity saved with a node', () => {
        expect(persistedStandardIdentity(dataWith({ hubId: 'api', path: 'standards/team', variant: 'dev' })))
            .toEqual({ hubId: 'api', path: 'standards/team', variant: 'dev' });
    });

    it('reads the identity from a list of metadata', () => {
        expect(persistedStandardIdentity({ metadata: [{ cost: 'x' }, { [STANDARD_IDENTITY_METADATA_KEY]: { hubId: 'api' } }] }))
            .toEqual({ hubId: 'api' });
    });

    it('ignores missing and malformed identities', () => {
        expect(persistedStandardIdentity({})).toBeUndefined();
        expect(persistedStandardIdentity(dataWith({ path: 'standards' }))).toBeUndefined();
        expect(persistedStandardIdentity(dataWith('api'))).toBeUndefined();
    });
});

describe('standardKey', () => {
    it('keeps same-stem standards apart by path and variant', () => {
        const first = tagged();
        const otherPath = tagged({ hubId: 'standards/team/api', tags: { path: 'standards/team' } });
        const otherVariant = tagged({ hubId: 'standards/api.dev', tags: { path: 'standards', variant: 'dev' } });

        expect(new Set([standardKey(first), standardKey(otherPath), standardKey(otherVariant)]).size).toBe(3);
    });
});

describe('findStandardNode', () => {
    it('uses the carried identity when stems collide', () => {
        const candidates = [tagged(), tagged({ hubId: 'standards/team/api', tags: { path: 'standards/team' }, sha: 'sha2' })];
        const match = findStandardNode(candidates, 'api', { hubId: 'standards/team/api', path: 'standards/team' });
        expect(match?.sha).toBe('sha2');
    });

    it('uses the CURIE version when a reopened document carries no identity', () => {
        const candidates = [tagged(), tagged({ hubId: 'standards/team/api', tags: { path: 'standards/team' }, sha: 'sha2' })];
        expect(findStandardNode(candidates, 'api', undefined, 'sha2')?.hubId).toBe('standards/team/api');
    });

    it('matches a pinned version that is no longer the latest', () => {
        const candidates = [
            tagged({ sha: 'sha3', versions: ['sha1', 'sha2', 'sha3'] }),
            tagged({ hubId: 'standards/team/api', tags: { path: 'standards/team' }, sha: 'sha3', versions: ['sha3'] }),
        ];
        expect(findStandardNode(candidates, 'api', undefined, 'sha2')?.hubId).toBe('standards/api');
    });

    it('keeps the first match when neither identity nor version is available', () => {
        const candidates = [tagged(), tagged({ hubId: 'standards/team/api', tags: { path: 'standards/team' }, sha: 'sha2' })];
        expect(findStandardNode(candidates, 'api')?.hubId).toBe('standards/api');
    });

    it('prefers the untagged standard when no identity is available', () => {
        const dev = tagged({ tags: { variant: 'dev' } });
        const plain = tagged({ hubId: 'standards/api-plain', tags: undefined });
        expect(findStandardNode([dev, plain], 'api')).toBe(plain);
    });

    it('prefers the untagged standard among version matches', () => {
        const dev = tagged({ tags: { variant: 'dev' }, versions: ['shared'] });
        const plain = tagged({ hubId: 'standards/api-plain', tags: undefined, versions: ['shared'] });
        expect(findStandardNode([dev, plain], 'api', undefined, 'shared')).toBe(plain);
    });

    it('keeps an exact identity match over the untagged default', () => {
        const dev = tagged({ tags: { variant: 'dev' } });
        const plain = tagged({ hubId: 'standards/api-plain', tags: undefined });
        expect(findStandardNode([dev, plain], 'api', { hubId: dev.hubId, variant: 'dev' })).toBe(dev);
    });

    it('finds a local standard by id', () => {
        const local = tagged({ namespace: undefined, hubId: undefined, tags: undefined, sha: undefined });
        expect(findStandardNode([local], 'api')).toBe(local);
    });
});
