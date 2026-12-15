// SPDX-FileCopyrightText: 2024 CalmStudio contributors - see NOTICE file
//
// SPDX-License-Identifier: Apache-2.0

import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    loader: 'src/loader.ts',
    remark: 'src/remark.ts',
  },
  format: ['esm', 'cjs'],
  // tsup 8 adds baseUrl to the declaration build, which TypeScript 6 deprecates.
  dts: { compilerOptions: { ignoreDeprecations: '6.0' } },
  clean: true,
  external: ['@finos/calm-diagram', 'react', 'react/jsx-runtime'],
  onSuccess: 'cp src/theme/CalmDiagram/styles.css dist/styles.css',
});
