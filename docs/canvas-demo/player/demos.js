// Each demo is a list of steps. A step fails if the canvas does not reach the state that it expects.
window.DEMOS = {
    containers: async ({say, find, drag, click, choose, expect, relationship}) => {
        const api = '.react-flow__node[data-id="payments-api"]';
        const cluster = '.react-flow__node[data-id="k8s-cluster"]';

        say('Drag the service onto the cluster.');
        await drag(find(api), find(cluster));
        await expect(() => relationship()?.['deployed-in'], 'a deployed-in relationship');
        say('The cluster is now a container. The file has a deployed-in relationship.');
        await click(find('[title="Show properties panel"]'));
        await click(find('.react-flow__controls-fitview'));
        await click(find(api));

        say('Change how the service belongs to the container.');
        await choose(() => find('option[value="composed-of"]').parentElement, 'composed-of');
        await expect(() => relationship()?.['composed-of'], 'a composed-of relationship');
        say('Tidy the diagram with Layout.');
        await click(find('[title="Top-to-bottom layout"]'));
        await click(find('.react-flow__controls-fitview'));
        say('The relationship type is now composed-of.');
    },
};
