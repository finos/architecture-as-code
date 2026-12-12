import { allowMonacoLoadFailure, stubHub, stubResource } from '../support/hub-stubs.js';

const route = '/#/finos/architectures/1/1.0.0';

describe('Architecture page', () => {
    beforeEach(() => {
        stubHub({ counts: [{ namespace: 'finos', description: 'FINOS namespace', architectures: 1 }] });
        stubResource({
            namespace: 'finos',
            type: 'architectures',
            id: '1',
            name: 'Three tier',
            versions: { '1.0.0': 'three-tier-calm.json' },
        });
    });

    it('shows the diagram by default', () => {
        cy.visit(route);
        cy.wait('@architectures-1-1.0.0');

        cy.findByRole('tab', { name: /diagram/i }).should('exist');
        cy.findByRole('button', { name: 'Choose a lens' }).should('exist');
        cy.get('.react-flow').should('exist');
    });

    // The JSON content is in Monaco, which needs the internet. JsonRenderer's unit tests cover it.
    it('switches to the JSON lens', () => {
        allowMonacoLoadFailure();
        cy.visit(route);
        cy.findByRole('button', { name: 'Choose a lens' }).click();
        cy.findByRole('list', { name: 'Lenses' }).findByRole('button', { name: 'JSON' }).click();

        cy.location('hash').should('contain', 'lens=json');
        cy.findByRole('tab', { name: /json/i }).should('exist');
        cy.get('.react-flow').should('not.exist');
    });

    it('opens from its card on the namespace page', () => {
        cy.visit('/#/namespace/finos');
        cy.contains('Three tier').click();

        cy.location('hash').should('match', /^#\/finos\/architectures\/1\/1\.0\.0/);
        cy.wait('@architectures-1-1.0.0');
    });
});
