import { runDemo } from './demo-report.js';
import { validateFrameworkMappings } from './framework-mappings.js';

runDemo('4017-ccc-alternative-mapping-rules.yaml', 'Control declarations and CCC mappings', validateFrameworkMappings).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
});
