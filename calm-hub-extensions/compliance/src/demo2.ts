import { runDemo } from './demo-report.js';
import { loadThreatModelReport } from './threat-model.js';

runDemo('4017-ccc-alternative-mapping-rules.yaml', 'Control declarations and CCC mappings', loadThreatModelReport).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
});
