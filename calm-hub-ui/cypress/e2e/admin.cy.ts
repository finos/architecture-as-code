import { stubHub } from '../support/hub-stubs.js';

const globalAdmin = [{ userAccessId: 1, username: 'jane', permission: 'admin' as const, namespace: 'GLOBAL' }];
const namespaces = [{ name: 'finos', description: 'FINOS namespace' }];

describe('Admin', () => {
    it('refuses a user who has no admin grant', () => {
        stubHub({ grants: [{ userAccessId: 1, username: 'jane', permission: 'write', namespace: 'finos' }] });
        cy.visit('/#/admin');

        cy.findByText('You do not have permission to access the admin area.').should('exist');
    });

    context('as a global admin', () => {
        beforeEach(() => {
            stubHub({ grants: globalAdmin, namespaces, domains: ['retail'] });
        });

        it('opens on the entitlements page', () => {
            cy.visit('/#/admin');

            cy.location('hash').should('eq', '#/admin/entitlements');
            cy.findByRole('link', { name: 'Namespaces' }).should('exist');
            cy.findByRole('link', { name: 'Domains' }).should('exist');
        });

        it('creates a namespace', () => {
            cy.intercept('POST', '/api/calm/namespaces', { statusCode: 201, body: {} }).as('create');
            cy.visit('/#/admin/namespaces');

            cy.findByText('finos').should('exist');
            cy.findByLabelText('Namespace name').type('workshop');
            cy.findByLabelText('Namespace description').type('Workshop namespace');
            cy.findByRole('button', { name: /create/i }).click();

            cy.wait('@create').its('request.body').should('deep.equal', { name: 'workshop', description: 'Workshop namespace' });
        });

        it('creates a domain', () => {
            cy.intercept('POST', '/api/calm/domains', { statusCode: 201, body: {} }).as('create');
            cy.visit('/#/admin/domains');

            cy.findByText('retail').should('exist');
            cy.findByLabelText('Domain name').type('security');
            cy.findByRole('button', { name: /create/i }).click();

            cy.wait('@create').its('request.body').should('deep.equal', { name: 'security' });
        });

        it('lists and grants namespace access', () => {
            cy.intercept('GET', '/api/calm/namespaces/finos/user-access', [
                { userAccessId: 2, username: 'alice', subjectType: 'user', permission: 'read', namespace: 'finos' },
            ]);
            cy.intercept('POST', '/api/calm/namespaces/finos/user-access', { statusCode: 201, body: {} }).as('grant');
            cy.visit('/#/admin/entitlements');

            cy.findByRole('region', { name: 'Namespace access' }).within(() => {
                cy.findByRole('combobox', { name: /select namespace/i }).select('finos');
                cy.findByText('alice').should('exist');

                cy.findByRole('textbox', { name: /username/i }).type('bob');
                cy.findByRole('combobox', { name: /permission/i }).select('write');
                cy.findByRole('button', { name: /grant access/i }).click();
            });

            cy.wait('@grant').its('request.body').should('include', { username: 'bob', permission: 'write' });
        });
    });
});
