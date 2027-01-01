import { describe, expect, it } from 'vitest';
import { definitionLink, isHubDefinition, isLocalDefinition } from './definition-link';

describe('definition-id forms', () => {
    it.each([
        ['my_api', true, false],
        ['data@eu 2.1', true, false],
        ['acme:standards:my_api@abc', false, true],
        ['acme:standards:api@abc?path=a/b&variant=dev', false, true],
        ['acme:standards:api', false, true],
        ['acme:controls:api@1', false, false],
        ['https://hub.example.com/calm/namespaces/acme/standards/api', false, false],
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

    it.each([undefined, '', 'a/b', 5])('reads the older key when the definition-id is %j', (id) => {
        expect(definitionLink(id, [old])).toEqual({ name: 'old', localOnly: false });
    });

    it.each([undefined, {}, { 'source-standard-node': 5 }, { 'source-standard-node': '' }])('gives nothing for the metadata %j', (metadata) => {
        expect(definitionLink(undefined, metadata)).toBeUndefined();
    });
});
