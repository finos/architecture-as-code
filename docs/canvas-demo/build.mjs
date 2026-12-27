// Builds the CALM Canvas webview from the extension source into static/canvas-demo.
import {cpSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {build} from 'vite';

const source = fileURLToPath(new URL('./player/', import.meta.url));
const out = fileURLToPath(new URL('../static/canvas-demo/', import.meta.url));

process.chdir(fileURLToPath(new URL('../../calm-plugins/vscode/', import.meta.url)));
await build({
    configFile: 'vite.webview.config.mts',
    logLevel: 'warn',
    build: {outDir: out, emptyOutDir: true, minify: true, sourcemap: false, chunkSizeWarningLimit: 2000},
});
cpSync(source, out, {recursive: true});
