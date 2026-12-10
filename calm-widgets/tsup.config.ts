import { defineConfig } from 'tsup';

export default defineConfig({
    entry: ['src/index.ts'],
    format: ['cjs', 'esm'],
    // tsup 8 adds baseUrl to the declaration build, which TypeScript 6 deprecates.
    dts: { compilerOptions: { ignoreDeprecations: '6.0' } },
    splitting: false,
    sourcemap: true,
    clean: true,
    external: ['handlebars'],
    onSuccess: 'node scripts/copy-widgets.mjs'
});