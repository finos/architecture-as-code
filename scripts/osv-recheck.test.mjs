import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./osv-recheck.sh', import.meta.url));
const RUNS = 'repos/finos/architecture-as-code/actions/runs';

let root;
let env;

// The stub gh answers each API path with a JSON fixture and applies the script's --jq
// filter with jq, so the filters are tested on the shape of the real API responses.
// A fixture file with a ".1" suffix replaces the first one after the first read.
beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'osv-recheck-'));
    const bin = join(root, 'bin');
    mkdirSync(join(root, 'api'), { recursive: true });
    mkdirSync(bin);
    writeFileSync(
        join(bin, 'gh'),
        [
            '#!/usr/bin/env bash',
            'shift',
            'filter=.; path=""',
            'while [ $# -gt 0 ]; do case "$1" in',
            '  --jq) filter="$2"; shift 2 ;;',
            '  -X) post=1; shift 2 ;;',
            '  --*) shift ;;',
            '  *) path="$1"; shift ;;',
            'esac; done',
            'if [ -n "$post" ]; then echo "$path" >> "$API/reruns.log"; [ ! -e "$API/refuse-${path//\\//_}" ]; exit; fi',
            'file="$API/$(printf %s "$path" | tr "/?&=<" "_____")"',
            'if [ -e "$file.read" ] && [ -e "$file.1" ]; then file="$file.1"; fi',
            'touch "$file.read"',
            '[ -e "$file" ] || file=/dev/null',
            'jq -r "$filter" "$file"',
            '',
        ].join('\n')
    );
    chmodSync(join(bin, 'gh'), 0o755);
    env = {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        API: join(root, 'api'),
        GITHUB_REPOSITORY: 'finos/architecture-as-code',
        GITHUB_STEP_SUMMARY: join(root, 'summary.md'),
        POLL_SECONDS: '0',
        WAIT_SECONDS: '5',
    };
    fixture(`${RUNS}/100`, { id: 100, created_at: '2026-12-01T12:00:00Z' });
});

afterEach(() => {
    rmSync(root, { recursive: true, force: true });
});

function fixture(path, body, suffix = '') {
    writeFileSync(join(env.API, path.replace(/[/?&=<]/g, '_') + suffix), JSON.stringify(body));
}

const history = (event) => `repos/finos/architecture-as-code/actions/workflows/osv-scanner.yml/runs?branch=main&event=${event}&status=completed&created=<2026-12-01T12:00:00Z&per_page=1`;
const checks = (sha) => `repos/finos/architecture-as-code/actions/workflows/osv-scanner.yml/runs?event=pull_request&head_sha=${sha}&per_page=1`;
const run = (id, status, conclusion) => ({ workflow_runs: [{ id, status, conclusion }] });

function openPullRequests(...prs) {
    fixture('repos/finos/architecture-as-code/pulls?state=open&base=main&per_page=100', prs.map(([number, sha]) => ({ number, head: { sha } })));
}

// The previous push failed, and a later scheduled run is older still, so the push decides.
function mainWasFailing() {
    fixture(history('push'), { workflow_runs: [{ created_at: '2026-12-01T11:00:00Z', conclusion: 'failure' }] });
    fixture(history('schedule'), { workflow_runs: [{ created_at: '2026-12-01T08:00:00Z', conclusion: 'success' }] });
    fixture(history('workflow_dispatch'), { workflow_runs: [] });
}

const sweep = () => spawnSync('bash', [SCRIPT, '100'], { encoding: 'utf8', env });
const reruns = () => (existsSync(join(env.API, 'reruns.log')) ? readFileSync(join(env.API, 'reruns.log'), 'utf8').trim().split('\n') : []);

describe('osv-recheck.sh', () => {
    it('re-runs only the failed checks of open pull requests when main passes after a failure', () => {
        mainWasFailing();
        openPullRequests([11, 'failed'], [12, 'passed'], [13, 'none'], [14, 'refused']);
        fixture(checks('failed'), run(201, 'completed', 'failure'));
        fixture(checks('passed'), run(202, 'completed', 'success'));
        fixture(checks('none'), { workflow_runs: [] });
        fixture(checks('refused'), run(204, 'completed', 'failure'));
        writeFileSync(join(env.API, `refuse-${RUNS.replaceAll('/', '_')}_204_rerun-failed-jobs`), '');

        const result = sweep();

        assert.equal(result.status, 0, result.stderr);
        assert.deepEqual(reruns(), [`${RUNS}/201/rerun-failed-jobs`, `${RUNS}/204/rerun-failed-jobs`]);
        assert.match(result.stdout, /::warning::Could not re-run the osv-scanner check of #14 \(run 204\)\./);
    });

    it('waits for a check that is still running and re-runs it if it fails', () => {
        mainWasFailing();
        openPullRequests([11, 'running'], [12, 'superseded']);
        fixture(checks('running'), run(301, 'in_progress', null));
        fixture(checks('running'), run(301, 'completed', 'failure'), '.1');
        // A newer run of the same commit started after the fix, so the old one does not count.
        fixture(checks('superseded'), run(302, 'queued', null));
        fixture(checks('superseded'), run(303, 'completed', 'failure'), '.1');

        const result = sweep();

        assert.equal(result.status, 0, result.stderr);
        assert.deepEqual(reruns(), [`${RUNS}/301/rerun-failed-jobs`]);
    });

    it('does nothing when the latest earlier run on main passed', () => {
        fixture(history('push'), { workflow_runs: [{ created_at: '2026-12-01T09:00:00Z', conclusion: 'failure' }] });
        fixture(history('schedule'), { workflow_runs: [{ created_at: '2026-12-01T11:00:00Z', conclusion: 'success' }] });
        fixture(history('workflow_dispatch'), { workflow_runs: [] });
        openPullRequests([11, 'failed']);
        fixture(checks('failed'), run(201, 'completed', 'failure'));

        const result = sweep();

        assert.equal(result.status, 0, result.stderr);
        assert.deepEqual(reruns(), []);
        assert.match(result.stdout, /did not fail \(success\)/);
    });
});
