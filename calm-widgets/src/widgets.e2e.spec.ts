import { describe, it, expect, beforeEach } from 'vitest';
import Handlebars from 'handlebars';
import { WidgetEngine, WidgetsOptionsContainer } from './widget-engine';
import { WidgetRegistry } from './widget-registry';
import { FixtureLoader } from './test-utils/fixture-loader';

describe('Widgets E2E - Handlebars Integration', () => {
    let handlebars: typeof Handlebars;
    let registry: WidgetRegistry;
    let engine: WidgetEngine;
    let fixtures: FixtureLoader;

    const normalizeLineEndings = (str: string) => str.replaceAll('\r\n', '\n');
    const expectToBeSameIgnoringLineEndings = (actual: string, expected: string) => {
        expect(normalizeLineEndings(actual.trim())).toBe(normalizeLineEndings(expected));
    };

    beforeEach(() => {
        handlebars = Handlebars.create();
        registry = new WidgetRegistry(handlebars);
        WidgetsOptionsContainer.getInstance().reset();
        engine = new WidgetEngine(handlebars, registry);
        engine.registerDefaultWidgets();
        fixtures = new FixtureLoader();
    });

    describe('Table Widget', () => {
        it('renders a simple object as a table with headers', () => {
            const { context, template, expected } = fixtures.loadFixture('table-widget', 'simple-object');

            const compiledTemplate = handlebars.compile(template);
            const result = compiledTemplate(context);

            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('renders an array of objects as a table without headers', () => {
            const { context, template, expected } = fixtures.loadFixture('table-widget', 'array-no-headers');

            const compiledTemplate = handlebars.compile(template);
            const result = compiledTemplate(context);

            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('renders nested objects recursively', () => {
            const { context, template, expected } = fixtures.loadFixture('table-widget', 'nested-objects');

            const compiledTemplate = handlebars.compile(template);
            const result = compiledTemplate(context);

            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('renders with specific columns only (column filtering)', () => {
            const { context, template, expected } = fixtures.loadFixture('table-widget', 'column-filtering');

            const compiledTemplate = handlebars.compile(template);
            const result = compiledTemplate(context);

            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('renders an flat vertical table', () => {
            const { context, template, expected } = fixtures.loadFixture('table-widget', 'flat-vertical-table');

            const compiledTemplate = handlebars.compile(template);
            const result = compiledTemplate(context);

            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('renders only overview columns when sections="overview"', () => {
            const { context, template, expected } = fixtures.loadFixture('table-widget', 'sections-overview');

            const compiledTemplate = handlebars.compile(template);
            const result = compiledTemplate(context);

            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('displays empty-message when table has no data', () => {
            const { context, template, expected } = fixtures.loadFixture('table-widget', 'empty-message');

            const compiledTemplate = handlebars.compile(template);
            const result = compiledTemplate(context);

            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('displays empty-message when metadata section has no data', () => {
            const { context, template, expected } = fixtures.loadFixture('table-widget', 'empty-message-metadata');

            const compiledTemplate = handlebars.compile(template);
            const result = compiledTemplate(context);

            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('renders primitive arrays inline with comma separator (MDX-safe)', () => {
            const { context, template, expected } = fixtures.loadFixture('table-widget', 'metadata-primitive-array');

            const compiledTemplate = handlebars.compile(template);
            const result = compiledTemplate(context);

            expectToBeSameIgnoringLineEndings(result, expected);
        });
    });

    describe('List Widget', () => {
        it('renders an unordered list of strings', () => {
            const { context, template, expected } = fixtures.loadFixture('list-widget', 'unordered-strings');

            const compiledTemplate = handlebars.compile(template);
            const result = compiledTemplate(context);

            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('renders an ordered list when specified', () => {
            const { context, template, expected } = fixtures.loadFixture('list-widget', 'ordered-strings');

            const compiledTemplate = handlebars.compile(template);
            const result = compiledTemplate(context);

            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('renders objects as key-value pairs', () => {
            const { context, template, expected } = fixtures.loadFixture('list-widget', 'objects-as-key-value');

            const compiledTemplate = handlebars.compile(template);
            const result = compiledTemplate(context);

            expectToBeSameIgnoringLineEndings(result, expected);
        });
    });

    describe('JSON Viewer Widget', () => {
        it('renders simple objects as formatted JSON', () => {
            const { context, template, expected } = fixtures.loadFixture('json-viewer-widget', 'simple-object');

            const compiledTemplate = handlebars.compile(template);
            const result = compiledTemplate(context);

            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('renders complex nested structures', () => {
            const { context, template, expected } = fixtures.loadFixture('json-viewer-widget', 'nested-structure');

            const compiledTemplate = handlebars.compile(template);
            const result = compiledTemplate(context);

            expectToBeSameIgnoringLineEndings(result, expected);
        });
    });

    describe('Combined Widgets', () => {
        it('demonstrates comprehensive documentation using all widgets together', () => {
            const { context, template, expected } = fixtures.loadFixture('combined-widgets', 'comprehensive-documentation');

            const compiledTemplate = handlebars.compile(template);
            const result = compiledTemplate(context);

            expectToBeSameIgnoringLineEndings(result, expected);
        });
    });

    describe('Fixture System', () => {
        it('can load all available widget fixtures', () => {
            const availableWidgets = fixtures.listWidgets();
            expect(availableWidgets).toContain('table-widget');
            expect(availableWidgets).toContain('list-widget');
            expect(availableWidgets).toContain('json-viewer-widget');
            expect(availableWidgets).toContain('combined-widgets');
        });

        it('can list scenarios for each widget', () => {
            const tableScenarios = fixtures.listScenarios('table-widget');
            expect(tableScenarios).toContain('simple-object');
            expect(tableScenarios).toContain('array-no-headers');
            expect(tableScenarios).toContain('nested-objects');

            const listScenarios = fixtures.listScenarios('list-widget');
            expect(listScenarios).toContain('unordered-strings');
            expect(listScenarios).toContain('ordered-strings');
            expect(listScenarios).toContain('objects-as-key-value');
        });
    });

    describe('C4 Diagram Widget', () => {
        it('renders a container view with the system boundary and lifted relationships', () => {
            const { context, template, expected } = fixtures.loadFixture('c4-diagram-widget', 'container-view');
            const compiledTemplate = handlebars.compile(template);
            const result = compiledTemplate(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('lists the conflicts of the projection under the diagram', () => {
            const { context, template, expected } = fixtures.loadFixture('c4-diagram-widget', 'conflicts');
            const compiledTemplate = handlebars.compile(template);
            const result = compiledTemplate(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });
    });

    describe('Flow Sequence Widget', () => {
        it('renders a bidirectional flow', () => {
            const { context, template, expected } = fixtures.loadFixture('flow-sequence-widget', 'bidirectional-flow');
            const compiledTemplate = handlebars.compile(template);
            const result = compiledTemplate(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('renders transitions that share a sequence-number as a parallel block', () => {
            const { context, template, expected } = fixtures.loadFixture('flow-sequence-widget', 'parallel-flow');
            const compiledTemplate = handlebars.compile(template);
            const result = compiledTemplate(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('renders a flow with interacts and connects', () => {
            const { context, template, expected } = fixtures.loadFixture('flow-sequence-widget', 'interacts-and-connects-flow');
            const compiledTemplate = handlebars.compile(template);
            const result = compiledTemplate(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('renders a flow from a nested architecture in node details', () => {
            const { context, template, expected } = fixtures.loadFixture('flow-sequence-widget', 'nested-details-flow');

            const compiledTemplate = handlebars.compile(template);
            const result = compiledTemplate(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('renders participant names with & and \' without HTML-escaping them', () => {
            const { context, template, expected } = fixtures.loadFixture('flow-sequence-widget', 'special-characters-flow');
            const compiledTemplate = handlebars.compile(template);
            const result = compiledTemplate(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });
    });

    describe('Related Nodes Widget', () => {
        it('renders an interacts relationship', () => {
            const { context, template, expected } = fixtures.loadFixture('related-nodes-widget', 'relationship-interacts');
            const compiled = handlebars.compile(template);
            const result = compiled(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('renders a connects relationship', () => {
            const { context, template, expected } = fixtures.loadFixture('related-nodes-widget', 'relationship-connects');
            const compiled = handlebars.compile(template);
            const result = compiled(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('renders a composed relationship', () => {
            const { context, template, expected } = fixtures.loadFixture('related-nodes-widget', 'relationship-composed');
            const compiled = handlebars.compile(template);
            const result = compiled(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('renders a deployed-in relationship', () => {
            const { context, template, expected } = fixtures.loadFixture('related-nodes-widget', 'relationship-deployed');
            const compiled = handlebars.compile(template);
            const result = compiled(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('renders a node composed-of + connects relationships', () => {
            const { context, template, expected } = fixtures.loadFixture('related-nodes-widget', 'node-composed-connects');
            const compiled = handlebars.compile(template);
            const result = compiled(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('renders a node with related relationships', () => {
            const { context, template, expected } = fixtures.loadFixture('related-nodes-widget', 'node-with-related');
            const compiled = handlebars.compile(template);
            const result = compiled(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });
    });

    describe('Block Architecture Widget', () => {
        it('renders namespaces shared by every cluster of an environment', () => {
            const { context, template, expected } = fixtures.loadFixture('block-architecture-widget', 'shared-nodes');
            const compiled = handlebars.compile(template);
            const result = compiled(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('draws a node with several parents in each parent, linking every copy to the original node', () => {
            const node = (id: string) => ({ 'unique-id': id, 'node-type': 'system', name: id, description: '' });
            const context = {
                nodes: [node('cluster-a'), node('cluster-b'), node('ns-payments')],
                relationships: [
                    { 'unique-id': 'd1', 'relationship-type': { 'deployed-in': { container: 'cluster-a', nodes: ['ns-payments'] } } },
                    { 'unique-id': 'd2', 'relationship-type': { 'deployed-in': { container: 'cluster-b', nodes: ['ns-payments'] } } },
                ],
            };
            const compiled = handlebars.compile('{{block-architecture this link-prefix="#"}}');
            const result = compiled(context);

            expect(result).toContain('ns-payments__in__cluster-a["ns-payments"]:::node');
            expect(result).toContain('ns-payments__in__cluster-b["ns-payments"]:::node');
            expect(result).toContain('click ns-payments__in__cluster-a "#ns-payments" "Jump to ns-payments"');
            expect(result).toContain('click ns-payments__in__cluster-b "#ns-payments" "Jump to ns-payments"');
            expect(result).toContain('click cluster-a "#cluster-a" "Jump to cluster-a"');
        });

        it('links every copy of a node and its interfaces to the original, by link-map or link-prefix', () => {
            const node = (id: string, extra = {}) => ({ 'unique-id': id, 'node-type': 'system', name: id, description: '', ...extra });
            const context = {
                nodes: [node('cluster-a'), node('cluster-b'), node('ns'), node('svc', { interfaces: [{ 'unique-id': 'http', port: 80 }] })],
                relationships: [
                    { 'unique-id': 'd1', 'relationship-type': { 'deployed-in': { container: 'cluster-a', nodes: ['ns'] } } },
                    { 'unique-id': 'd2', 'relationship-type': { 'deployed-in': { container: 'cluster-b', nodes: ['ns'] } } },
                    { 'unique-id': 'd3', 'relationship-type': { 'deployed-in': { container: 'ns', nodes: ['svc'] } } },
                ],
            };
            const render = (linkMap: string) => handlebars.compile(
                `{{block-architecture this render-interfaces=true link-prefix="#" link-map='${linkMap}'}}`
            )(context);

            const mapped = render('{"ns":"/ns","svc":"/svc","svc__iface__http":"/http"}');
            for (const cluster of ['cluster-a', 'cluster-b']) {
                expect(mapped).toContain(`click ns__in__${cluster} "/ns" "Jump to ns"`);
                expect(mapped).toContain(`click svc__in__ns__in__${cluster} "/svc" "Jump to svc"`);
                expect(mapped).toContain(`click svc__in__ns__in__${cluster}__iface__http "/http" "Jump to ◻ http"`);
            }
            const prefixed = render('{}');
            expect(prefixed).toContain('click svc__in__ns__in__cluster-a__iface__http "#svc__iface__http" "Jump to ◻ http"');
        });

        it('renders click links from link-map when link-prefix is omitted', () => {
            const node = (id: string, extra = {}) => ({ 'unique-id': id, 'node-type': 'system', name: id, description: '', ...extra });
            const context = {
                nodes: [
                    node('cluster'),
                    node('svc', { interfaces: [{ 'unique-id': 'http', port: 80 }] }),
                    node('loose'),
                ],
                relationships: [
                    { 'unique-id': 'd1', 'relationship-type': { 'deployed-in': { container: 'cluster', nodes: ['svc'] } } },
                ],
            };
            const linkMap = JSON.stringify({
                svc: '/docs/svc',
                svc__iface__http: '/docs/http',
                loose: '/docs/loose',
            });
            const result = handlebars.compile(
                `{{block-architecture this render-interfaces=true link-map='${linkMap}'}}`
            )(context);

            expect(result).toContain('click svc "/docs/svc" "Jump to svc"');
            expect(result).toContain('click svc__iface__http "/docs/http" "Jump to ◻ http"');
            expect(result).toContain('click loose "/docs/loose" "Jump to loose"');
            expect(result).not.toContain('click cluster ');
        });

        it('renders basic architecture structures (empty, single system, multiple systems)', () => {
            const { context, template, expected } = fixtures.loadFixture('block-architecture-widget', 'basic-structures');
            const compiled = handlebars.compile(template);
            const result = compiled(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        // Interface rendering variations - consolidated from interfaces-off, interfaces-on-both, interfaces-on-one-side
        it('handles all interface rendering variations in one comprehensive test', () => {
            const { context, template, expected } = fixtures.loadFixture('block-architecture-widget', 'interface-variations');
            const compiled = handlebars.compile(template);
            const result = compiled(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        // Complex real-world scenarios - keep these as they demonstrate practical use cases
        it('renders enterprise bank trading system with mixed communication patterns', () => {
            const { context, template, expected } = fixtures.loadFixture('block-architecture-widget', 'enterprise-bank-trading');
            const compiled = handlebars.compile(template);
            const result = compiled(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('renders enterprise bank with clickable navigation pattern and progressive detail levels', () => {
            const { context, template, expected } = fixtures.loadFixture('block-architecture-widget', 'enterprise-bank-navigation');
            const compiled = handlebars.compile(template);
            const result = compiled(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('renders a nested architecture with nested relationships', () => {
            const { context, template, expected } = fixtures.loadFixture('block-architecture-widget', 'nested-architecture');
            const compiled = handlebars.compile(template);
            const result = compiled(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('renders large topology with many nodes and connections efficiently', () => {
            const { context, template, expected } = fixtures.loadFixture('block-architecture-widget', 'large-topology');
            const compiled = handlebars.compile(template);
            const result = compiled(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('applies domain interaction diagram', () => {
            const { context, template, expected } = fixtures.loadFixture('block-architecture-widget', 'domain-interaction');
            const compiled = handlebars.compile(template);
            const result = compiled(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        // New focus flows test - demonstrates flow-based filtering
        it('filters architecture based on specific flows', () => {
            const { context, template, expected } = fixtures.loadFixture('block-architecture-widget', 'focus-flows');
            const compiled = handlebars.compile(template);
            const result = compiled(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('filters architecture based on interface matching by unique-id and properties', () => {
            const { context, template, expected } = fixtures.loadFixture('block-architecture-widget', 'focus-interfaces');
            const compiled = handlebars.compile(template);
            const result = compiled(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('renders only related interfaces when render-interfaces=related', () => {
            const { context, template, expected } = fixtures.loadFixture('block-architecture-widget', 'render-interfaces-related');
            const compiled = handlebars.compile(template);
            const result = compiled(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('filters architecture based on control matching by ID and properties', () => {
            const { context, template, expected } = fixtures.loadFixture('block-architecture-widget', 'focus-controls');
            const compiled = handlebars.compile(template);
            const result = compiled(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('filters architecture based on node focusing with comprehensive scenarios', () => {
            const { context, template, expected } = fixtures.loadFixture('block-architecture-widget', 'focus-nodes');
            const compiled = handlebars.compile(template);
            const result = compiled(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('filters architecture based on relationship focusing by unique-id', () => {
            const { context, template, expected } = fixtures.loadFixture('block-architecture-widget', 'focus-relationships');
            const compiled = handlebars.compile(template);
            const result = compiled(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('collapses multiple relationships between same source and destination into single edges', () => {
            const { context, template, expected } = fixtures.loadFixture('block-architecture-widget', 'collapse-relationships');
            const compiled = handlebars.compile(template);
            const result = compiled(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('renders nodes with type-specific shapes and colors when render-node-type-shapes option is enabled', () => {
            const { context, template, expected } = fixtures.loadFixture('block-architecture-widget', 'node-type-shapes');
            const compiled = handlebars.compile(template);
            const result = compiled(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('renders with light theme (default) using preset color palette', () => {
            const { context, template, expected } = fixtures.loadFixture('block-architecture-widget', 'theme-light');
            const compiled = handlebars.compile(template);
            const result = compiled(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('renders with dark theme using dark mode optimized color palette', () => {
            const { context, template, expected } = fixtures.loadFixture('block-architecture-widget', 'theme-dark');
            const compiled = handlebars.compile(template);
            const result = compiled(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('renders with high-contrast-dark theme using accessibility-focused color palette', () => {
            const { context, template, expected } = fixtures.loadFixture('block-architecture-widget', 'theme-high-contrast');
            const compiled = handlebars.compile(template);
            const result = compiled(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('renders with custom theme colors overriding preset theme properties', () => {
            const { context, template, expected } = fixtures.loadFixture('block-architecture-widget', 'theme-custom');
            const compiled = handlebars.compile(template);
            const result = compiled(context);
            expectToBeSameIgnoringLineEndings(result, expected);
        });

        it('renders node names, containers, and relationship labels containing special characters without entity-encoding them', () => {
            const context = {
                nodes: [
                    { 'unique-id': 'sys', 'node-type': 'system', name: 'Core "Alpha" (Platform) #123; v1', description: 'Container' },
                    { 'unique-id': 'ui', 'node-type': 'service', name: '`UI` [Web]', description: 'User Interface' },
                    { 'unique-id': 'user', 'node-type': 'actor', name: 'User (Human)', description: 'A user' },
                ],
                relationships: [
                    {
                        'unique-id': 'c1',
                        'relationship-type': {
                            'composed-of': { container: 'sys', nodes: ['ui'] },
                        },
                    },
                    {
                        'unique-id': 'r1',
                        'relationship-type': {
                            connects: { source: { node: 'user' }, destination: { node: 'ui' } },
                        },
                        description: 'test "quoted" relationship (with brackets)',
                    },
                ],
                metadata: {},
                controls: {},
                flows: [],
                adrs: [],
            };
            const template = '{{block-architecture this}}\n{{block-architecture this render-node-type-shapes=true}}\n{{related-nodes this node-id="user"}}';
            const compiled = handlebars.compile(template);
            const result = compiled(context);
            expect(result).toContain('subgraph sys["Core \'Alpha\' (Platform) #\u200B123; v1"]');
            expect(result).toContain('ui["\u200B`UI` [Web]"]:::node');
            expect(result).toContain('user["User (Human)"]:::node');
            expect(result).toContain('user(["👤 User (Human)"]):::actor');
            expect(result).toContain('|"test \'quoted\' relationship (with brackets)"|');
            expect(result).toContain('user["User (Human)"]:::highlight;');
            expect(result).toContain('user["User (Human)"] -- Connects --> ui["\u200B`UI` [Web]"];');
            expect(result).not.toContain('#40;');
            expect(result).not.toContain('#41;');
            expect(result).not.toContain('#91;');
            expect(result).not.toContain('#93;');
            expect(result).not.toContain('#quot;');
        });
    });
});
