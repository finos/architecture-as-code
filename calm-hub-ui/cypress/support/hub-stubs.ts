/* SPDX-License-Identifier: Apache-2.0 */
import { namespaceInfos } from '../fixtures/constants.js';

export type ResourceType = 'architectures' | 'patterns' | 'flows' | 'standards' | 'interfaces' | 'adrs';

export interface NamespaceCount {
    namespace: string;
    description?: string;
    architectures?: number;
    patterns?: number;
    flows?: number;
    standards?: number;
    adrs?: number;
    interfaces?: number;
}

export interface UserGrant {
    userAccessId: number;
    username: string;
    permission: 'read' | 'write' | 'admin';
    namespace?: string;
    domain?: string;
}

export interface StubHubOptions {
    namespaces?: { name: string; description: string }[];
    /** Defaults to an empty count for each namespace. */
    counts?: NamespaceCount[];
    domains?: string[];
    domainCounts?: { domain: string; controlCount: number }[];
    grants?: UserGrant[];
    uiConfig?: object;
    /** The body of `GET /api/calm/me/namespace`. The default is a 404: the feature is off. */
    personalNamespace?: { name: string; exists: boolean; owned: boolean };
}

export interface StubResourceOptions {
    namespace: string;
    type: ResourceType;
    id: string;
    name?: string;
    description?: string;
    /** Each version and the fixture, or the body, that it serves. */
    versions: Record<string, string | object>;
}

const TYPES: ResourceType[] = ['architectures', 'patterns', 'flows', 'standards', 'interfaces', 'adrs'];

function withTotal(count: NamespaceCount) {
    const full = Object.fromEntries(TYPES.map((type) => [type, count[type] ?? 0]));
    const total = TYPES.reduce((sum, type) => sum + (count[type] ?? 0), 0);
    return { ...count, ...full, total };
}

/** Escapes a path for an exact `pathname` match. The services encode each segment, so encode it here too. */
export function apiPath(base: string, ...segments: string[]): RegExp {
    const path = [base, ...segments.map(encodeURIComponent)].join('/');
    return new RegExp(`^${path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
}

function body(source: string | object) {
    return typeof source === 'string' ? { fixture: source } : { body: source };
}

/**
 * Stubs the calls that every page makes. Register it before the stubs of a spec: Cypress matches the
 * most recent intercept first, so the catch-all must come first and a spec's own stub wins.
 */
export function stubHub(options: StubHubOptions = {}) {
    // Without a backend the Vite proxy answers 502 and the page waits. A 404 takes the app's error path.
    cy.intercept({ pathname: /^\/(api\/)?calm\// }, (req) => {
        Cypress.log({ name: 'unstubbed', message: `${req.method} ${req.url}` });
        req.reply({ statusCode: 404, body: {} });
    }).as('unstubbed');
    // The JSON views load Monaco from this CDN. A test must not need the internet, so no test can read them.
    cy.intercept({ hostname: 'cdn.jsdelivr.net' }, { forceNetworkError: true });

    const namespaces = options.namespaces ?? namespaceInfos;
    const counts = options.counts ?? namespaces.map((ns) => ({ namespace: ns.name, description: ns.description }));

    cy.intercept('GET', '/api/calm/auth/config', { oidc: { enabled: false }, databaseMode: 'standalone' });
    cy.intercept('GET', '/api/calm/ui/config', options.uiConfig ?? {});
    cy.intercept('GET', '/api/calm/extensions', { values: [] });
    cy.intercept('GET', '/api/calm/user-access/current', options.grants ?? []);
    cy.intercept('GET', '/api/calm/me/namespace', options.personalNamespace ?? { statusCode: 404, body: {} });
    cy.intercept('GET', '/api/calm/convention-types', { values: [] });
    cy.intercept('GET', '/api/calm/namespaces', { values: namespaces }).as('namespaces');
    cy.intercept('GET', '/api/calm/namespaces/counts', { values: counts.map(withTotal) }).as('namespaceCounts');
    cy.intercept('GET', '/api/calm/domains', { values: options.domains ?? [] });
    cy.intercept('GET', '/api/calm/domains/counts', { values: options.domainCounts ?? [] });
    cy.intercept({ method: 'GET', pathname: /^\/api\/calm\/namespaces\/[^/]+\/decorators\/values$/ }, { values: [] });
}

/** For a test that opens a JSON view: Monaco cannot load from the blocked CDN, and its loader rejects. */
export function allowMonacoLoadFailure() {
    cy.on('uncaught:exception', (err) => (err.message.includes('An unknown error has occurred: [object Event]') ? false : undefined));
}

/** Stubs the list, the versions and each version of one resource, as the services call them. */
export function stubResource({ namespace, type, id, name, description, versions }: StubResourceOptions) {
    const versionKey = type === 'adrs' ? 'revisions' : 'versions';
    const summary = { id, name: name ?? `${type} ${id}`, description: description ?? '', versionCount: Object.keys(versions).length };
    // The services read a resource with a non-numeric (slug) id from the name-based routes.
    const base = /^\d+$/.test(id) ? '/api/calm/namespaces' : '/calm/namespaces';

    cy.intercept({ method: 'GET', pathname: apiPath('/api/calm/namespaces', namespace, type) }, { values: [summary] });
    cy.intercept({ method: 'GET', pathname: apiPath(base, namespace, type, id, versionKey) }, (req) => {
        // `?detail=true` asks for the write stamps of each version.
        req.reply({ values: req.query.detail ? Object.keys(versions).map((version) => ({ version })) : Object.keys(versions) });
    });
    for (const [version, source] of Object.entries(versions)) {
        cy.intercept({ method: 'GET', pathname: apiPath(base, namespace, type, id, versionKey, version) }, body(source)).as(
            `${type}-${id}-${version}`
        );
    }
}
