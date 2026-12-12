import { describe, it, expect } from 'vitest';
import {
    constructDocumentId,
    DocumentMetadata,
    extractDocumentMetadata,
    updateDocumentMetadata,
    documentNameField,
    documentName,
    resourceTypeFromDocumentId,
    validateDocumentId,
    DocumentMetadataValidationError,
    ControlDocumentMetadata,
    constructControlDocumentId,
    extractControlMetadata,
    updateControlDocumentMetadata,
    isConformantDocumentId,
    namespaceFromDocumentId,
    isControlDocumentId,
    normalizeBaseUrl,
    hasExpectedBaseUrl
} from './document-id-utils';
import { ResourceType } from './resource-types';

const DOCUMENT_ID = 'https://example.com/calm/namespaces/finos/architectures/my-arch/versions/1.0.0';
const FLOW_ID = 'https://example.com/calm/namespaces/finos/flows/my-flow/versions/1.0.0';

function fullMetadata(overrides: Partial<DocumentMetadata> = {}): DocumentMetadata {
    return {
        rawDocumentId: DOCUMENT_ID,
        baseUrl: 'https://example.com',
        namespace: 'finos',
        mapping: 'my-arch',
        type: 'architectures',
        version: '1.0.0',
        name: 'My Arch',
        description: 'A test architecture',
        ...overrides
    };
}

