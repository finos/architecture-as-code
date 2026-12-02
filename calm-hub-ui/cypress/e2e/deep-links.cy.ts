import { allowMonacoLoadFailure, stubHub, stubResource } from '../support/hub-stubs.js';

describe('Deep links', () => {
    beforeEach(() => {
        stubHub();
    });

    it('loads a resource in a dotted namespace with a slug id', () => {
        stubResource({
            namespace: 'finos.calm',
            type: 'architectures',
            id: 'trading-system',
            versions: { '1.0.0': 'three-tier-calm.json' },
        });
        cy.visit('/#/finos.calm/architectures/trading-system/1.0.0');

        cy.wait('@architectures-trading-system-1.0.0')
            .its('request.url')
            .should('match', /\/calm\/namespaces\/finos\.calm\/architectures\/trading-system\/versions\/1\.0\.0$/);
        cy.get('.react-flow').should('exist');
    });

    // Each segment is encoded, so a space or a slash in an id cannot change the request path (#3932).
    for (const id of ['my arch', 'a/b']) {
        it(`encodes the id "${id}" in the request`, () => {
            stubResource({ namespace: 'finos', type: 'architectures', id, versions: { '1.0.0': 'three-tier-calm.json' } });
            cy.visit(`/#/finos/architectures/${encodeURIComponent(id)}/1.0.0`);

            cy.wait(`@architectures-${id}-1.0.0`)
                .its('request.url')
                .should('contain', `/calm/namespaces/finos/architectures/${encodeURIComponent(id)}/versions/1.0.0`);
            cy.get('.react-flow').should('exist');
        });
    }

    it('shows a not-found state for a missing version', () => {
        stubResource({ namespace: 'finos', type: 'architectures', id: '1', versions: { '1.0.0': 'three-tier-calm.json' } });
        cy.visit('/#/finos/architectures/1/9.9.9');

        cy.findByText('Architecture not found').should('exist');
        cy.findByRole('button', { name: /browse the hub/i }).click();
        cy.location('hash').should('eq', '#/');
    });

    it('shows a not-found state for a broken reference', () => {
        cy.visit('/#/broken-reference');

        cy.findByText(/not found/i).should('exist');
    });

    it('redirects the old visualizer route to the home page', () => {
        cy.visit('/#/visualizer');

        cy.location('hash').should('eq', '#/');
    });

    // A standard shows as JSON in Monaco, which needs the internet, so this checks the page and not its content.
    it('loads a standard', () => {
        allowMonacoLoadFailure();
        stubResource({
            namespace: 'finos',
            type: 'standards',
            id: '1',
            versions: { '1.0.0': { $id: 'https://example.com/company-node.standard.json', title: 'Company node standard' } },
        });
        cy.visit('/#/finos/standards/1/1.0.0');

        cy.wait('@standards-1-1.0.0');
        cy.contains('a', 'Standard').should('exist');
        cy.findByText('Architecture not found').should('not.exist');
    });

    it('loads an interface', () => {
        cy.intercept('GET', '/api/calm/namespaces/finos/interfaces', {
            values: [{ id: '1', name: 'Order API', description: 'Places orders' }],
        });
        cy.intercept({ method: 'GET', pathname: '/api/calm/namespaces/finos/interfaces/1/versions' }, { values: ['1.0.0'] });
        cy.intercept(
            { method: 'GET', pathname: '/api/calm/namespaces/finos/interfaces/1/versions/1.0.0' },
            { $id: 'https://example.com/order-api.interface.json', title: 'Order API interface' }
        ).as('interface');
        cy.visit('/#/finos/interfaces/1/detail');

        cy.contains('h2', 'Order API').should('exist');
        cy.wait('@interface');
    });
});
