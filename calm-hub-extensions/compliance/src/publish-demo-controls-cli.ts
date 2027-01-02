import { publishDemoControls } from './publish-demo-controls.js';

function option(name: string, fallback?: string): string | undefined {
    const index = process.argv.indexOf(`--${name}`);
    return index >= 0 ? process.argv[index + 1] : fallback;
}

const hubUrl = option('hub-url');
if (!hubUrl) {
    console.error('Usage: publish-demo-controls --hub-url <url> [--domain <id>]. Set CALM_HUB_TOKEN if Hub needs a token.');
    process.exit(2);
}

const sandbox = new URL('../../../sandbox/compliance-hub-ready/', import.meta.url);
publishDemoControls({
    hubUrl,
    domain: option('domain', 'demo-common-cloud-controls')!,
    token: process.env.CALM_HUB_TOKEN,
    fixtures: new URL('../fixtures/', import.meta.url),
    outDir: sandbox
}).then(urlMap => {
    for (const [logical, real] of Object.entries(urlMap)) console.log(`${logical}\n  -> ${real}`);
    console.log(`Hub-ready architectures written to ${sandbox.pathname}`);
}).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
});
