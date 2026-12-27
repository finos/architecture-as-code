// Plays each demo in a browser, and fails if a step no longer works. Run build.mjs first.
import {createReadStream, existsSync} from 'node:fs';
import {createServer} from 'node:http';
import {extname, join, normalize} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

const root = fileURLToPath(new URL('../static/canvas-demo/', import.meta.url));
const types = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css'};
const server = createServer((request, response) => {
    const file = join(root, normalize(new URL(request.url, 'http://localhost').pathname));
    if (!existsSync(file) || !types[extname(file)]) return response.writeHead(404).end();
    response.writeHead(200, {'content-type': `${types[extname(file)]}; charset=utf-8`});
    createReadStream(file).pipe(response);
}).listen(0, '127.0.0.1');

const browser = await chromium.launch();
const list = await browser.newPage();
await list.goto(`http://127.0.0.1:${server.address().port}/player.html`);
const demos = await list.evaluate(() => Object.keys(window.DEMOS));
await list.close();

let failed = demos.length === 0;
for (const demo of demos) {
    const page = await browser.newPage({viewport: {width: 1200, height: 660}});
    const errors = [];
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/player.html#${demo}`);
    // Twice, because Play again loads the canvas a second time.
    let state = 'done';
    for (let run = 0; run < 2 && state === 'done'; run++) {
        await page.click('#play');
        await page.waitForFunction(() => ['done', 'failed'].includes(document.body.dataset.state), null, {timeout: 60000});
        state = await page.evaluate(() => document.body.dataset.state);
    }
    console.log(`${demo}: ${state}`);
    errors.forEach((error) => console.log(`  ${error}`));
    if (process.env.SCREENSHOT_DIR) await page.screenshot({path: join(process.env.SCREENSHOT_DIR, `${demo}.png`)});
    failed ||= state !== 'done';
    await page.close();
}
await browser.close();
server.close();
process.exit(failed ? 1 : 0);
