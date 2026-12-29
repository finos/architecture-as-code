#!/usr/bin/env node
// Adds each open maintainer removal notice in finos/calm-governance to the agenda of the next
// Office Hours, and creates that issue from the template when it does not exist. Warns on the
// agenda when the monthly maintainer activity check that raises the notices stops running.
// The agenda mentions nobody: only the notice itself tags the maintainer.
import { appendFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const API = 'https://api.github.com';
const NOTICE_LABEL = 'maintainer-inactivity';
const CHECK_WORKFLOW = 'maintainer-activity-check.yml';
const CHECK_STALE_DAYS = 35;
const MEETING_DAY = 4; // Thursday
const MEETING_TIME = '1030 EST / 1530 UK';
const SECTION = '### Maintainer activity check';
const HEALTH_MARKER = '<!-- maintainer-activity-check-health -->';
const NOTICE_DAYS = 28;

function addDays(day, days) {
    const date = new Date(`${day}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
}

export function nextMeetingDate(today) {
    const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
    return addDays(today, (MEETING_DAY - weekday + 7) % 7);
}

function meetingDateLine(day) {
    const date = new Date(`${day}T00:00:00Z`);
    const part = (options) => date.toLocaleDateString('en-GB', { timeZone: 'UTC', ...options });
    return `${part({ weekday: 'short' })} ${part({ day: 'numeric' })} ${part({ month: 'short' })} ${part({ year: 'numeric' })} - ${MEETING_TIME}`;
}

function createApi(token, fetchImpl) {
    async function request(method, path, body) {
        return fetchImpl(path.startsWith('https://') ? path : `${API}${path}`, {
            method,
            headers: {
                accept: 'application/vnd.github+json',
                authorization: `Bearer ${token}`,
                'x-github-api-version': '2022-11-28',
                ...(body ? { 'content-type': 'application/json' } : {}),
            },
            body: body ? JSON.stringify(body) : undefined,
        });
    }

    async function ok(method, path, body) {
        const response = await request(method, path, body);
        if (!response.ok) {
            const error = new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
            error.status = response.status;
            throw error;
        }
        return response;
    }

    const send = async (method, path, body) => (await ok(method, path, body)).json();

    return {
        get: (path) => send('GET', path),
        async paginate(path) {
            const items = [];
            let next = path;
            while (next) {
                const response = await ok('GET', next);
                items.push(...(await response.json()));
                next = response.headers.get('link')?.match(/<([^>]+)>;\s*rel="next"/)?.[1];
            }
            return items;
        },
        post: (path, body) => send('POST', path, body),
        patch: (path, body) => send('PATCH', path, body),
        async getOrNull(path) {
            const response = await request('GET', path);
            if (response.status === 404) return null;
            if (!response.ok) throw new Error(`GET ${path}: ${response.status} ${await response.text()}`);
            return response.json();
        },
    };
}

// Only users with triage access can add the label. Anybody can open an issue with the notice title.
const isNotice = (issue) => !issue.pull_request && issue.labels?.some((l) => (l.name ?? l) === NOTICE_LABEL);

// The issue template adds the office-hours label for anybody. GitHub gives the bot that creates these issues CONTRIBUTOR.
const TRUSTED_AUTHORS = ['OWNER', 'MEMBER', 'COLLABORATOR', 'CONTRIBUTOR'];
const isMeeting = (issue) => !issue.pull_request && TRUSTED_AUTHORS.includes(issue.author_association);

const mentions = (body, governanceRepo, number) =>
    new RegExp(`${governanceRepo.replace('/', '\\/')}(?:#|/issues/)${number}(?!\\d)`).test(body ?? '');

function noticeItem(notice, governanceRepo) {
    const ends = notice.body?.match(/\*\*Notice Period Ends:\*\*\s*(\d{4}-\d{2}-\d{2})/)?.[1] ?? addDays(notice.created_at.slice(0, 10), NOTICE_DAYS);
    return (
        `- [ ] ${governanceRepo}#${notice.number} Maintainer removal notice (inactivity). ` +
        `The notice period ends on ${ends}. After this meeting, a maintainer emails the maintainer that the notice names.`
    );
}

// Only a missing or failing check gives a warning. A failed read gives a note in the run
// summary, so that it does not stop the notices from going on the agenda.
async function checkHealth(api, governanceRepo, today) {
    const base = `/repos/${governanceRepo}/actions/workflows/${CHECK_WORKFLOW}`;
    const page = `https://github.com/${governanceRepo}/actions/workflows/${CHECK_WORKFLOW}`;
    try {
        const workflow = await api.getOrNull(base);
        if (!workflow) return {};
        if (workflow.state !== 'active') {
            return { warning: `The monthly maintainer activity check is ${workflow.state}, so it raises no removal notices. Enable it again: ${page}` };
        }
        const { workflow_runs: runs } = await api.get(`${base}/runs?event=schedule&status=success&per_page=1`);
        const since = (runs[0]?.created_at ?? workflow.created_at).slice(0, 10);
        if (since < addDays(today, -CHECK_STALE_DAYS)) {
            const what = runs[0] ? `has not run successfully since ${since}` : `has not run successfully since it was added on ${since}`;
            return { warning: `The monthly maintainer activity check ${what}. See ${page}` };
        }
        return {};
    } catch (error) {
        return { note: `Could not read the state of the maintainer activity check: ${error.message}` };
    }
}

function fromTemplate(template, day) {
    return template
        .replace(/^---\n[\s\S]*?\n---\n+/, '')
        .replace(/^_day-of-week_ DD MMM yyyy - .*$/m, meetingDateLine(day))
        .replace(/^- \[ \] Item \d+\n?/gm, '')
        .trimEnd();
}

function addToAgenda(body, items) {
    const lines = items.join('\n');
    const start = body.indexOf(SECTION);
    if (start === -1) return `${body.trimEnd()}\n\n${SECTION}\n\n${lines}\n`;
    const next = body.slice(start + SECTION.length).search(/\n#{1,3} /);
    const end = next === -1 ? body.length : start + SECTION.length + next;
    return `${body.slice(0, end).trimEnd()}\n${lines}\n${body.slice(end)}`;
}

async function createMeeting(api, repo, day, body) {
    const issue = { title: `Office Hours - ${day}`, body, labels: ['office-hours'] };
    try {
        return await api.post(`/repos/${repo}/issues`, { ...issue, type: 'Meeting' });
    } catch (error) {
        if (error.status !== 422) throw error;
        return api.post(`/repos/${repo}/issues`, issue);
    }
}

export async function run({ env, fetchImpl = fetch, template }) {
    const today = env.TODAY ?? new Date().toISOString().slice(0, 10);
    const dryRun = env.DRY_RUN !== 'false';
    const repo = env.GITHUB_REPOSITORY;
    const governanceRepo = env.GOVERNANCE_REPO ?? 'finos/calm-governance';
    const api = createApi(env.GITHUB_TOKEN, fetchImpl);

    const notices = (await api.paginate(`/repos/${governanceRepo}/issues?state=open&per_page=100`)).filter(isNotice);
    const meetings = (await api.get(`/repos/${repo}/issues?labels=office-hours&state=all&sort=created&direction=desc&per_page=100`)).filter(isMeeting);
    // A closed Office Hours on or after the next meeting date was cancelled, so its agenda was not discussed.
    const first = nextMeetingDate(today);
    const cancelled = (m) => m.state === 'closed' && (m.title.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? '') >= first;
    const pending = notices
        .filter((n) => !meetings.some((m) => !cancelled(m) && mentions(m.body, governanceRepo, n.number)))
        .toSorted((a, b) => a.number - b.number);
    const health = await checkHealth(api, governanceRepo, today);

    let day = first;
    const dated = (d) => meetings.find((m) => m.title.includes(d));
    while (dated(day)?.state === 'closed') day = addDays(day, 7);
    const meeting = dated(day);

    const items = pending.map((n) => noticeItem(n, governanceRepo));
    if (health.warning && !meeting?.body?.includes(HEALTH_MARKER)) items.push(`- [ ] ${health.warning} ${HEALTH_MARKER}`);

    const lines = [`## Office Hours agenda${dryRun ? ' (dry run: no changes)' : ''}`, ''];
    if (health.note) lines.push(`> ${health.note}`, '');
    if (items.length === 0) {
        lines.push('Nothing to add.');
        return { summary: lines.join('\n') };
    }
    lines.push(`${meeting ? `Add to #${meeting.number}` : `Create Office Hours - ${day} with`}:`, '', ...items);

    if (!dryRun) {
        if (meeting) {
            await api.patch(`/repos/${repo}/issues/${meeting.number}`, { body: addToAgenda(meeting.body ?? '', items) });
        } else {
            const created = await createMeeting(api, repo, day, addToAgenda(fromTemplate(template, day), items));
            lines.push('', `Created #${created.number}.`);
        }
    }
    return { summary: lines.join('\n') };
}

async function main() {
    const { summary } = await run({
        env: process.env,
        template: readFileSync(new URL('../.github/ISSUE_TEMPLATE/Office_Hours.md', import.meta.url), 'utf8'),
    });
    console.log(summary);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    main().catch((error) => {
        console.error(error.message);
        process.exitCode = 1;
    });
}
