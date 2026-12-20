import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        coverage: {
            provider: 'v8',
            reportsDirectory: '../../sandbox/compliance-coverage',
            include: ['src/**/*.ts'],
            exclude: ['src/**/*.spec.ts', 'src/demo.ts', 'src/demo2.ts', 'src/publish-demo-controls-cli.ts'],
            thresholds: { branches: 80, functions: 80, lines: 80, statements: 80 },
        },
    },
});
