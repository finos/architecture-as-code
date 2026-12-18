import { configurationRuleFile, runDemo } from './demo-report.js';

runDemo(configurationRuleFile, 'Control declarations and inline configuration').catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
});
