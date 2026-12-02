import { stubHub, stubResource } from '../support/hub-stubs.js';

interface SearchResult {
    namespace: string;
    id: string;
    name: string;
    description: string;
}

type Group = 'architectures' | 'patterns' | 'flows' | 'standards' | 'interfaces' | 'controls' | 'adrs';

const noResults: Record<Group, SearchResult[]> = {
    architectures: [],
    patterns: [],
    flows: [],
    standards: [],
    interfaces: [],
    controls: [],
    adrs: [],
};

function stubSearch(results: Partial<Record<Group, SearchResult[]>>) {
    cy.intercept({ method: 'GET', pathname: '/calm/search' }, { ...noResults, ...results }).as('search');
}

describe('Search', () => {
    beforeEach(() => {
        stubHub();
        stubResource({
            namespace: 'finos',
            type: 'architectures',
            id: '1',
            name: 'Three tier',
            versions: { '1.0.0': 'three-tier-calm.json' },
        });
    });

    it('submits a query from the home page and opens a result', () => {
        stubSearch({ architectures: [{ namespace: 'finos', id: '1', name: 'Three tier', description: 'A three tier application' }] });
        cy.visit('/');

        cy.findByLabelText('Search the architecture catalogue').type('three{enter}');
        cy.location('hash').should('eq', '#/search?q=three');
        cy.wait('@search').its('request.query.q').should('eq', 'three');
        cy.findByText('1 result').should('exist');

        cy.findByText('Three tier').click();
        cy.location('hash').should('match', /^#\/finos\/architectures\/1\/1\.0\.0/);
        cy.wait('@architectures-1-1.0.0');
    });

    it('says when nothing matches', () => {
        stubSearch({});
        cy.visit('/#/search?q=nothing');

        cy.findByText(/No results found for/i).should('exist');
    });

    it('asks for a search term when the query is empty', () => {
        stubSearch({});
        cy.visit('/#/search?q=%20');

        cy.findByText(/Enter a search term/i).should('exist');
    });

    it('says when the search fails', () => {
        cy.intercept({ method: 'GET', pathname: '/calm/search' }, { statusCode: 500, body: {} });
        cy.visit('/#/search?q=three');

        cy.findByText(/Search failed/i).should('exist');
    });
});
