import { stubHub, stubResource } from '../support/hub-stubs.js';

describe('ADR page', () => {
    beforeEach(() => {
        stubHub({ counts: [{ namespace: 'finos', description: 'FINOS namespace', adrs: 1 }] });
        stubResource({
            namespace: 'finos',
            type: 'adrs',
            id: '1',
            name: 'Example ADR',
            versions: { '2': 'example-adr.json' },
        });
    });

    it('shows the ADR sections', () => {
        cy.visit('/#/finos/adrs/1/2');
        cy.wait('@adrs-1-2');

        cy.fixture('example-adr').then((data) => {
            cy.contains('h1', data.adr.title).should('be.visible');
            cy.contains(data.adr.status, { matchCase: false }).should('exist');
            cy.contains(data.adr.contextAndProblemStatement).should('exist');
        });
        cy.contains(/decision drivers/i).should('exist');
        cy.contains(/considered options/i).should('exist');
        cy.contains(/decision outcome/i).should('exist');
    });
});
