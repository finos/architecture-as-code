import { execSync } from 'child_process';
import path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { execa, type ResultPromise } from 'execa';

export interface CliInstall {
    tempDir: string;
    run(args: string[], opts?: { cwd?: string; env?: NodeJS.ProcessEnv; reject?: boolean }): ResultPromise;
    cleanup(): void;
}

/**
 * Packs the CLI package at `repoRoot` (cli/) via `npm pack`, installs the tarball into a fresh
 * temp dir, and returns a runner bound to the installed `calm` binary. Requires the CLI to
 * already be built (`npm run build:cli`) - `npm pack` reads package.json's `files: ["dist/"]`.
 */
export function installPackedCli(repoRoot: string, prefix: string): CliInstall {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));

    // `npm run` puts node_modules/.bin first on PATH, and the npm there is the one semantic-release
    // installs. Its bundled tar has open advisories, so pack and install with the toolchain npm.
    const pathKey = Object.keys(process.env).find(key => key.toUpperCase() === 'PATH') ?? 'PATH';
    const npmEnv = {
        ...process.env,
        [pathKey]: (process.env[pathKey] ?? '')
            .split(path.delimiter)
            .filter(dir => !/[\\/]node_modules[\\/]\.bin[\\/]?$/.test(dir))
            .join(path.delimiter),
    };

    // A failure partway through (e.g. a flaky npm install) would otherwise strand the temp dir and
    // a stray .tgz inside repoRoot, since the caller never receives a CliInstall to clean up.
    let sourceTarball: string | undefined;
    try {
        const tgzName = execSync('npm pack', { cwd: repoRoot, env: npmEnv }).toString().trim();
        sourceTarball = path.join(repoRoot, tgzName);
        const targetTarball = path.join(tempDir, tgzName);
        fs.copyFileSync(sourceTarball, targetTarball);
        fs.unlinkSync(sourceTarball);
        sourceTarball = undefined;

        execSync('npm init -y', { cwd: tempDir, stdio: 'inherit', env: npmEnv });
        // By default npm waits 5 minutes on a stalled registry request, and up to 60 s between tries,
        // longer than the callers' timeouts.
        execSync(`npm install ${targetTarball} --no-audit --fetch-timeout=30000 --fetch-retry-maxtimeout=10000`, {
            cwd: tempDir,
            stdio: 'inherit',
            env: npmEnv,
        });
    } catch (err) {
        if (sourceTarball && fs.existsSync(sourceTarball)) {
            fs.rmSync(sourceTarball, { force: true });
        }
        fs.rmSync(tempDir, { recursive: true, force: true });
        throw err;
    }

    const calmBin = path.join(tempDir, 'node_modules/.bin/calm');

    return {
        tempDir,
        run(args, opts) {
            const cp = execa(calmBin, args, {
                cwd: opts?.cwd ?? tempDir,
                env: { ...process.env, HOME: tempDir, CALM_ALLOWED_LINK_TARGETS: undefined, ...opts?.env },
                reject: opts?.reject,
            });
            cp.stdout?.pipe(process.stdout);
            cp.stderr?.pipe(process.stderr);
            return cp;
        },
        cleanup() {
            fs.rmSync(tempDir, { recursive: true, force: true });
        },
    };
}
