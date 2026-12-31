import * as esbuild from 'esbuild';
import { inlineCalmSchemas } from './esbuild-calm-schemas.mjs';

const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');

const ctx = await esbuild.context({
  entryPoints: {
    extension: 'src/extension/extension.ts',
    // Runs in its own thread, so it needs its own file.
    'validation-worker': 'src/extension/services/validation-worker.ts',
  },
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node18',
  outdir: 'dist',
  external: ['vscode'],
  // jsonc-parser's UMD entry has requires that esbuild cannot follow.
  mainFields: ['module', 'main'],
  plugins: [inlineCalmSchemas],
  sourcemap: !production,
  minify: production,
  logLevel: 'info',
});

if (watch) {
  await ctx.watch();
  console.log('[esbuild] watching extension...');
} else {
  await ctx.rebuild();
  await ctx.dispose();
}
