// One entry for each demo. canvas.html reads `files`, and the player runs `setup` before Play and `run` after it.
// A step fails if the canvas does not reach the state that it expects.
{
const CALM = 'https://calm.finos.org/release/1.4/meta/calm.json';
const node = (id, type, name, more) => ({'unique-id': id, 'node-type': type, name, description: name, ...more});
const at = (id) => `.react-flow__node[data-id="${id}"]`;

window.DEMOS = {
    'first-nodes': {
        document: {$schema: CALM, nodes: [], relationships: []},
        async setup({collapsePanel}) {
            await collapsePanel();
        },
        async run({say, find, findText, click, dropOnCanvas, connect, type, fit, expect, model}) {
            const search = () => find('[placeholder="Search components..."]');
            say('Find a component, and drag it onto the canvas.');
            await type(search, 'actor');
            await dropOnCanvas(findText('[draggable="true"]', /^Actor$/), {x: 0.25, y: 0.2});
            await type(search, 'service');
            await dropOnCanvas(findText('[draggable="true"]', /^Service$/), {x: 0.65, y: 0.75});
            await expect(() => model().nodes.length === 2, 'two nodes');
            await click(fit());
            const [actor, service] = model().nodes.map((n) => at(n['unique-id']));
            say('Drag from one connection point to another.');
            await connect(find(`${actor} .react-flow__handle-bottom`), find(`${service} .react-flow__handle-top`));
            await expect(() => model().relationships.length === 1, 'a relationship');
            say('Select a node and give it a name.');
            await click(find('[title="Show properties panel"]'));
            await click(fit());
            await click(find(service));
            await type(() => find('input[value="Service"]'), 'Order Service');
            await expect(() => model().nodes[1].name === 'Order Service', 'the new name');
            await click(fit());
            say('Each step is now in the file.');
        },
    },

    containers: {
        document: {
            $schema: CALM,
            nodes: [
                node('payments-api', 'service', 'Payments API'),
                node('k8s-cluster', 'system', 'Kubernetes Cluster'),
            ],
            relationships: [],
            metadata: {_layout: {'payments-api': {x: 0, y: 220}, 'k8s-cluster': {x: 320, y: 0}}},
        },
        async setup({collapsePanel}) {
            await collapsePanel();
        },
        async run({say, find, drag, click, choose, fit, expect, model}) {
            const relationship = () => model().relationships?.[0]?.['relationship-type'];
            say('Drag the service onto the cluster.');
            await drag(find(at('payments-api')), find(at('k8s-cluster')));
            await expect(() => relationship()?.['deployed-in'], 'a deployed-in relationship');
            say('The cluster is now a container. The file has a deployed-in relationship.');
            await click(find('[title="Show properties panel"]'));
            await click(fit());
            await click(find(at('payments-api')));

            say('Change how the service belongs to the container.');
            await choose(() => find('option[value="composed-of"]').parentElement, 'composed-of');
            await expect(() => relationship()?.['composed-of'], 'a composed-of relationship');
            say('Tidy the diagram with Layout.');
            await click(find('[title="Top-to-bottom layout"]'));
            await click(fit());
            say('The relationship type is now composed-of.');
        },
    },

    patterns: {
        document: {$schema: CALM, nodes: [], relationships: []},
        patterns: [{
            id: 'web-shop',
            name: 'Web shop',
            description: 'A web client that calls a service',
            category: 'Examples',
            schema: {
                properties: {
                    nodes: {prefixItems: [
                        {properties: {'unique-id': {const: 'web'}, 'node-type': {const: 'webclient'}, name: {const: 'Web Shop'}, description: {const: 'The shop front'}}},
                        {properties: {'unique-id': {const: 'orders'}, 'node-type': {const: 'service'}, description: {const: 'Takes orders'}}},
                    ]},
                    relationships: {prefixItems: [
                        {properties: {'unique-id': {const: 'web-orders'}, 'relationship-type': {const: {connects: {source: {node: 'web'}, destination: {node: 'orders'}}}}}},
                    ]},
                },
            },
        }],
        async run({say, find, findText, click, type, fit, expect, model}) {
            say('Open the menu and select New from Pattern.');
            await click(find('[title="More actions"]'));
            await click(findText('button, [role="menuitem"]', /New from Pattern/));
            say('Choose a pattern.');
            await click(findText('button', /Web shop/));
            await expect(() => model().nodes.length === 2, 'the nodes of the pattern');
            await click(fit());
            say('The pattern leaves a placeholder for you to complete.');
            await click(find(at('orders')));
            await type(() => find('input[value="[[PLACEHOLDER]]"]'), 'Order Service');
            await expect(() => model().nodes[1].name === 'Order Service', 'the new name');
            say('Arrange it from left to right.');
            await click(find('[title="Left-to-right layout"]'));
            await click(fit());
            say('The architecture follows the pattern.');
        },
    },

    navigate: {
        document: {
            $schema: CALM,
            nodes: [
                node('customer', 'actor', 'Customer'),
                node('shop', 'system', 'Shop', {details: {'detailed-architecture': 'shop.architecture.json'}}),
                node('bank', 'system', 'Bank'),
            ],
            relationships: [
                {'unique-id': 'customer-shop', 'relationship-type': {interacts: {actor: 'customer', nodes: ['shop']}}},
                {'unique-id': 'shop-bank', 'relationship-type': {connects: {source: {node: 'shop'}, destination: {node: 'bank'}}}},
            ],
        },
        files: {
            'shop.architecture.json': {
                $schema: CALM,
                nodes: [node('web', 'webclient', 'Web Shop'), node('orders', 'service', 'Order Service')],
                relationships: [{'unique-id': 'web-orders', 'relationship-type': {connects: {source: {node: 'web'}, destination: {node: 'orders'}}}}],
            },
        },
        async run({say, find, findText, click, doubleClick, type, fit, expect, shows}) {
            say('Search the model.');
            await type(() => find('[aria-label="Search model"]'), 'bank');
            await click(findText('button', /^Bank$/));
            say('The canvas shows the node that you selected.');
            await type(() => find('[aria-label="Search model"]'), '');
            say('Double-click a node that has a detailed architecture.');
            await click(fit());
            await doubleClick(find(at('shop')));
            await expect(() => shows(at('orders')), 'the detailed architecture');
            await click(fit());
            say('Use the breadcrumbs to go back.');
            await click(findText('button', /^Root$/));
            await expect(() => shows(at('bank')), 'the first architecture');
            await click(fit());
        },
    },
};
}
