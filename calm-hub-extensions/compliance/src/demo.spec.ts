import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

it('reports the checked-in sample from a different working directory', () => {
    const demo = fileURLToPath(new URL('../dist/demo.js', import.meta.url));
    const output = execFileSync(process.execPath, [demo], {
        cwd: fileURLToPath(new URL('../..', import.meta.url)), encoding: 'utf8'
    });
    expect(output).toContain('node customer-db | CCC.Core.CN02.AR01 | restricted-database-encryption | Compliant');
    expect(output).toContain('relationship customer-api-to-audit-api | CCC.Core.CN01.AR01');
    expect(output).toContain('/tls-required is false. Expected true.');
    expect(output).toContain('/minimum-tls-version is "1.2". Expected version 1.3 or higher.');
    expect(output).toContain('Configuration is external');
    expect(output).toContain('3 compliant, 4 non-compliant, 0 undetermined');
});

it('reports control mappings from a different working directory', () => {
    const demo = fileURLToPath(new URL('../dist/demo2.js', import.meta.url));
    const output = execFileSync(process.execPath, [demo], {
        cwd: fileURLToPath(new URL('../..', import.meta.url)), encoding: 'utf8'
    });
    expect(output).toContain('5 compliant, 2 non-compliant, 0 undetermined');
    expect(output).toContain('node audit-api | CCC.Core.CN04.AR01 | service-administrative-audit-logging | Compliant');
});
