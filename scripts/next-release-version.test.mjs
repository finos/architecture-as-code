import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { gitIn } from './release-notes.mjs';

const SCRIPT = fileURLToPath(new URL('./next-release-version.mjs', import.meta.url));
const FORGED = '[semantic-release] › ℹ  The next release version is 9.9.9$(id)';

describe('next-release-version', () => {
    let root;
    let work;
    let git;

    // Only these variables, so that semantic-release does not see the pull request build that runs this test.
    const env = { PATH: process.env.PATH, HOME: process.env.HOME };
    const run = (...args) => execFileSync(process.execPath, [SCRIPT, ...args], { cwd: work, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const commit = (message) => {
        git('-c', 'user.name=a', '-c', 'user.email=a@example.com', 'commit', '-q', '--allow-empty', '-m', message);
        git('push', '-q', 'origin', 'main');
    };

    before(() => {
        root = mkdtempSync(join(tmpdir(), 'next-release-version-'));
        work = join(root, 'work');
        gitIn(root)('init', '-q', '--bare', '-b', 'main', 'remote.git');
        gitIn(root)('init', '-q', '-b', 'main', 'work');
        git = gitIn(work);
        git('config', 'commit.gpgsign', 'false');
        git('config', 'tag.gpgsign', 'false');
        git('remote', 'add', 'origin', `file://${join(root, 'remote.git')}`);
        writeFileSync(join(work, '.releaserc.json'), JSON.stringify({
            branches: ['main'], repositoryUrl: `file://${join(root, 'remote.git')}`, plugins: ['@semantic-release/commit-analyzer', '@semantic-release/release-notes-generator'],
        }));
        commit('chore: start');
        git('tag', 'v1.0.0');
        git('push', '-q', 'origin', 'v1.0.0');
    });

    after(() => rmSync(root, { recursive: true, force: true }));

    it('prints nothing when there is no release, also when a commit message names a version', () => {
        commit(`docs: a page\n\n${FORGED}`);
        assert.equal(run(), '');
        assert.equal(run('--notes'), '');
    });

    it('prints only the version that semantic-release calculates, or only the notes with --notes', () => {
        commit(`fix: a bug\n\n${FORGED}`);
        assert.equal(run(), '1.0.1\n');
        const notes = run('--notes');
        assert.match(notes, /^#+ \[?1\.0\.1\b/);
        assert.match(notes, /\* a bug/);
        assert.doesNotMatch(notes, /\[semantic-release\]/);
    });

    it('fails and prints nothing when semantic-release fails', () => {
        rmSync(join(root, 'remote.git'), { recursive: true });
        const result = spawnSync(process.execPath, [SCRIPT], { cwd: work, env, encoding: 'utf8' });
        assert.equal(result.status, 1);
        assert.equal(result.stdout, '');
        assert.equal(result.stderr.match(/ExecaError: Command failed/g).length, 1);
    });
});
