// Takes the screenshots of CALM Canvas in VS Code that the docs pages show. They are not committed:
// docs CI makes them before the site build. Each shot fails if VS Code does not show what it should.
// Build the extension first. On a machine with no display, no X server is necessary.
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {downloadAndUnzipVSCode} from '@vscode/test-electron';
import {_electron} from 'playwright';

// A new version can change the images and the selectors here.
const VSCODE_VERSION = '1.121.0';
const extension = fileURLToPath(new URL('../../calm-plugins/vscode', import.meta.url));
const out = fileURLToPath(new URL('../static/img/calm-canvas/', import.meta.url));

const SETTINGS = {
    'workbench.colorTheme': 'Default Light Modern',
    'workbench.startupEditor': 'none',
    'workbench.secondarySideBar.defaultVisibility': 'hidden',
    'workbench.layoutControl.enabled': false,
    'workbench.tips.enabled': false,
    'chat.commandCenter.enabled': false,
    'chat.disableAIFeatures': true,
    'window.commandCenter': false,
    // VS Code would fetch `$schema` from the internet. The CALM checks do not use this.
    'json.validate.enable': false,
    'window.autoDetectColorScheme': false,
    'extensions.ignoreRecommendations': true,
    'update.mode': 'none',
    'telemetry.telemetryLevel': 'off',
};

const CALM = 'https://calm.finos.org/release/1.4/meta/calm.json';
const node = (id, type, name) => ({'unique-id': id, 'node-type': type, name, description: name});
const connects = (id, from, to) => ({'unique-id': id, 'relationship-type': {connects: {source: {node: from}, destination: {node: to}}}});
const shop = (more = []) => ({
    $schema: CALM,
    nodes: [node('customer', 'actor', 'Customer'), node('web', 'webclient', 'Web Shop'), node('orders', 'service', 'Order Service')],
    relationships: [
        {'unique-id': 'customer-web', 'relationship-type': {interacts: {actor: 'customer', nodes: ['web']}}},
        connects('web-orders', 'web', 'orders'),
        ...more,
    ],
});

// Stands in for CALM Hub, with the few routes that the extension reads.
function hubRoute(url) {
    const [, , , namespace, type, id, versions, version] = url.pathname.split('/').filter(Boolean);
    if (url.pathname === '/api/calm/auth/config') return {authEnabled: false};
    if (url.pathname === '/api/calm/namespaces') return {values: [{name: 'platform'}, {name: 'payments'}]};
    if (version) return {nodes: [node(id, 'database', 'Ledger Database')]};
    if (versions) return {values: ['8f3a2c1']};
    if (namespace === 'platform' && type === 'standards' && !id) return {values: [{id: 'ledger-db', uniqueId: 'ledger-db', name: 'Ledger Database'}]};
    return {values: []};
}
const hub = createServer((request, response) => {
    response.writeHead(200, {'content-type': 'application/json'});
    response.end(JSON.stringify(hubRoute(new URL(request.url, 'http://localhost'))));
});

const shots = [
    {
        name: 'open-canvas',
        architecture: shop(),
        async run({window}) {
            await window.getByRole('button', {name: /View in CALM Canvas/}).first().waitFor();
        },
    },
    {
        name: 'problems',
        architecture: shop([connects('orders-payments', 'orders', 'payments')]),
        async run({window, openCanvas}) {
            const canvas = await openCanvas();
            await canvas.getByTitle(/Open the Problems panel/).waitFor();
            await window.locator('[id="status.problems"]').click();
            await window.locator('.markers-panel').getByText(/unknown node "payments"/).first().waitFor();
            // The panel made the canvas shorter.
            await canvas.locator('.react-flow__controls-fitview').click();
        },
    },
    {
        name: 'calm-hub',
        architecture: shop(),
        hub: true,
        async run({window, openCanvas}) {
            const canvas = await openCanvas();
            await canvas.getByText('Ledger Database').waitFor();
            await window.locator('.statusbar-item', {hasText: 'CALM Hub'}).click();
            await window.locator('.quick-input-widget').getByText('Select Namespaces').waitFor();
        },
    },
];

async function shoot(executablePath, shot) {
    const temp = mkdtempSync(path.join(tmpdir(), 'calm-shots-'));
    const workspace = path.join(temp, 'shop');
    const file = path.join(workspace, 'shop.architecture.json');
    mkdirSync(path.join(temp, 'user', 'User'), {recursive: true});
    mkdirSync(workspace);
    writeFileSync(file, `${JSON.stringify(shot.architecture, null, 2)}\n`);
    const settings = {...SETTINGS, ...(shot.hub && {'calm.hub.url': `http://127.0.0.1:${hub.address().port}`})};
    writeFileSync(path.join(temp, 'user', 'User', 'settings.json'), JSON.stringify(settings));

    const env = {...process.env, DONT_PROMPT_WSL_INSTALL: '1'};
    delete env.ELECTRON_RUN_AS_NODE;
    // Do not pass the settings of a VS Code terminal to the new window.
    for (const key of Object.keys(env)) if (key.startsWith('VSCODE_')) delete env[key];

    const app = await _electron.launch({
        executablePath,
        env,
        args: [
            `--extensionDevelopmentPath=${extension}`,
            `--user-data-dir=${path.join(temp, 'user')}`,
            `--extensions-dir=${path.join(temp, 'extensions')}`,
            '--ozone-platform=headless',
            '--disable-workspace-trust',
            '--disable-updates',
            '--skip-welcome',
            '--skip-release-notes',
            '--no-sandbox',
            workspace,
            file,
        ],
    });
    let window;
    try {
        window = await app.firstWindow();
        await window.setViewportSize({width: 1500, height: 820});
        await window.locator('.monaco-workbench').waitFor();
        await window.getByRole('button', {name: /View in CALM Canvas/}).first().waitFor({timeout: 60000});
        await window.keyboard.press('Control+B');
        const openCanvas = async () => {
            await window.getByRole('button', {name: /View in CALM Canvas/}).first().click();
            const canvas = window.frameLocator('iframe.webview').frameLocator('#active-frame');
            await canvas.locator('.react-flow__node').first().waitFor({timeout: 30000});
            // Gives the diagram the room that the screenshot needs.
            await canvas.getByTitle('Collapse panel').click();
            await canvas.locator('.react-flow__controls-fitview').click();
            return canvas;
        };
        await shot.run({window, openCanvas});
        await window.waitForTimeout(1500);
        await window.screenshot({path: path.join(out, `${shot.name}.png`)});
    } catch (error) {
        // Shows what VS Code had on screen when the step failed.
        if (process.env.SCREENSHOT_DIR) await window?.screenshot({path: path.join(process.env.SCREENSHOT_DIR, `failed-${shot.name}.png`)});
        throw error;
    } finally {
        await app.close();
        rmSync(temp, {recursive: true, force: true});
    }
}

mkdirSync(out, {recursive: true});
await new Promise((resolve) => hub.listen(0, '127.0.0.1', resolve));
const executablePath = await downloadAndUnzipVSCode(VSCODE_VERSION);
let failed = false;
for (const shot of shots) {
    try {
        await shoot(executablePath, shot);
        console.log(`${shot.name}: done`);
    } catch (error) {
        failed = true;
        console.log(`${shot.name}: failed\n  ${error.message.split('\n').slice(0, 6).join('\n  ')}`);
    }
}
hub.close();
process.exit(failed ? 1 : 0);
