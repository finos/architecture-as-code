import { stubHub, stubResource } from '../support/hub-stubs.js';

describe('Namespace page', () => {
    beforeEach(() => {
        stubHub({ counts: [{ namespace: 'finos', description: 'FINOS namespace', architectures: 1, patterns: 1 }] });
        stubResource({
            namespace: 'finos',
            type: 'architectures',
            id: '1',
            name: 'Three tier',
            description: 'A three tier application',
            versions: { '1.0.0': 'three-tier-calm.json' },
        });
        stubResource({
            namespace: 'finos',
            type: 'patterns',
            id: '2',
            name: 'Conference signup',
            versions: { '1.0.0': 'conference-signup-pattern.json' },
        });
    });

    it('lists the architectures by default', () => {
        cy.visit('/#/namespace/finos');

        cy.findByText('FINOS namespace').should('exist');
        cy.findByTestId('type-tab-Architectures').should('have.attr', 'aria-selected', 'true');
        cy.findByText('Three tier').should('exist');
        cy.findByText('A three tier application').should('exist');
        cy.findByText('Conference signup').should('not.exist');
    });

    it('switches type with the tabs and keeps the type in the URL', () => {
        cy.visit('/#/namespace/finos');

        cy.findByTestId('type-tab-Patterns').click();
        cy.location('hash').should('contain', 'type=patterns');
        cy.findByText('Conference signup').should('exist');
        cy.findByText('Three tier').should('not.exist');

        cy.reload();
        cy.findByText('Conference signup').should('exist');
    });

    it('shows an empty state for a type with no items', () => {
        cy.visit('/#/namespace/finos?type=flows');

        cy.findByTestId('empty-state').should('exist');
    });

    it('opens a resource from its card', () => {
        cy.visit('/#/namespace/finos');

        cy.findByText('Three tier').click();
        cy.location('hash').should('match', /^#\/finos\/architectures\/1\/1\.0\.0/);
    });
});
