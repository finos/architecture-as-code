import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CALM_SCHEMA_RELEASE } from './calm-schema-release';
import { CALM_SCHEMAS, protocolValues, selectCalmRelease } from './calm-schemas';
import { validateCalmArchitecture } from './validation';

const { devDependencies } = JSON.parse(
    readFileSync(new URL('../../../../package.json', import.meta.url), 'utf8'),
) as { devDependencies: Record<string, string> };
const aliases = Object.keys(devDependencies)
    .filter((name) => name.startsWith('calm-schema-'))
    .map((name) => name.slice('calm-schema-'.length));

const url = (release: string, file = 'calm.json') => `https://calm.finos.org/release/${release}/meta/${file}`;

/** `gRPC` is outside the protocol enum, which 1.4 removed. */
const grpc = ($schema?: string) => ({
    ...($schema === undefined ? {} : { $schema }),
    nodes: ['a', 'b'].map((id) => ({ 'unique-id': id, 'node-type': 'service', name: id, description: id })),
    relationships: [{
        'unique-id': 'r',
        'relationship-type': { connects: { source: { node: 'a' }, destination: { node: 'b' } } },
        protocol: 'gRPC',
    }],
});

describe('bundled CALM schemas', () => {
    it('bundles every release that the root package.json pins', () => {
        expect([...CALM_SCHEMAS.keys()].sort()).toEqual(aliases.sort());
        expect(CALM_SCHEMAS.has(CALM_SCHEMA_RELEASE)).toBe(true);
    });

    it.each(aliases)('compiles and validates against %s', (release) => {
        const issues = validateCalmArchitecture({ ...grpc(url(release)), relationships: [] });
        expect(issues.filter((i) => i.severity === 'error')).toEqual([]);
    });
});

describe('selectCalmRelease', () => {
    it('takes the release from any meta-schema URL', () => {
        expect(selectCalmRelease(url('1.1'))).toEqual({ release: '1.1' });
        expect(selectCalmRelease(`${url('1.0', 'core.json')}#`)).toEqual({ release: '1.0' });
    });

    it('uses the latest release for a document with no $schema', () => {
        expect(selectCalmRelease(undefined)).toEqual({ release: CALM_SCHEMA_RELEASE });
    });

    it.each([url('9.9'), 'https://calm.finos.org/draft/2025-03/meta/calm.json', './my.pattern.json', 42])(
        'reports %s as unknown',
        (schema) => {
            expect(selectCalmRelease(schema)).toEqual({ release: CALM_SCHEMA_RELEASE, unknown: String(schema) });
        },
    );
});

describe('a $schema that names a pattern', () => {
    it('uses the release that the pattern declares', () => {
        expect(selectCalmRelease('./my.pattern.json', url('1.1'))).toEqual({ release: '1.1' });
    });

    it('is unknown when the pattern declares no bundled release', () => {
        expect(selectCalmRelease('./my.pattern.json', url('9.9')))
            .toEqual({ release: CALM_SCHEMA_RELEASE, unknown: './my.pattern.json' });
    });

    it('does not let a pattern replace the release of a meta-schema URL', () => {
        expect(selectCalmRelease(url('1.0'), url('1.3'))).toEqual({ release: '1.0' });
    });
});

describe('local schemas', () => {
    const draft = 'https://calm.finos.org/draft/2099-01/meta/calm.json';
    const requiring = ($id: string, key: string) => ({ $id, type: 'object', required: [key] });
    const messages = (schema: string, localSchemas: { $id: string }[]) =>
        validateCalmArchitecture(grpc(schema), { localSchemas }).map((i) => i.message);

    it('replaces the bundled schema with the same $id', () => {
        expect(messages(url('1.4'), [requiring(url('1.4'), 'owner')])).toContainEqual(expect.stringContaining('owner'));
        expect(messages(url('1.3'), [requiring(url('1.4'), 'owner')])).not.toContainEqual(expect.stringContaining('owner'));
    });

    it('adds a release that is not bundled', () => {
        const found = messages(draft, [requiring(draft, 'owner')]);
        expect(found).toContainEqual(expect.stringContaining('owner'));
        expect(found).not.toContainEqual(expect.stringContaining('Cannot'));
    });

    it('warns and uses the bundled schemas when a local schema does not compile', () => {
        const broken = { $id: url('1.3'), $ref: 'missing.json' };
        const found = validateCalmArchitecture(grpc(url('1.3')), { localSchemas: [broken] });
        expect(found).toContainEqual(expect.objectContaining({
            severity: 'warning', message: expect.stringContaining('Cannot compile CALM 1.3'),
        }));
        expect(found.some((i) => i.path === '/relationships/0/protocol')).toBe(true);
    });

    it('warns about a local schema that Ajv does not accept', () => {
        expect(messages(url('1.4'), [{ $id: 'urn:bad', type: 42 } as never]))
            .toContainEqual(expect.stringContaining('Cannot use local schema "urn:bad"'));
    });
});

describe('validation by declared release', () => {
    it('applies the protocol enum of the declared release', () => {
        expect(validateCalmArchitecture(grpc(url('1.3'))).some((i) => i.path === '/relationships/0/protocol')).toBe(true);
        expect(validateCalmArchitecture(grpc(url('1.4'))).filter((i) => i.severity === 'error')).toEqual([]);
    });

    it.each([{ toString: null }, null, ['x'], 42])('keeps the schema errors when the declared schema is %j', (schema) => {
        const issues = validateCalmArchitecture({ $schema: schema, nodes: [{ 'unique-id': 'a' }] } as never);

        expect(issues).toContainEqual(expect.objectContaining({ severity: 'warning', path: '/$schema' }));
        expect(issues.filter((i) => i.severity === 'error').length).toBeGreaterThan(0);
    });

    it('warns about an unknown $schema', () => {
        expect(validateCalmArchitecture(grpc(url('9.9')))).toContainEqual(
            expect.objectContaining({ severity: 'warning', path: '/$schema' }),
        );
    });
});

describe('protocolValues', () => {
    it.each(['1.0', '1.1', '1.2', '1.3'])('is the enum of release %s', (release) => {
        expect(protocolValues(release)).toContain('HTTPS');
        expect(protocolValues(release)).not.toContain('gRPC');
    });

    it('is undefined for a release with no protocol on a relationship', () => {
        expect(protocolValues('1.4')).toBeUndefined();
    });

    it('reads a local core schema', () => {
        const core = {
            $id: url('1.4', 'core.json'),
            defs: { relationship: { properties: { protocol: { type: 'string' } } } },
        };
        expect(protocolValues('1.4', [core])).toEqual([]);
    });
});
