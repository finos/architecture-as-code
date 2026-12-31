import { describe, it, expect } from 'vitest';
import {
    seedBaseConstants,
    stripValidationMetadata,
    getRequirementUrl,
    hasConfigUrl,
    getPropertyValue,
    setPropertyValue,
    buildControlEntry,
    enrichControlWithRequirement,
    needsEnrichment,
    requirementCacheKey,
    getResolvedRequirement,
    latestVersion,
    type ControlEntry,
    requirementsOf,
} from './control-metadata';
import type { ParsedRequirement } from '../../extension/services/requirement-parser';

const parsed: ParsedRequirement = {
    identity: {
        controlId: 'security-001',
        name: 'Micro-segmentation',
        description: 'Prevent lateral movement',
    },
    properties: {
        'permit-ingress': { type: 'boolean', required: true },
        reason: { type: 'string', required: false },
    },
};

describe('seedBaseConstants', () => {
    it('maps identity into the base config constants', () => {
        expect(seedBaseConstants(parsed.identity)).toEqual({
            'control-id': 'security-001',
            name: 'Micro-segmentation',
            description: 'Prevent lateral movement',
        });
    });
});

describe('stripValidationMetadata', () => {
    it('removes metadata.validation and keeps the other metadata keys', () => {
        const control: ControlEntry = { metadata: { validation: { pattern: '^x$' }, owner: 'payments' } };
        expect(stripValidationMetadata(control)).toEqual({ metadata: { owner: 'payments' } });
    });

    it('removes metadata when validation was its only key', () => {
        expect(stripValidationMetadata({ description: 'd', metadata: { validation: {} } })).toEqual({ description: 'd' });
    });

    it('returns the same control when there is nothing to strip', () => {
        const control: ControlEntry = { metadata: { owner: 'payments' } };
        expect(stripValidationMetadata(control)).toBe(control);
    });
});

describe('requirement + config accessors', () => {
    const control: ControlEntry = {
        requirements: [
            {
                'requirement-url': 'controls/x.requirement.json',
                config: { reason: 'because' },
            },
        ],
    };

    it('reads the requirement url', () => {
        expect(getRequirementUrl(control)).toBe('controls/x.requirement.json');
    });

    it('detects config-url presence', () => {
        expect(hasConfigUrl(control)).toBe(false);
        expect(hasConfigUrl({ requirements: [{ 'config-url': 'controls/c.json' }] })).toBe(true);
    });

    it('reads a property value', () => {
        expect(getPropertyValue(control, 'reason')).toBe('because');
        expect(getPropertyValue(control, 'missing')).toBeUndefined();
    });

    it('immutably sets a property value, preserving existing config', () => {
        const updated = setPropertyValue(control, 'permit-ingress', true);
        expect(updated.requirements?.[0].config).toEqual({ reason: 'because', 'permit-ingress': true });
        // original untouched
        expect(control.requirements?.[0].config).toEqual({ reason: 'because' });
    });

    it('setPropertyValue seeds a requirement when none exists', () => {
        const updated = setPropertyValue({}, 'k', 1);
        expect(updated.requirements?.[0].config).toEqual({ k: 1 });
    });
});

describe('buildControlEntry', () => {
    it('builds a full entry with seeded base constants and no validation metadata', () => {
        const entry = buildControlEntry('security:controls:micro-segmentation@1.0.0', parsed);
        expect(entry).toEqual({
            description: 'Prevent lateral movement',
            requirements: [
                {
                    'requirement-url': 'security:controls:micro-segmentation@1.0.0',
                    config: {
                        'control-id': 'security-001',
                        name: 'Micro-segmentation',
                        description: 'Prevent lateral movement',
                    },
                },
            ],
        });
    });

    it('seeds the Hub identity when the picker supplies one', () => {
        const identity = {
            domain: 'security', controlName: 'micro-segmentation',
            hubId: 'aws/prod/seg', path: 'aws/prod', variant: 'markdown',
        };
        expect(buildControlEntry('security:controls:micro-segmentation', parsed, identity).hubIdentity)
            .toEqual(identity);
    });

    it('does not write an identity for an untagged Hub control', () => {
        const identity = { domain: 'security', controlName: 'micro-segmentation', hubId: '5' };
        expect(buildControlEntry('security:controls:micro-segmentation', parsed, identity).hubIdentity)
            .toBeUndefined();
    });

    it('leaves older entries without a Hub identity', () => {
        expect(buildControlEntry('security:controls:micro-segmentation', parsed).hubIdentity)
            .toBeUndefined();
    });
});

describe('enrichControlWithRequirement', () => {
    it('seeds missing base constants while preserving user values', () => {
        const control: ControlEntry = {
            description: '',
            requirements: [
                {
                    'requirement-url': 'controls/x.requirement.json',
                    config: { reason: 'kept', 'control-id': 'user-override' },
                },
            ],
        };
        const enriched = enrichControlWithRequirement(control, parsed);
        // existing custom value preserved; user-set control-id preserved; missing name/description seeded
        expect(enriched.requirements?.[0].config).toEqual({
            reason: 'kept',
            'control-id': 'user-override',
            name: 'Micro-segmentation',
            description: 'Prevent lateral movement',
        });
        // fallback description filled from identity
        expect(enriched.description).toBe('Prevent lateral movement');
        expect(enriched.metadata).toBeUndefined();
    });

    it('drops a metadata.validation copy and keeps the other metadata keys', () => {
        const control: ControlEntry = {
            requirements: [{ 'requirement-url': 'r', config: {} }],
            metadata: { validation: { identity: parsed.identity, properties: parsed.properties }, owner: 'payments' },
        };
        expect(enrichControlWithRequirement(control, parsed).metadata).toEqual({ owner: 'payments' });
    });

    it('does not overwrite a non-empty description', () => {
        const control: ControlEntry = { description: 'custom', requirements: [{ 'requirement-url': 'r', config: {} }] };
        expect(enrichControlWithRequirement(control, parsed).description).toBe('custom');
    });

    it('preserves the Hub identity used for enrichment', () => {
        const hubIdentity = { domain: 'security', controlName: 'seg', hubId: 'aws/prod/seg', path: 'aws/prod' };
        const control: ControlEntry = { requirements: [{ 'requirement-url': 'security:controls:seg' }], hubIdentity };
        expect(enrichControlWithRequirement(control, parsed).hubIdentity).toEqual(hubIdentity);
    });
});

