import { ValidationOutcome, ValidationOutput } from '../validation.output';
import createJUnitReport, { junitFormatter } from './junit-output';

const jsonSchemaValidationOutput: ValidationOutput[] = [
    new ValidationOutput(
        'json-schema',
        'error',
        'must be integer',
        '/path/to/node',
        '#/node'
    )
];

const spectralValidationOutput: ValidationOutput[] = [
    new ValidationOutput(
        'no-empty-properties',
        'error',
        'Must not contain string properties set to the empty string or numerical properties set to zero',
        '/relationships/0/relationship-type/connects/destination/interface'
    ),
    new ValidationOutput(
        'no-placeholder-properties-numerical',
        'warning',
        'Numerical placeholder (-1) detected in architecture.',
        '/nodes/0/interfaces/0/port'
    )
]; 

const ruleset = ['rules-number-1', 'rule-number-2', 'no-placeholder-properties-numerical', 'no-empty-properties'];

describe('createJUnitReport', () => {
    it('should create a report with only JSON Schema Validations errors', async () => {
        const validationOutcome: ValidationOutcome = new ValidationOutcome(jsonSchemaValidationOutput, [], true, true);
        const actual = createJUnitReport(validationOutcome, ruleset);

        const expected = `<?xml version="1.0" encoding="UTF-8"?>
        <testsuites tests="5" failures="1" errors="0" skipped="0">
          <testsuite name="JSON Schema Validation" tests="1" failures="1" errors="0" skipped="0">
            <testcase name="must be integer at #/node">
              <failure/>
            </testcase>
          </testsuite>
          <testsuite name="Spectral Suite" tests="4" failures="0" errors="0" skipped="0">
            <testcase name="rules-number-1"/>
            <testcase name="rule-number-2"/>
            <testcase name="no-placeholder-properties-numerical"/>
            <testcase name="no-empty-properties"/>
          </testsuite>
        </testsuites>`;

        expect(actual.replace(/\s/g, '')).toBe(expected.replace(/\s/g, ''));
    });

    it('should create a report with only Spectral issues', async () => {
        const validationOutcome: ValidationOutcome = new ValidationOutcome([], spectralValidationOutput, true, true);
        const actual = createJUnitReport(validationOutcome, ruleset);

        const expected = `<?xml version="1.0" encoding="UTF-8"?>
        <testsuites tests="5" failures="1" errors="0" skipped="0">
          <testsuite name="JSON Schema Validation" tests="1" failures="0" errors="0" skipped="0">
            <testcase name="JSON Schema Validation succeeded"/>
          </testsuite>
          <testsuite name="Spectral Suite" tests="4" failures="1" errors="0" skipped="0">
            <testcase name="rules-number-1"/>
            <testcase name="rule-number-2"/>
            <testcase name="no-placeholder-properties-numerical"/>
            <testcase name="no-empty-properties">
              <failure/>
            </testcase>
          </testsuite>
        </testsuites>`;
        expect(actual.replace(/\s/g, '')).toBe(expected.replace(/\s/g, ''));

    });

    it('should create a report with Spectral issues and JSON Schema errors', async () => {
        const validationOutcome: ValidationOutcome = new ValidationOutcome(jsonSchemaValidationOutput, spectralValidationOutput, true, true);
        const actual = createJUnitReport(validationOutcome, ruleset);

        const expected = `<?xml version="1.0" encoding="UTF-8"?>
        <testsuites tests="5" failures="2" errors="0" skipped="0">
          <testsuite name="JSON Schema Validation" tests="1" failures="1" errors="0" skipped="0">
            <testcase name="must be integer at #/node">
              <failure/>
            </testcase>
          </testsuite>
          <testsuite name="Spectral Suite" tests="4" failures="1" errors="0" skipped="0">
            <testcase name="rules-number-1"/>
            <testcase name="rule-number-2"/>
            <testcase name="no-placeholder-properties-numerical"/>
            <testcase name="no-empty-properties">
              <failure/>
            </testcase>
          </testsuite>
        </testsuites>`;
        expect(actual.replace(/\s/g, '')).toBe(expected.replace(/\s/g, ''));
    });

    it('should create a report with no Spectral issues and no JSON Schema errors', async () => {
        const validationOutcome: ValidationOutcome = new ValidationOutcome([], [], true, true);
        const actual = createJUnitReport(validationOutcome, ruleset);

        const expected = `<?xml version="1.0" encoding="UTF-8"?>
        <testsuites tests="5" failures="0" errors="0" skipped="0">
          <testsuite name="JSON Schema Validation" tests="1" failures="0" errors="0" skipped="0">
            <testcase name="JSON Schema Validation succeeded"/>
          </testsuite>
          <testsuite name="Spectral Suite" tests="4" failures="0" errors="0" skipped="0">
            <testcase name="rules-number-1"/>
            <testcase name="rule-number-2"/>
            <testcase name="no-placeholder-properties-numerical"/>
            <testcase name="no-empty-properties"/>
          </testsuite>
        </testsuites>`;

        expect(actual.replace(/\s/g, '')).toBe(expected.replace(/\s/g, ''));
    });

    it('should not mark warning-only JSON Schema outputs as failures', () => {
        const warningOutput = [
            new ValidationOutput(
                'control-legacy-naming',
                'warning',
                'Legacy control naming detected',
                '/controls/0',
                '#/controls'
            )
        ];
        const validationOutcome = new ValidationOutcome(warningOutput, [], false, true);
        const actual = createJUnitReport(validationOutcome, ruleset);

        expect(actual).toContain('<testsuite name="JSON Schema Validation" tests="1" failures="0" errors="0" skipped="0">');
        expect(actual).toContain('<testcase name="JSON Schema Validation succeeded"/>');
        expect(actual).not.toContain('<failure/>');
    });

    it('should report timeline Spectral errors as failures in junitFormatter', () => {
        const timelineError = [
            new ValidationOutput(
                'current-moment-must-reference-moment-in-timeline',
                'error',
                'Current-moment must reference a moment',
                '/current-moment'
            )
        ];
        const validationOutcome = new ValidationOutcome([], timelineError, true, false);
        const actual = junitFormatter(validationOutcome);

        expect(actual).toMatch(/<testsuite name="Spectral Suite"[^>]*failures="1"/);
        expect(actual).toMatch(/<testcase name="current-moment-must-reference-moment-in-timeline">\s*<failure\/>\s*<\/testcase>/);
    });

});
