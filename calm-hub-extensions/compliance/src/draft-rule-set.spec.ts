import { expect, it } from 'vitest';
import { catalogSource, verifyCatalogSource } from './catalog.js';
import { draftRuleSet } from './draft-rule-set.js';

it('lists assessed threats, source catalog, candidate objectives and their requirements', async () => {
    const draft = await draftRuleSet(`
controls:
  - id: CCC.Core.CN01
    title: Encrypt Data for Transmission
    assessment-requirements:
      - id: CCC.Core.CN01.AR01
        text: Require TLS for non-SSH traffic.
        applicability: [tlp-green]
`);
    expect(draft.catalog).toEqual(catalogSource);
    expect(draft.assessments).toHaveLength(4);
    const payment = draft.assessments.find(assessment => assessment.id === 'submit-payment-stride-threat-model');
    expect(payment?.threats).toContainEqual(expect.objectContaining({
        id: 't-amount-tamper',
        candidates: expect.arrayContaining([expect.objectContaining({
            id: 'CCC.Core.TH02',
            objectives: expect.arrayContaining([
                {
                    id: 'CCC.Core.CN01',
                    name: 'Encrypt Data for Transmission',
                    requirements: [{ id: 'CCC.Core.CN01.AR01', text: 'Require TLS for non-SSH traffic.', tlp: ['tlp-green'] }],
                },
                expect.objectContaining({ outsidePinnedCatalog: true }),
            ]),
        })]),
    }));
});

it('rejects a wrong catalog format and an input that differs from the pinned source', async () => {
    await expect(draftRuleSet('threats: []')).rejects.toThrow('Expected CCC Core catalog');
    expect(() => verifyCatalogSource('controls: []')).toThrow(catalogSource.commit);
});
