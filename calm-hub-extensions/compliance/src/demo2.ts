import { declarationRuleFile, runDemo } from './demo-report.js';
import { loadThreatModelReport } from './threat-model.js';

runDemo(declarationRuleFile, 'Control declarations and CCC mappings', loadThreatModelReport).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
});
