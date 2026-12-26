// Stands in for the extension host. It answers only what the demos need.
const documents = {
    containers: {
        $schema: 'https://calm.finos.org/release/1.4/meta/calm.json',
        nodes: [
            {'unique-id': 'payments-api', 'node-type': 'service', name: 'Payments API', description: 'Takes payments'},
            {'unique-id': 'k8s-cluster', 'node-type': 'system', name: 'Kubernetes Cluster', description: 'Runs services'},
        ],
        relationships: [],
        metadata: {_layout: {'payments-api': {x: 0, y: 220}, 'k8s-cluster': {x: 320, y: 0}}},
    },
};

const name = location.hash.slice(1);
window.__INITIAL_CALM_JSON__ = JSON.stringify(documents[name], null, 2);
window.calmDocument = window.__INITIAL_CALM_JSON__;

window.acquireVsCodeApi = () => ({
    getState: () => undefined,
    setState: () => {},
    postMessage(message) {
        if (message.type === 'requestSchemas') {
            window.postMessage({type: 'schemasResult', requestId: message.requestId, localSchemas: []}, location.origin);
        }
        if (message.type === 'canvasChanged') {
            window.calmDocument = message.json;
            window.parent.postMessage({type: 'calmDocument'}, location.origin);
        }
    },
});
