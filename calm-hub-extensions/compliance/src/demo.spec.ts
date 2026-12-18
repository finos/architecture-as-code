import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

it('reports the checked-in sample from a different working directory', () => {
    const demo = fileURLToPath(new URL('../dist/demo.js', import.meta.url));
    const output = execFileSync(process.execPath, [demo], {
        cwd: fileURLToPath(new URL('../..', import.meta.url)), encoding: 'utf8'
    });
    expect(output).toContain('COMPLIANT (3)\n  customer-db · Node · CCC.Core.CN02.AR01 · restricted database encryption');
    expect(output).toContain('customer-api-to-audit-api\n    Relationship · CCC.Core.CN01.AR01');
    expect(output).toContain('/tls-required is false. Expected true.');
    expect(output).toContain('/minimum-tls-version is "1.2". Expected version 1.3 or higher.');
    expect(output).toContain('Configuration is external');
    expect(output).toContain('Evaluation    Control declarations and inline configuration');
    expect(output.indexOf('3 compliant')).toBeLessThan(output.indexOf('NON-COMPLIANT (4)'));
    expect(output).toContain('3 compliant · 4 non-compliant · 0 undetermined');
    expect(output.indexOf('COMPLIANT (3)')).toBeLessThan(output.indexOf('NON-COMPLIANT (4)'));
});

it('reports control mappings from a different working directory', () => {
    const demo = fileURLToPath(new URL('../dist/demo2.js', import.meta.url));
    const output = execFileSync(process.execPath, [demo], {
        cwd: fileURLToPath(new URL('../..', import.meta.url)), encoding: 'utf8'
    });
    expect(output).toContain('Evaluation    Control declarations and CCC mappings');
    expect(output).toContain('5 compliant · 2 non-compliant · 0 undetermined');
    expect(output.indexOf('COMPLIANT (5)')).toBeLessThan(output.indexOf('NON-COMPLIANT (2)'));
    expect(output).toContain('audit-api · Node · CCC.Core.CN04.AR01 · service administrative audit logging');
    const threatReport = output.slice(output.indexOf('THREAT MODEL'));
    expect(threatReport).toContain('Flow  Record audit event · flow-record-audit-event');
    expect(threatReport).toContain('customer-api-to-audit-api · CCC.Core.CN01.AR01');
    expect(threatReport).toContain('CALM requirement  https://controls.example.com/encryption-in-transit.requirement.json');
    expect(threatReport).toContain('Control declaration  Compliant\n      Configuration check  Non-compliant');
    expect(threatReport).toContain('/tls-required is false. Expected true.');
    expect(threatReport).toContain('/minimum-tls-version is "1.2". Expected version 1.3 or higher.');
    expect(threatReport).toContain('audit-db · CCC.Core.CN02.AR01');
    expect(threatReport).toContain('CALM requirement  https://controls.example.com/encryption-at-rest.requirement.json');
    expect(threatReport).toContain('Control declaration  Non-compliant\n      Configuration check  Not evaluated');
});
