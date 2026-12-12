import junitReportBuilder, { TestSuite } from 'junit-report-builder';
import { RulesetDefinition } from '@stoplight/spectral-core';
import { ValidationOutcome } from '../validation.output';
import validationRulesForPattern from '../../../spectral/rules-pattern.js';
import validationRulesForArchitecture from '../../../spectral/rules-architecture.js';
import validationRulesForTimeline from '../../../spectral/rules-timeline.js';
import type { OutputFormatter } from '../format-output.js';

export default function createJUnitReport(
    validationOutcome: ValidationOutcome,
    spectralRuleNames: string[]
): string {
    const builder = junitReportBuilder.newBuilder();

    const jsonSchemaSuite = createTestSuite(builder, 'JSON Schema Validation');
    const jsonSchemaValidationErrors = validationOutcome.jsonSchemaValidationOutputs
        .filter(item => item.severity === 'error');
    if (jsonSchemaValidationErrors.length <= 0) {
        createSucceedingTestCase(jsonSchemaSuite, 'JSON Schema Validation succeeded');
    } else {
        jsonSchemaValidationErrors.forEach(jsonSchemaError => {
            const testName = `${jsonSchemaError.message} at ${jsonSchemaError.schemaPath}`;
            createFailingTestCase(jsonSchemaSuite, testName);
        });
    }

    const spectralSuite = createTestSuite(builder, 'Spectral Suite');
    const spectralValidationOutput = validationOutcome.spectralSchemaValidationOutputs;
    if (spectralValidationOutput.length <= 0) {
        spectralRuleNames.forEach(ruleName => createSucceedingTestCase(spectralSuite,ruleName));
    } else {
        spectralRuleNames.forEach(ruleName => {
            if (spectralValidationOutput.filter(item => (item.code === ruleName) && item.severity === 'error').length > 0) {
                createFailingTestCase(spectralSuite, ruleName);
            } else {
                createSucceedingTestCase(spectralSuite, ruleName);
            }
        });
    }

    return builder.build();
}

function createTestSuite(builder: ReturnType<typeof junitReportBuilder.newBuilder>, testSuiteName: string): TestSuite {
    return builder
        .testSuite()
        .name(testSuiteName);
}

function createSucceedingTestCase(testSuite: TestSuite, testName: string){
    testSuite.testCase()
        .name(testName);
}

function createFailingTestCase(testSuite: TestSuite, testName: string){
    testSuite.testCase()
        .name(testName)
        .failure();
}

function getRuleNamesFromRuleset(ruleset: RulesetDefinition): string[] {
    return Object.keys((ruleset as { rules: Record<string, unknown> }).rules);
}

function extractSpectralRuleNames(): string[] {
    return [
        ...new Set([
            ...getRuleNamesFromRuleset(validationRulesForArchitecture),
            ...getRuleNamesFromRuleset(validationRulesForPattern),
            ...getRuleNamesFromRuleset(validationRulesForTimeline),
        ])
    ];
}

export const junitFormatter: OutputFormatter = (outcome) => createJUnitReport(outcome, extractSpectralRuleNames());
