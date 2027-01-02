import { defineConfig } from 'tsup';

export default defineConfig({
    entry: { sidecar: 'src/main.ts' },
    format: ['esm'],
    platform: 'node',
    target: 'node22',
    noExternal: ['ajv', 'js-yaml', '@finos/calm-schema'],
    shims: true,
});
