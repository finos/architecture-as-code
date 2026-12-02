import { stubHub, stubResource } from '../support/hub-stubs.js';

const moment = (version: string, validFrom: string) => ({
    'unique-id': `v${version}`,
    'node-type': 'moment',
    name: `Version ${version}`,
    'valid-from': validFrom,
    details: { 'detailed-architecture': `/calm/namespaces/finos/architectures/1/versions/${version}` },
});

describe('Version compare', () => {
    beforeEach(() => {
        stubHub();
        cy.fixture('three-tier-calm').then((before) => {
            const after = structuredClone(before);
            after.nodes.push({ 'unique-id': 'cache', 'node-type': 'database', name: 'Cache', description: 'Added in 2.0.0' });
            stubResource({ namespace: 'finos', type: 'architectures', id: '1', name: 'Three tier', versions: { '1.0.0': before, '2.0.0': after } });
        });
        cy.intercept('GET', '/api/calm/namespaces/finos/architectures/1/timeline', {
            'current-moment': 'v2.0.0',
            moments: [moment('1.0.0', '2024-01-01'), moment('2.0.0', '2025-01-01')],
        });
    });

    it('compares an earlier version with the current one', () => {
        cy.visit('/#/finos/architectures/1/2.0.0?exact=1');
        cy.wait('@architectures-1-2.0.0');

        cy.findByLabelText('Moment Version 1.0.0').rightclick();
        cy.findByTestId('timeline-context-menu').findByRole('menuitem', { name: /compare from/i }).click();
        cy.wait('@architectures-1-1.0.0');

        cy.get('.react-flow').should('have.length', 2);
        cy.findByText('Baseline: 1.0.0').should('exist');
        cy.findByText('Comparison: 2.0.0').should('exist');
    });

    it('goes to an earlier version from the timeline', () => {
        cy.visit('/#/finos/architectures/1/2.0.0?exact=1');
        cy.wait('@architectures-1-2.0.0');

        cy.findByLabelText('Moment Version 1.0.0').click();
        cy.location('hash').should('match', /^#\/finos\/architectures\/1\/1\.0\.0/);
        cy.wait('@architectures-1-1.0.0');
    });
});
