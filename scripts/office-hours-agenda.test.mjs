import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { nextMeetingDate, run } from './office-hours-agenda.mjs';

const TEMPLATE = readFileSync(new URL('../.github/ISSUE_TEMPLATE/Office_Hours.md', import.meta.url), 'utf8');
const GOV = '/repos/finos/calm-governance';
const AAC = '/repos/finos/architecture-as-code';

const ENV = {
    TODAY: '2026-12-07',
    DRY_RUN: 'false',
    GITHUB_TOKEN: 'test-token',
    GITHUB_REPOSITORY: 'finos/architecture-as-code',
};

const noticeIssue = (number, login, createdAt, ends) => ({
    number,
    title: `Maintainer Removal (Inactivity): @${login}`,
    state: 'open',
    created_at: createdAt,
    labels: [{ name: 'maintainer-inactivity' }],
    body: `### Notice Period:\n\n**Issue Created:** ${createdAt.slice(0, 10)}\n\n**Notice Period Ends:** ${ends} (4 weeks)\n`,
    html_url: `https://github.com/finos/calm-governance/issues/${number}`,
});

const officeHours = (number, date, state, body, createdAt) => ({
    number,
    title: `Office Hours - ${date}`,
    state,
    created_at: createdAt,
    labels: [{ name: 'office-hours' }],
    author_association: 'CONTRIBUTOR',
    body,
    html_url: `https://github.com/finos/architecture-as-code/issues/${number}`,
});

// Monday 2026-12-07. Notice #31 is new. Notice #25 is already on the 2026-12-03 agenda.
// Issue #30 is a governance issue that is not a notice. Issue #32 has the notice title but not the label.
function world() {
    return {
        governanceIssues: [
            noticeIssue(31, 'quiet-d', '2026-12-01T09:00:00Z', '2026-12-29'),
            noticeIssue(25, 'old-e', '2026-11-28T09:00:00Z', '2026-12-26'),
            { ...noticeIssue(30, 'x', '2026-12-02T09:00:00Z', '2026-12-30'), title: 'New Maintainer Nomination: @someone', labels: [] },
            { ...noticeIssue(32, 'spoofed-f', '2026-12-03T09:00:00Z', '2026-12-31'), labels: [] },
        ],
        officeHours: [
            officeHours(3943, '2026-12-03', 'closed', '## Agenda\n\n- [x] finos/calm-governance#25 Maintainer removal notice\n', '2026-12-02T09:00:00Z'),
        ],
        workflow: { status: 200, body: { state: 'active', created_at: '2026-11-15T00:00:00Z' } },
        runs: { total_count: 1, workflow_runs: [{ created_at: '2026-12-01T09:00:00Z', conclusion: 'success' }] },
        typeRejected: false,
    };
}

function fakeGitHub(state) {
    const writes = [];
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

    async function fetchImpl(url, init = {}) {
        const { pathname } = new URL(url);
        const method = init.method ?? 'GET';
        const body = init.body ? JSON.parse(init.body) : undefined;

        if (method === 'GET') {
            if (pathname === `${GOV}/issues`) {
                const pages = state.governancePages ?? [state.governanceIssues];
                const page = Number(new URL(url).searchParams.get('page') ?? 1);
                const headers = {};
                if (page < pages.length) {
                    const next = new URL(url);
                    next.searchParams.set('page', String(page + 1));
                    headers.link = `<${next}>; rel="next"`;
                }
                return new Response(JSON.stringify(pages[page - 1]), { status: 200, headers: { 'content-type': 'application/json', ...headers } });
            }
            if (pathname === `${GOV}/actions/workflows/maintainer-activity-check.yml`) return json(state.workflow.body, state.workflow.status);
            if (pathname === `${GOV}/actions/workflows/maintainer-activity-check.yml/runs`) return json(state.runs);
            if (pathname === `${AAC}/issues`) return json(state.officeHours);
            return json({ message: `Unexpected GET ${pathname}` }, 500);
        }

        writes.push({ method, pathname, body });
        if (method === 'POST' && pathname === `${AAC}/issues`) {
            if (body.type && state.typeRejected) return json({ message: 'Validation Failed', errors: [{ field: 'type' }] }, 422);
            const number = 4000 + state.officeHours.length;
            const issue = officeHours(number, body.title.replace('Office Hours - ', ''), 'open', body.body, '2026-12-07T07:00:00Z');
            state.officeHours.unshift(issue);
            return json(issue, 201);
        }
        const patch = pathname.match(/^\/repos\/finos\/architecture-as-code\/issues\/(\d+)$/);
        if (method === 'PATCH' && patch) {
            const issue = state.officeHours.find((i) => i.number === Number(patch[1]));
            Object.assign(issue, body);
            return json(issue);
        }
        return json({ message: `Unexpected ${method} ${pathname}` }, 500);
    }

    return { fetchImpl, writes };
}

