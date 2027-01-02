import { describe, expect, it } from 'vitest';
import { definitionLink, hubReference, isHubDefinition, isLocalDefinition, referenceOfHubUrl, splitReference } from './definition-link';

describe('definition-id forms', () => {
    it.each([
        ['my_api', true, false],
        ['data@eu 2.1', true, false],
        ['acme:standards:my_api@abc', false, true],
        ['acme:standards:api@abc?path=a/b&variant=dev', false, true],
        ['acme:standards:api', false, true],
        ['acme:controls:api@1', false, false],
        ['https://hub.example.com/calm/namespaces/acme/standards/api', false, true],
        ['ftp://hub.example.com/x', false, false],
        ['a/b', false, false],
        ['', false, false],
        [5, false, false],
    ])('%j', (id, local, hub) => {
        expect([isLocalDefinition(id), isHubDefinition(id)]).toEqual([local, hub]);
    });
});

describe('definitionLink', () => {
    const old = { 'source-standard-node': 'old' };

    it('lets a local definition-id win, and only a local file can match it', () => {
        expect(definitionLink('new', old)).toEqual({ name: 'new', localOnly: true });
    });

    it('gives no name for a Hub definition-id, whatever the older key says', () => {
        expect(definitionLink('acme:standards:api@1', old)).toBeUndefined();
    });

    it('gives no name for a URL, whatever the older key says', () => {
        expect(definitionLink('https://hub.example.com/x', old)).toBeUndefined();
    });

    it.each([undefined, '', 'a/b', 5])('reads the older key when the definition-id is %j', (id) => {
        expect(definitionLink(id, [old])).toEqual({ name: 'old', localOnly: false });
    });

    it.each([undefined, {}, { 'source-standard-node': 5 }, { 'source-standard-node': '' }])('gives nothing for the metadata %j', (metadata) => {
        expect(definitionLink(undefined, metadata)).toBeUndefined();
    });
});

describe('the query of a CALM Reference', () => {
    it('is absent for a file with no folder or variant', () => {
        expect(hubReference('acme', 'api', 'abc', {})).toBe('acme:standards:api@abc');
        expect(splitReference('acme:standards:api@abc')).toEqual({ reference: 'acme:standards:api@abc' });
    });

    it.each([
        ['?path=&variant=', { path: '', variant: '' }],
        ['?path=', { path: '', variant: undefined }],
        ['?variant=', { path: undefined, variant: '' }],
    ])('keeps an empty selector apart from an absent one: %s', (query, qualifiers) => {
        expect(splitReference(`acme:standards:api@abc${query}`).qualifiers).toEqual(qualifiers);
    });

    it('names the folder and variant, and keeps a folder path readable', () => {
        expect(hubReference('acme', 'api', 'abc', { path: 'team/a', variant: 'dev' }))
            .toBe('acme:standards:api@abc?path=team/a&variant=dev');
    });

    it.each([
        { path: 'team' },
        { variant: 'calm' },
        { path: 'a b/x@y:z', variant: 'p+q&r=s?t%u#v' },
    ])('reads back %j, and stays a Hub definition-id', (qualifiers) => {
        const id = hubReference('acme', 'api', 'abc', qualifiers);

        expect(isHubDefinition(id)).toBe(true);
        expect(splitReference(id)).toEqual({ reference: 'acme:standards:api@abc', qualifiers });
    });

    it('does not fail on a folder name that is not valid text', () => {
        expect(() => hubReference('acme', 'api', 'abc', { path: '\ud800' })).not.toThrow();
    });

    it.each(['a:standards:b@1?', 'a:standards:b@1?other=x'])('ignores the query of %s', (id) => {
        expect(splitReference(id)).toEqual({ reference: 'a:standards:b@1' });
    });
});

describe('referenceOfHubUrl', () => {
    const hub = 'https://hub.example.com/calm-hub';

    it.each([
        ['calm/namespaces/acme/standards/api/versions/1.0.0', 'acme:standards:api@1.0.0', false],
        ['api/calm/namespaces/acme/standards/my_api/versions/abc?path=team&variant=dev', 'acme:standards:my_api@abc?path=team&variant=dev', true],
        ['calm/namespaces/acme/standards/api/versions/1/', 'acme:standards:api@1', false],
        ['calm/namespaces/acme/standards/data%40eu/versions/1', 'acme:standards:data@eu@1', false],
    ])('reads %s', (route, reference, byStorageId) => {
        expect(referenceOfHubUrl(`${hub}/${route}`, hub)).toEqual({ reference, byStorageId });
    });

    it.each([
        'https://other.example.com/calm-hub/calm/namespaces/acme/standards/api/versions/1',
        'https://hub.example.com.evil.test/calm-hub/calm/namespaces/acme/standards/api/versions/1',
        'https://hub.example.com@evil.test/calm-hub/calm/namespaces/acme/standards/api/versions/1',
        'http://hub.example.com/calm-hub/calm/namespaces/acme/standards/api/versions/1',
        'https://hub.example.com/calm/namespaces/acme/standards/api/versions/1',
        `${hub}/../calm/namespaces/acme/standards/api/versions/1`,
        `${hub}/calm/namespaces/acme/patterns/api/versions/1`,
        `${hub}/calm/namespaces/acme/standards/api/versions/1/metadata`,
        `${hub}/calm/namespaces/acme/standards/a%2Fb/versions/1`,
        `${hub}/calm/namespaces/acme/standards/a%3Ab/versions/1`,
        `${hub}/calm/namespaces/acme/standards/%zz/versions/1`,
        `${hub}/#/acme/standards/api/1`,
        `${hub}/calm/namespaces/acme/standards/api`,
        `${hub}/proxy/calm/namespaces/acme/standards/api/versions/1`,
        'https://hub.example.com/calm-xyz/calm/namespaces/acme/standards/api/versions/1',
        `${hub}/../calm-xyz/calm/namespaces/acme/standards/api/versions/1`,
        `${hub}/calm/namespaces/a%3Ab/standards/api/versions/1`,
        `${hub}/calm/namespaces/acme/standards/a%3Fpath%3Dx/versions/1`,
        `${hub}/calm/namespaces/acme/standards/api/versions/1%40x`,
        `${hub}/calm/namespaces/acme/standards/api/versions/1%3Fpath%3Dx`,
        'https://[',
    ])('refuses %s', (url) => {
        expect(referenceOfHubUrl(url, hub)).toBeUndefined();
    });
});
