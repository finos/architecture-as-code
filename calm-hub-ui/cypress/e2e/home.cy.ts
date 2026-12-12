import { stubHub } from '../support/hub-stubs.js';

const counts = [
    { namespace: 'finos', description: 'FINOS reference architectures', architectures: 2, patterns: 1 },
    { namespace: 'workshop', description: 'Workshop namespace', flows: 1 },
];

describe('Home page', () => {
    it('shows the search box and the namespace and domain cards', () => {
        stubHub({ counts, domainCounts: [{ domain: 'security', controlCount: 3 }] });
        cy.visit('/');

        cy.findByAltText('CALM').should('be.visible');
        cy.findByLabelText('Search the architecture catalogue').should('be.visible');
        cy.findByText('Namespaces').should('exist');
        cy.findByText('FINOS reference architectures').should('exist');
        cy.findByText('workshop').should('exist');
        cy.findByText('Control domains').should('exist');

        cy.findByText('finos').click();
        cy.location('hash').should('eq', '#/namespace/finos');
    });

    it('opens a control domain from its card', () => {
        stubHub({ counts, domainCounts: [{ domain: 'security', controlCount: 3 }] });
        cy.visit('/');

        cy.findByText('security').click();
        cy.location('hash').should('eq', '#/domain/security');
    });

    it('shows no personal namespace card when the feature is off', () => {
        stubHub({ counts });
        cy.visit('/');

        cy.findByText('finos').should('exist');
        cy.findByTestId('my-namespace-card').should('not.exist');
    });

    it('creates the personal namespace', () => {
        stubHub({ counts, personalNamespace: { name: 'users.jane', exists: false, owned: false } });
        cy.intercept('PUT', '/api/calm/me/namespace', { name: 'users.jane', exists: true, owned: true }).as('create');
        cy.visit('/');

        cy.findByTestId('my-namespace-name').should('contain.text', 'users.jane');
        cy.findByRole('button', { name: 'Create' }).click();
        cy.wait('@create');
        cy.findByRole('link', { name: 'Open' }).should('exist');
    });

    it('switches the theme', () => {
        stubHub({ counts });
        cy.visit('/', {
            onBeforeLoad(win) {
                win.localStorage.setItem('calm-theme', 'light');
            },
        });

        cy.get('html').should('have.attr', 'data-theme', 'light');
        cy.findByRole('button', { name: /^Switch to/ }).click();
        cy.get('html').should('have.attr', 'data-theme', 'dark');
    });
});
