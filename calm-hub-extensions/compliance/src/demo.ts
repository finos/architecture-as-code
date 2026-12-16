import { runDemo } from './demo-report.js';

runDemo('4017-ccc-mapping-rules.yaml', 'Control declarations and inline configuration').catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
});