describe('Document ID Utils', () => {
    describe('constructDocumentId', () => {
        it('builds a versioned, type-scoped document ID from metadata', () => {
            expect(constructDocumentId(fullMetadata())).toBe(DOCUMENT_ID);
        });

        it('uses the type and version from the metadata', () => {
            const id = constructDocumentId(fullMetadata({ type: 'patterns', mapping: 'my-pattern', version: '2.3.4' }));
            expect(id).toBe('https://example.com/calm/namespaces/finos/patterns/my-pattern/versions/2.3.4');
        });

        it('throws when the namespace is missing', () => {
            const metadata = fullMetadata();
            delete (metadata as Partial<DocumentMetadata>).namespace;
            expect(() => constructDocumentId(metadata)).toThrow(/Invalid document \$id format/);
        });

        it('throws when the mapping is missing', () => {
            const metadata = fullMetadata();
            delete (metadata as Partial<DocumentMetadata>).mapping;
            expect(() => constructDocumentId(metadata)).toThrow(/Invalid document \$id format/);
        });
    });

    describe('extractDocumentMetadata', () => {
        it('extracts metadata from a valid document including the title and description', () => {
            const document = JSON.stringify({
                $id: DOCUMENT_ID,
                title: 'My Arch',
                description: 'A test architecture'
            });
            expect(extractDocumentMetadata(document)).toEqual({
                rawDocumentId: DOCUMENT_ID,
                baseUrl: 'https://example.com',
                namespace: 'finos',
                type: 'architectures',
                mapping: 'my-arch',
                version: '1.0.0',
                name: 'My Arch',
                description: 'A test architecture'
            });
        });

        it('leaves the description undefined when the document has none', () => {
            const document = JSON.stringify({ $id: DOCUMENT_ID, title: 'My Arch' });
            const metadata = extractDocumentMetadata(document);
            expect(metadata.description).toBeUndefined();
            expect(metadata.name).toBe('My Arch');
        });

        it('throws when the document is not valid JSON', () => {
            expect(() => extractDocumentMetadata('not json')).toThrow(/Failed to parse document metadata/);
        });

        it('throws when the document has no $id field', () => {
            const document = JSON.stringify({ title: 'My Arch' });
            expect(() => extractDocumentMetadata(document)).toThrow(/Document does not contain a valid '\$id' field/);
        });

        it('throws when the $id does not match the expected format', () => {
            const document = JSON.stringify({ $id: 'https://example.com/not-a-calm-id', title: 'My Arch' });
            expect(() => extractDocumentMetadata(document)).toThrow(/Invalid document ID format/);
        });

        it.each(['patterns', 'architectures', 'flows', 'standards', 'interfaces', 'timelines'])(
            'accepts the CALM Hub resource type %s',
            (type) => {
                const document = JSON.stringify({
                    $id: `https://example.com/calm/namespaces/finos/${type}/my-doc/versions/1.0.0`,
                    title: 'My Doc'
                });
                expect(extractDocumentMetadata(document)).toMatchObject({ namespace: 'finos', type, mapping: 'my-doc' });
            }
        );

        it('throws when the $id contains an unknown resource type', () => {
            const document = JSON.stringify({
                $id: 'https://example.com/calm/namespaces/finos/widgets/my-arch/versions/1.0.0',
                title: 'My Arch'
            });
            expect(() => extractDocumentMetadata(document)).toThrow(/Invalid resource type: widgets/);
        });

        it('throws when the title is missing', () => {
            const document = JSON.stringify({ $id: DOCUMENT_ID });
            expect(() => extractDocumentMetadata(document)).toThrow(/Missing 'title' field/);
        });

        it.each([
            ['blank', '   '],
            ['not a string', 123]
        ])('throws when the title is %s', (_, title) => {
            const document = JSON.stringify({ $id: DOCUMENT_ID, title });
            expect(() => extractDocumentMetadata(document)).toThrow(/Missing 'title' field/);
        });

        it('does not take the name of an architecture that has no title', () => {
            const document = JSON.stringify({ $id: DOCUMENT_ID, name: 'My Name' });
            expect(() => extractDocumentMetadata(document)).toThrow(/Missing 'title' field/);
        });

        it('does not take the name of a timeline that has no title', () => {
            const document = JSON.stringify({
                $id: 'https://example.com/calm/namespaces/finos/timelines/my-timeline/versions/1.0.0',
                name: 'My Timeline'
            });
            expect(() => extractDocumentMetadata(document)).toThrow(/Missing 'title' field/);
        });

        it('takes the name of a flow, which has no title', () => {
            const document = JSON.stringify({
                $id: FLOW_ID,
                'unique-id': 'my-flow',
                name: 'My Flow',
                description: 'A flow',
                transitions: []
            });
            expect(extractDocumentMetadata(document)).toMatchObject({ type: 'flows', mapping: 'my-flow', name: 'My Flow', description: 'A flow' });
        });

        it('takes the name of a flow whose title is blank, as CALM Hub does', () => {
            const document = JSON.stringify({ $id: FLOW_ID, title: '  ', name: 'My Flow' });
            expect(extractDocumentMetadata(document).name).toBe('My Flow');
        });

        it('keeps the surrounding whitespace of a name', () => {
            const document = JSON.stringify({ $id: FLOW_ID, name: ' My Flow ' });
            expect(extractDocumentMetadata(document).name).toBe(' My Flow ');
        });

        it.each([
            ['missing', {}],
            ['blank', { name: '' }],
            ['not a string', { name: 42 }]
        ])('throws when a flow has no title and its name is %s', (_, fields) => {
            const document = JSON.stringify({ $id: FLOW_ID, ...fields });
            expect(() => extractDocumentMetadata(document)).toThrow(/Missing 'name' field/);
        });

        it('prefers the title when a document has both a title and a name', () => {
            expect(extractDocumentMetadata(JSON.stringify({ $id: DOCUMENT_ID, title: 'My Title', name: 'My Name' })).name).toBe('My Title');
            expect(extractDocumentMetadata(JSON.stringify({ $id: FLOW_ID, title: 'My Title', name: 'My Name' })).name).toBe('My Title');
        });
    });

    describe('documentNameField', () => {
        it.each([
            [{ title: 'T' }, 'architectures', 'title'],
            [{ name: 'N' }, 'architectures', 'title'],
            [{ title: 'T' }, 'timelines', 'title'],
            [{ name: 'N' }, 'timelines', 'title'],
            [{ title: 'T', name: 'N' }, 'flows', 'title'],
            [{ name: 'N' }, 'flows', 'name'],
            [{ title: '', name: 'N' }, 'flows', 'name'],
            [{ title: '  ', name: 'N' }, 'flows', 'name'],
            [{ title: 7, name: 'N' }, 'flows', 'name'],
            [{}, 'flows', 'name'],
            [{ name: 'N' }, undefined, 'title']
        ])('returns the name field of %j for type %s', (json, type, field) => {
            expect(documentNameField(json, type as ResourceType | undefined)).toBe(field);
        });
    });

    describe('documentName', () => {
        it('reads the field documentNameField selects', () => {
            expect(documentName({ title: 'T', name: 'N' }, 'flows')).toBe('T');
            expect(documentName({ title: '', name: 'N' }, 'flows')).toBe('N');
            expect(documentName({ name: 'N' }, 'patterns')).toBeUndefined();
            expect(documentName({ name: 'N' })).toBeUndefined();
        });

        it('returns undefined for a blank or non-string value', () => {
            expect(documentName({ title: ' ' }, 'patterns')).toBeUndefined();
            expect(documentName({ title: ['T'] }, 'patterns')).toBeUndefined();
        });
    });

    describe('updateDocumentMetadata', () => {
        it('rewrites $id, title and description while preserving other fields', () => {
            const original = JSON.stringify({
                $id: DOCUMENT_ID,
                title: 'Old Title',
                description: 'Old description',
                nodes: [{ 'unique-id': 'node-a' }]
            });
            const updated = updateDocumentMetadata(original, fullMetadata({ version: '2.0.0', name: 'New Title', description: 'New description' }));
            expect(JSON.parse(updated)).toEqual({
                $id: 'https://example.com/calm/namespaces/finos/architectures/my-arch/versions/2.0.0',
                title: 'New Title',
                description: 'New description',
                nodes: [{ 'unique-id': 'node-a' }]
            });
        });

        it('writes the name of a flow to its name field and does not add a title', () => {
            const flowId = (version: string) => `https://example.com/calm/namespaces/finos/flows/my-flow/versions/${version}`;
            const original = JSON.stringify({ $id: flowId('1.0.0'), 'unique-id': 'my-flow', name: 'My Flow', description: 'A flow', transitions: [] });
            const updated = JSON.parse(updateDocumentMetadata(original, { ...extractDocumentMetadata(original), version: '1.1.0' }));
            expect(updated).toEqual({ $id: flowId('1.1.0'), 'unique-id': 'my-flow', name: 'My Flow', description: 'A flow', transitions: [] });
        });

        it('writes to the name field of a flow whose title is blank, as the read does', () => {
            const original = JSON.stringify({ $id: FLOW_ID, title: '', name: 'Flow A' });
            const metadata = extractDocumentMetadata(original);
            expect(metadata.name).toBe('Flow A');
            const updated = JSON.parse(updateDocumentMetadata(original, { ...metadata, name: 'Flow B' }));
            expect(updated).toMatchObject({ title: '', name: 'Flow B' });
        });

        it('writes the title of an architecture and leaves its name field alone', () => {
            const original = JSON.stringify({ $id: DOCUMENT_ID, title: 'Old', name: 'Not a flow' });
            const updated = JSON.parse(updateDocumentMetadata(original, fullMetadata({ name: 'New' })));
            expect(updated).toMatchObject({ title: 'New', name: 'Not a flow' });
        });

        it('defaults the description to an empty string when the metadata has none', () => {
            const original = JSON.stringify({ $id: DOCUMENT_ID, title: 'My Arch' });
            const updated = updateDocumentMetadata(original, fullMetadata({ description: undefined }));
            expect(JSON.parse(updated).description).toBe('');
        });

        it('pretty-prints the updated document with two-space indentation', () => {
            const original = JSON.stringify({ $id: DOCUMENT_ID, title: 'My Arch' });
            const updated = updateDocumentMetadata(original, fullMetadata());
            expect(updated).toContain('\n  "$id"');
        });

        it('throws when the metadata cannot produce a valid document ID', () => {
            const metadata = fullMetadata();
            delete (metadata as Partial<DocumentMetadata>).namespace;
            const original = JSON.stringify({ $id: DOCUMENT_ID, title: 'My Arch' });
            expect(() => updateDocumentMetadata(original, metadata)).toThrow(/Failed to parse document metadata/);
        });

        it('throws when the document is not valid JSON', () => {
            expect(() => updateDocumentMetadata('not json', fullMetadata())).toThrow(/Failed to parse document metadata/);
        });
    });

    describe('validateDocumentId', () => {
        const expected = fullMetadata();

        it('does not throw when actual matches expected on every key', () => {
            expect(() => validateDocumentId(expected, { ...expected })).not.toThrow();
        });

        it('does not throw when expected has no keys', () => {
            expect(() => validateDocumentId({} as DocumentMetadata, { ...expected })).not.toThrow();
        });

        it('ignores keys present only on the actual metadata', () => {
            const actual = { ...expected, somethingExtra: 'ignored' } as DocumentMetadata;
            expect(() => validateDocumentId(expected, actual)).not.toThrow();
        });

        it('throws a DocumentMetadataValidationError when a field differs', () => {
            const actual = { ...expected, version: '2.0.0' };
            expect(() => validateDocumentId(expected, actual)).toThrow(DocumentMetadataValidationError);
        });

        it('reports the mismatching component with its expected and actual values', () => {
            const actual = { ...expected, namespace: 'workshop' };
            try {
                validateDocumentId(expected, actual);
                throw new Error('expected validateDocumentId to throw');
            } catch (err) {
                expect(err).toBeInstanceOf(DocumentMetadataValidationError);
                const validationError = err as DocumentMetadataValidationError;
                expect(validationError.component).toBe('namespace');
                expect(validationError.expected).toBe('finos');
                expect(validationError.actual).toBe('workshop');
                expect(validationError.name).toBe('DocumentMetadataError');
                expect(validationError.message).toBe(
                    'Document metadata does not match the specified namespace. Expected finos, got workshop'
                );
            }
        });

        it('throws when the actual metadata is missing a key present on expected', () => {
            const actual = { ...expected };
            delete (actual as Partial<DocumentMetadata>).description;
            expect(() => validateDocumentId(expected, actual)).toThrow(
                'Document metadata does not match the specified description. Expected A test architecture, got undefined'
            );
        });

        it('reports the first mismatching component when several differ', () => {
            const actual = { ...expected, namespace: 'workshop', version: '2.0.0' };
            try {
                validateDocumentId(expected, actual);
                throw new Error('expected validateDocumentId to throw');
            } catch (err) {
                // namespace precedes version in the metadata key order, so it is reported first
                expect((err as DocumentMetadataValidationError).component).toBe('namespace');
            }
        });
    });

    describe('control documents', () => {
        const REQUIREMENT_ID = 'https://example.com/calm/domains/security/controls/access-control/requirement/versions/1.0.0';
        const CONFIGURATION_ID = 'https://example.com/calm/domains/security/controls/access-control/configurations/prod/versions/1.0.0';

        describe('extractControlMetadata', () => {
            it('parses a requirement document $id', () => {
                const document = JSON.stringify({ $id: REQUIREMENT_ID, nodes: [] });
                expect(extractControlMetadata(document)).toEqual({
                    rawDocumentId: REQUIREMENT_ID,
                    baseUrl: 'https://example.com',
                    domain: 'security',
                    controlName: 'access-control',
                    kind: 'requirement',
                    version: '1.0.0'
                });
            });

            it('parses a configuration document $id including the config name', () => {
                const document = JSON.stringify({ $id: CONFIGURATION_ID, nodes: [] });
                expect(extractControlMetadata(document)).toEqual({
                    rawDocumentId: CONFIGURATION_ID,
                    baseUrl: 'https://example.com',
                    domain: 'security',
                    controlName: 'access-control',
                    configName: 'prod',
                    kind: 'configuration',
                    version: '1.0.0'
                });
            });

            it('throws when the document has no $id', () => {
                expect(() => extractControlMetadata(JSON.stringify({ nodes: [] }))).toThrow(/Document does not contain a valid '\$id' field/);
            });

            it('throws when the $id is not a control document ID', () => {
                const document = JSON.stringify({ $id: 'https://example.com/calm/namespaces/finos/architectures/a/versions/1.0.0' });
                expect(() => extractControlMetadata(document)).toThrow(/Invalid control document ID format/);
            });

            it('throws when the document is not valid JSON', () => {
                expect(() => extractControlMetadata('not json')).toThrow(/Failed to parse control document metadata/);
            });
        });

        describe('constructControlDocumentId', () => {
            it('builds a requirement document ID', () => {
                const metadata: ControlDocumentMetadata = {
                    rawDocumentId: REQUIREMENT_ID,
                    baseUrl: 'https://example.com',
                    domain: 'security',
                    controlName: 'access-control',
                    kind: 'requirement',
                    version: '2.0.0'
                };
                expect(constructControlDocumentId(metadata)).toBe('https://example.com/calm/domains/security/controls/access-control/requirement/versions/2.0.0');
            });

            it('builds a configuration document ID', () => {
                const metadata: ControlDocumentMetadata = {
                    rawDocumentId: CONFIGURATION_ID,
                    baseUrl: 'https://example.com',
                    domain: 'security',
                    controlName: 'access-control',
                    configName: 'prod',
                    kind: 'configuration',
                    version: '2.0.0'
                };
                expect(constructControlDocumentId(metadata)).toBe('https://example.com/calm/domains/security/controls/access-control/configurations/prod/versions/2.0.0');
            });

            it('throws when a configuration document has no config name', () => {
                const metadata = {
                    rawDocumentId: CONFIGURATION_ID,
                    baseUrl: 'https://example.com',
                    domain: 'security',
                    controlName: 'access-control',
                    kind: 'configuration',
                    version: '2.0.0'
                } as ControlDocumentMetadata;
                expect(() => constructControlDocumentId(metadata)).toThrow(/require a configName/);
            });
        });

        describe('updateControlDocumentMetadata', () => {
            it('rewrites the $id with the new version while preserving other fields', () => {
                const original = JSON.stringify({ $id: REQUIREMENT_ID, nodes: [{ 'unique-id': 'n' }] });
                const updated = updateControlDocumentMetadata(original, {
                    rawDocumentId: REQUIREMENT_ID,
                    baseUrl: 'https://example.com',
                    domain: 'security',
                    controlName: 'access-control',
                    kind: 'requirement',
                    version: '2.0.0'
                });
                expect(JSON.parse(updated)).toEqual({
                    $id: 'https://example.com/calm/domains/security/controls/access-control/requirement/versions/2.0.0',
                    nodes: [{ 'unique-id': 'n' }]
                });
            });

            it('throws when the document is not valid JSON', () => {
                expect(() => updateControlDocumentMetadata('not json', {
                    rawDocumentId: REQUIREMENT_ID,
                    baseUrl: 'https://example.com',
                    domain: 'security',
                    controlName: 'access-control',
                    kind: 'requirement',
                    version: '2.0.0'
                })).toThrow(/Failed to parse control document metadata/);
            });
        });
    });

    describe('isConformantDocumentId', () => {
        it.each([
            ['https://example.com/calm/namespaces/finos/architectures/my-arch/versions/1.0.0'],
            ['https://example.com/calm/namespaces/finos/patterns/p/versions/2.3.4'],
            ['https://example.com/calm/namespaces/finos/flows/my-flow/versions/1.0.0'],
            ['https://example.com/calm/namespaces/finos/timelines/my-timeline/versions/1.0.0'],
            ['https://example.com/calm/domains/security/controls/access-control/requirement/versions/1.0.0'],
            ['https://example.com/calm/domains/security/controls/access-control/configurations/prod/versions/1.0.0'],
        ])('returns true for the conformant id %s', (id) => {
            expect(isConformantDocumentId(id)).toBe(true);
        });

        it.each([
            ['my-arch'],
            [''],
            ['https://example.com/my-arch'],
            ['https://example.com/calm/namespaces/finos/architectures/my-arch'],
            ['https://example.com/calm/domains/security/controls/access-control/versions/1.0.0'],
            ['https://example.com/calm/namespaces/finos/notatype/my-arch/versions/1.0.0'],
        ])('returns false for the non-conformant id %s', (id) => {
            expect(isConformantDocumentId(id)).toBe(false);
        });
    });

    describe('namespaceFromDocumentId', () => {
        it('returns the namespace for a namespace-resource id', () => {
            expect(namespaceFromDocumentId('https://example.com/calm/namespaces/finos/architectures/a/versions/1.0.0')).toBe('finos');
        });

        it('returns the namespace for a flow id', () => {
            expect(namespaceFromDocumentId('https://example.com/calm/namespaces/finos/flows/my-flow/versions/1.0.0')).toBe('finos');
        });

        it('returns undefined for a control document id', () => {
            expect(namespaceFromDocumentId('https://example.com/calm/domains/security/controls/ac/requirement/versions/1.0.0')).toBeUndefined();
        });

        it('returns undefined for a non-conformant id', () => {
            expect(namespaceFromDocumentId('my-arch')).toBeUndefined();
        });
    });

    describe('resourceTypeFromDocumentId', () => {
        it.each([
            ['architectures'], ['patterns'], ['flows'], ['standards'], ['interfaces'], ['timelines'],
        ])('returns %s for a namespace-resource id of that type', (type) => {
            expect(resourceTypeFromDocumentId(`https://example.com/calm/namespaces/finos/${type}/a/versions/1.0.0`)).toBe(type);
        });

        it('returns undefined for a control document id', () => {
            expect(resourceTypeFromDocumentId('https://example.com/calm/domains/security/controls/ac/requirement/versions/1.0.0')).toBeUndefined();
        });

        it('returns undefined for an unknown resource type or a non-conformant id', () => {
            expect(resourceTypeFromDocumentId('https://example.com/calm/namespaces/finos/widgets/a/versions/1.0.0')).toBeUndefined();
            expect(resourceTypeFromDocumentId('my-arch')).toBeUndefined();
        });

        it('returns adrs for a canonical ADR id with an integer revision', () => {
            expect(resourceTypeFromDocumentId('https://example.com/calm/namespaces/finos/adrs/use-oauth2/versions/3')).toBe('adrs');
        });
    });

    describe('isControlDocumentId', () => {
        it('returns true for control requirement and configuration ids', () => {
            expect(isControlDocumentId('https://example.com/calm/domains/security/controls/ac/requirement/versions/1.0.0')).toBe(true);
            expect(isControlDocumentId('https://example.com/calm/domains/security/controls/ac/configurations/prod/versions/1.0.0')).toBe(true);
        });

        it('returns false for a namespace-resource id or a non-conformant id', () => {
            expect(isControlDocumentId(DOCUMENT_ID)).toBe(false);
            expect(isControlDocumentId('my-arch')).toBe(false);
        });
    });

    describe('normalizeBaseUrl', () => {
        it('trims whitespace and trailing slashes', () => {
            expect(normalizeBaseUrl('  https://hub.example.com//  ')).toBe('https://hub.example.com');
        });

        it('keeps slashes that are not trailing', () => {
            expect(normalizeBaseUrl('https://hub.example.com/a' + '/'.repeat(10_000) + 'b')).toBe('https://hub.example.com/a' + '/'.repeat(10_000) + 'b');
        });

        it('returns an empty string for a URL of only slashes', () => {
            expect(normalizeBaseUrl('///')).toBe('');
        });
    });

    describe('hasExpectedBaseUrl', () => {
        it('matches a base URL equal to the normalised expected base', () => {
            expect(hasExpectedBaseUrl({ baseUrl: 'https://hub.example.com' }, 'https://hub.example.com/')).toBe(true);
        });

        it('does not match a different base URL', () => {
            expect(hasExpectedBaseUrl({ baseUrl: 'http://localhost:8080' }, 'https://hub.example.com')).toBe(false);
        });

        it('does not normalise the document base URL, as CalmHub requires an exact match', () => {
            expect(hasExpectedBaseUrl({ baseUrl: 'https://hub.example.com/' }, 'https://hub.example.com')).toBe(false);
        });
    });
});
