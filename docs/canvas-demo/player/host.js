// Stands in for the extension host. It answers only what the demos need.
const demo = window.DEMOS[location.hash.slice(1)];
const text = (document) => JSON.stringify(document, null, 2);
window.__INITIAL_CALM_JSON__ = text(demo.document);
window.calmDocument = window.__INITIAL_CALM_JSON__;

const send = (message) => window.postMessage(message, location.origin);
// `opened` says that this is another file, so nothing in it is marked as added.
const shown = (json, opened = false) => {
    window.calmDocument = json;
    window.parent.postMessage({type: 'calmDocument', opened}, location.origin);
};

window.acquireVsCodeApi = () => ({
    getState: () => undefined,
    setState: () => {},
    postMessage(message) {
        if (message.type === 'ready') {
            send({type: 'patternsLoaded', patterns: demo.patterns ?? []});
        }
        if (message.type === 'requestSchemas') {
            send({type: 'schemasResult', requestId: message.requestId, localSchemas: []});
        }
        if (message.type === 'canvasChanged') {
            shown(message.json);
        }
        if (message.type === 'drillInto') {
            const json = text(demo.files[message.path]);
            send({type: 'drillResult', json, label: message.label, filePath: message.path, readonly: false});
            shown(json, true);
        }
        if (message.type === 'drillUp') {
            send({type: 'modelUpdated', json: window.__INITIAL_CALM_JSON__, source: 'file'});
            shown(window.__INITIAL_CALM_JSON__, true);
        }
    },
});
