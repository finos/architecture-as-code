import { stubHub } from '../support/hub-stubs.js';

const controls = [
    { id: '1', name: 'encryption', title: 'Encryption', description: 'Encrypt data at rest' },
    { id: '2', name: 'access-control', title: 'Access Control', description: 'Restrict access' },
];

describe('Domain page', () => {
    beforeEach(() => {
        stubHub({ domains: ['security'], domainCounts: [{ domain: 'security', controlCount: 2 }] });
        cy.intercept('GET', '/api/calm/domains/security/controls', { values: controls });
        cy.intercept({ method: 'GET', pathname: '/api/calm/domains/security/controls/1/requirement/versions' }, { values: ['1.0.0'] }).as(
            'requirementVersions'
        );
        cy.intercept(
            { method: 'GET', pathname: '/api/calm/domains/security/controls/1/requirement/versions/1.0.0' },
            { $id: 'https://example.com/encryption.requirement.json', title: 'Encryption requirement' }
        ).as('requirement');
        cy.intercept({ method: 'GET', pathname: '/api/calm/domains/security/controls/1/configurations' }, { values: [] });
    });

    it('lists the controls of the domain', () => {
        cy.visit('/#/domain/security');

        cy.findByRole('heading', { name: 'security' }).should('exist');
        cy.findByText('2 controls').should('exist');
        cy.findAllByTestId('control-card').should('have.length', 2);
    });

    it('opens a control and loads its requirement', () => {
        cy.visit('/#/domain/security');

        cy.findByText('Encryption').click();
        cy.location('hash').should('match', /^#\/security\/controls\/1\/detail/);
        cy.wait('@requirementVersions');
        cy.wait('@requirement');
        cy.contains('Encryption requirement').should('exist');
    });

    it('says when the domain has no controls', () => {
        cy.intercept('GET', '/api/calm/domains/security/controls', { values: [] });
        cy.visit('/#/domain/security');

        cy.findByText('No controls in this domain yet.').should('exist');
    });
});