describe('needsEnrichment', () => {
    it('is true when a requirement-url exists but its requirement is not resolved', () => {
        expect(needsEnrichment({ requirements: [{ 'requirement-url': 'r' }] })).toBe(true);
        expect(needsEnrichment({ requirements: [{ 'requirement-url': 'r' }] }, {})).toBe(true);
    });

    it('is false once the requirement schema is resolved', () => {
        const resolved = { r: { ...parsed, schema: { type: 'object' } } };
        expect(needsEnrichment({ requirements: [{ 'requirement-url': 'r' }] }, resolved)).toBe(false);
    });

    it('is true when the resolved requirement has no schema', () => {
        expect(needsEnrichment({ requirements: [{ 'requirement-url': 'r' }] }, { r: parsed })).toBe(true);
    });

    it('ignores a metadata.validation copy', () => {
        const stub: ControlEntry = {
            requirements: [{ 'requirement-url': 'domain:controls:ctrl' }],
            metadata: { validation: { identity: parsed.identity, properties: {} } },
        };
        expect(needsEnrichment(stub)).toBe(true);
    });

    it('is false when there is no requirement-url', () => {
        expect(needsEnrichment({ requirements: [{ config: { value: 'x' } }] })).toBe(false);
    });
});

describe('enrichControlWithRequirement — config-url', () => {
    it('does not add inline config when config-url is present', () => {
        const control: ControlEntry = {
            requirements: [{ 'requirement-url': 'domain:controls:ctrl', 'config-url': 'https://hub/config.json' }],
        };
        const enriched = enrichControlWithRequirement(control, parsed);
        expect(enriched.requirements![0]['config-url']).toBe('https://hub/config.json');
        expect(enriched.requirements![0].config).toBeUndefined();
    });

    it('adds inline config when no config-url is present', () => {
        const control: ControlEntry = {
            requirements: [{ 'requirement-url': 'domain:controls:ctrl' }],
        };
        const enriched = enrichControlWithRequirement(control, parsed);
        expect(enriched.requirements![0].config).toBeDefined();
    });
});

describe('latestVersion', () => {
    it('returns the last (latest) element', () => {
        expect(latestVersion(['1.0.0', '1.1.0', '2.0.0'])).toBe('2.0.0');
    });
    it('returns undefined for an empty list', () => {
        expect(latestVersion([])).toBeUndefined();
    });
});

describe('requirementCacheKey', () => {
    const CURIE = 'finos:controls:api@abc1234';
    const identity = (path: string) => ({ domain: 'finos', controlName: 'api', hubId: 'api', path });

    it('is the requirement-url for an untagged control or a local path', () => {
        expect(requirementCacheKey(CURIE)).toBe(CURIE);
        expect(requirementCacheKey('./controls/a.b.json')).toBe('./controls/a.b.json');
        expect(requirementCacheKey('./controls/a-b.json')).not.toBe(requirementCacheKey('./controls/a.b.json'));
    });

    it('tells tagged controls with the same CURIE apart by their Hub identity', () => {
        expect(requirementCacheKey(CURIE, identity('team-a'))).not.toBe(requirementCacheKey(CURIE, identity('team-b')));
        expect(requirementCacheKey(CURIE, identity('team-a'))).not.toBe(requirementCacheKey(CURIE));
    });

    it('lets needsEnrichment and getResolvedRequirement read each tagged control separately', () => {
        const a: ControlEntry = { requirements: [{ 'requirement-url': CURIE }], hubIdentity: identity('team-a') };
        const b: ControlEntry = { requirements: [{ 'requirement-url': CURIE }], hubIdentity: identity('team-b') };
        const resolved = { [requirementCacheKey(CURIE, a.hubIdentity)]: { ...parsed, schema: { type: 'object' } } };
        expect(needsEnrichment(a, resolved)).toBe(false);
        expect(needsEnrichment(b, resolved)).toBe(true);
        expect(getResolvedRequirement(a, resolved)?.schema).toEqual({ type: 'object' });
        expect(getResolvedRequirement(b, resolved)).toBeUndefined();
    });
});

describe('requirements that are not objects', () => {
    it('are left out of the list, and are not replaced by a value', () => {
        const control = { description: 'd', requirements: [null, 'text', { 'requirement-url': 'u' }] } as never;

        expect(requirementsOf(control)).toEqual([{ 'requirement-url': 'u' }]);
        expect(setPropertyValue(control, 'p', 1)).toBe(control);
        expect(requirementsOf({ requirements: {} })).toEqual([]);
    });

    it('keep the config of a first requirement with a requirement-url that is not a string', () => {
        const control = { description: 'd', requirements: [{ 'requirement-url': 5, config: { provider: 'AWS' } }] } as never;

        expect(setPropertyValue(control, 'p', 1)).toBe(control);
    });
});
