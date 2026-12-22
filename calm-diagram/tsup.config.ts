import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    packs: 'src/packs/index.ts',
    layout: 'src/layout/index.ts',
  },
  format: ['esm', 'cjs'],
  // tsup 8 adds baseUrl to the declaration build, which TypeScript 6 deprecates.
  dts: { compilerOptions: { ignoreDeprecations: '6.0' } },
  clean: true,
  external: ['@finos/calm-models', 'orthogonal-router'],
});