const runWith = (state, env = ENV) => {
    const github = fakeGitHub(state);
    return { github, result: run({ env, fetchImpl: github.fetchImpl, template: TEMPLATE }) };
};

describe('nextMeetingDate', () => {
    it('is the next Thursday', () => {
        assert.equal(nextMeetingDate('2026-12-07'), '2026-12-10');
    });

    it('is today on a Thursday, because the run is before the meeting', () => {
        assert.equal(nextMeetingDate('2026-12-10'), '2026-12-10');
    });

    it('crosses a month end', () => {
        assert.equal(nextMeetingDate('2026-12-25'), '2026-12-31');
    });
});

describe('run', () => {
    it('creates the next Office Hours from the template when it does not exist, with the new notice only', async () => {
        const state = world();
        const { github, result } = runWith(state);
        await result;

        assert.equal(github.writes.length, 1);
        const { body } = github.writes[0];
        assert.equal(body.title, 'Office Hours - 2026-12-10');
        assert.deepEqual(body.labels, ['office-hours']);
        assert.equal(body.type, 'Meeting');
        assert.match(body.body, /^Thu 10 Dec 2026 - 1030 EST \/ 1530 UK$/m);
        assert.match(body.body, /Join Zoom Meeting/);
        assert.doesNotMatch(body.body, /Item 1|_day-of-week_|^---$/m);
        assert.match(body.body, /^- \[ \] finos\/calm-governance#31 .*2026-12-29/m);
        assert.doesNotMatch(body.body, /calm-governance#(25|30|32)/);
        assert.doesNotMatch(body.body, /(?<![\w.])@/, 'mentions nobody');
    });

    it('adds the notice to the next Office Hours when a maintainer already opened it', async () => {
        const state = world();
        const existing = '## Agenda\n\n- [ ] #3954 Diagram layout\n';
        state.officeHours.unshift(officeHours(3990, '2026-12-10', 'open', existing, '2026-12-06T09:00:00Z'));
        const { github, result } = runWith(state);
        await result;

        assert.deepEqual(
            github.writes.map((w) => `${w.method} ${w.pathname}`),
            [`PATCH ${AAC}/issues/3990`],
        );
        const body = github.writes[0].body.body;
        assert.ok(body.startsWith(existing), 'keeps the agenda that is there');
        assert.match(body, /^- \[ \] finos\/calm-governance#31 /m);
    });

    it('adds a notice once when the Office Hours issue is older than the notice', async () => {
        const state = world();
        state.officeHours.unshift(officeHours(3990, '2026-12-10', 'open', '## Agenda\n', '2026-11-30T09:00:00Z'));
        await runWith(state).result;
        const { github, result } = runWith(state);
        await result;

        assert.deepEqual(github.writes, []);
        assert.equal(state.officeHours[0].body.match(/calm-governance#31 /g).length, 1);
    });

    it('reads every page of open governance issues', async () => {
        const state = world();
        const filler = Array.from({ length: 3 }, (_, i) => ({ ...noticeIssue(100 + i, 'x', '2026-12-02T09:00:00Z', '2026-12-30'), title: `Other ${i}`, labels: [] }));
        state.governancePages = [filler, state.governanceIssues];
        const { github, result } = runWith(state);
        await result;

        assert.match(github.writes[0].body.body, /calm-governance#31 /);
    });

    it('writes a one-digit day without a leading zero, as the existing Office Hours issues do', async () => {
        const state = world();
        const { github, result } = runWith(state, { ...ENV, TODAY: '2027-01-04' });
        await result;

        assert.equal(github.writes[0].body.title, 'Office Hours - 2027-01-07');
        assert.match(github.writes[0].body.body, /^Thu 7 Jan 2027 - 1030 EST \/ 1530 UK$/m);
    });

    it('uses the next week when this week has a closed Office Hours, for example a cancelled meeting', async () => {
        const state = world();
        state.officeHours.unshift(officeHours(3990, '2026-12-10', 'closed', 'Cancelled', '2026-12-06T09:00:00Z'));
        const { github, result } = runWith(state);
        await result;

        assert.equal(github.writes[0].body.title, 'Office Hours - 2026-12-17');
    });

    it('ignores an Office Hours issue from a person with no merged contribution', async () => {
        const state = world();
        const agenda = '## Agenda\n\n- [ ] finos/calm-governance#31 Maintainer removal notice\n';
        state.officeHours.unshift({ ...officeHours(3990, '2026-12-10', 'open', agenda, '2026-12-06T09:00:00Z'), author_association: 'NONE' });
        const { github, result } = runWith(state);
        await result;

        assert.deepEqual(github.writes.map((w) => w.method), ['POST']);
        assert.match(github.writes[0].body.body, /^- \[ \] finos\/calm-governance#31 /m);
    });

    it('adds a notice again when the meeting that had it on the agenda was cancelled', async () => {
        const state = world();
        const agenda = '## Agenda\n\n- [ ] finos/calm-governance#31 Maintainer removal notice\n';
        state.officeHours.unshift(officeHours(3990, '2026-12-10', 'closed', agenda, '2026-12-07T07:00:00Z'));
        const { github, result } = runWith(state, { ...ENV, TODAY: '2026-12-10' });
        await result;

        assert.equal(github.writes.length, 1);
        assert.equal(github.writes[0].body.title, 'Office Hours - 2026-12-17');
        assert.match(github.writes[0].body.body, /^- \[ \] finos\/calm-governance#31 /m);
    });

    it('creates the issue without a type when the repository has no Meeting type', async () => {
        const state = world();
        state.typeRejected = true;
        const { github, result } = runWith(state);
        await result;

        assert.deepEqual(
            github.writes.map((w) => w.body.type ?? null),
            ['Meeting', null],
        );
        assert.equal(state.officeHours[0].title, 'Office Hours - 2026-12-10');
    });

    it('writes nothing when it runs again', async () => {
        const state = world();
        await runWith(state).result;
        const { github, result } = runWith(state);
        await result;

        assert.deepEqual(github.writes, []);
    });

    it('writes nothing in a dry run, and dry run is the default', async () => {
        const state = world();
        const { DRY_RUN, ...env } = ENV;
        const { github, result } = runWith(state, env);
        const { summary } = await result;

        assert.deepEqual(github.writes, []);
        assert.match(summary, /calm-governance#31/);
    });

    it('writes nothing when there is no new notice and the check is running', async () => {
        const state = world();
        state.governanceIssues = state.governanceIssues.filter((i) => i.number !== 31);
        const { github, result } = runWith(state);
        await result;

        assert.deepEqual(github.writes, []);
    });

    it('adds a warning when the monthly check is disabled', async () => {
        const state = world();
        state.governanceIssues = [];
        state.workflow.body.state = 'disabled_inactivity';
        const { github, result } = runWith(state);
        await result;

        assert.equal(github.writes.length, 1);
        assert.match(github.writes[0].body.body, /^- \[ \] .*disabled_inactivity.*https:\/\/github\.com\/finos\/calm-governance\/actions\/workflows\/maintainer-activity-check\.yml/m);
    });

    it('adds a warning when the monthly check has not succeeded for 35 days', async () => {
        const state = world();
        state.governanceIssues = [];
        state.runs.workflow_runs[0].created_at = '2026-11-01T09:00:00Z';
        const { github, result } = runWith(state);
        await result;

        assert.match(github.writes[0].body.body, /2026-11-01/);
    });

    it('does not warn before the monthly check exists', async () => {
        const state = world();
        state.governanceIssues = [];
        state.workflow = { status: 404, body: { message: 'Not Found' } };
        const { github, result } = runWith(state);
        await result;

        assert.deepEqual(github.writes, []);
    });

    it('does not warn twice on the same agenda', async () => {
        const state = world();
        state.workflow.body.state = 'disabled_inactivity';
        await runWith(state).result;
        const { github, result } = runWith(state);
        await result;

        assert.deepEqual(github.writes, []);
    });
});
