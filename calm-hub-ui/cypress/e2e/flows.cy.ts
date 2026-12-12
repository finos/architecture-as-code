import { stubHub, stubResource } from '../support/hub-stubs.js';

describe('Flow page', () => {
    beforeEach(() => {
        stubHub({ counts: [{ namespace: 'finos', description: 'FINOS namespace', flows: 1 }] });
        stubResource({
            namespace: 'finos',
            type: 'flows',
            id: '1',
            name: 'Update account',
            versions: { '1.0.0': 'update-account-flow.json' },
        });
    });

    it('shows the flow and its transitions', () => {
        cy.visit('/#/finos/flows/1/1.0.0');
        cy.wait('@flows-1-1.0.0');

        cy.fixture('update-account-flow').then((data) => {
            cy.contains(data.name).should('exist');
            cy.contains(data.transitions[0].description).should('exist');
        });
    });
});
