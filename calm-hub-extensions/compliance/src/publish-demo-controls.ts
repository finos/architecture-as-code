import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { isRecord } from './rule-mapper.js';

export type PublishOptions = {
    hubUrl: string;
    domain: string;
    token?: string;
    remoteUser?: string;
    fixtures: URL;
    outDir: URL;
};

type ControlSummary = { id: string; name: string };

const values = (response: unknown): unknown[] =>
    isRecord(response) && Array.isArray(response.values) ? response.values : [];

function parseVersion(version: string): [number, number, number] {
    const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
    if (!match) throw new Error(`Unsupported version ${version}: expected major.minor.patch.`);
    return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareVersions(a: string, b: string): number {
    const [x, y] = [parseVersion(a), parseVersion(b)];
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

async function hub(options: PublishOptions, method: string, path: string, body?: unknown): Promise<unknown> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (options.token) headers.Authorization = `Bearer ${options.token}`;
    if (options.remoteUser) headers['Remote-User'] = options.remoteUser;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(`${options.hubUrl}/api/calm${path}`, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body)
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`${method} ${path} returned ${response.status}: ${text}`);
    return text ? JSON.parse(text) : undefined;
}

async function latestVersion(options: PublishOptions, controlId: string, base: string): Promise<string> {
    const entries = values(await hub(options, 'GET', base));
    const versions = entries.map(entry => (isRecord(entry) ? entry.version : entry))
        .filter((version): version is string => typeof version === 'string');
    if (versions.length === 0) throw new Error(`Control ${controlId} has no requirement versions.`);
    return versions.sort(compareVersions)[versions.length - 1];
}

function nextMinor(version: string): string {
    const [major, minor] = parseVersion(version);
    return `${major}.${minor + 1}.0`;
}

// Hub may add fields to a stored requirement, so every fixture key must match and extra keys are ignored.
function storedMatches(stored: unknown, fixture: Record<string, unknown>): boolean {
    return isRecord(stored) && Object.entries(fixture).every(([key, value]) => isDeepStrictEqual(stored[key], value));
}

/** Replaces only `requirement-url` values that equal a logical URL, so other text is never rewritten. */
function rewriteRequirementUrls(node: unknown, urlMap: Record<string, string>): unknown {
    if (Array.isArray(node)) return node.map(item => rewriteRequirementUrls(item, urlMap));
    if (!isRecord(node)) return node;
    return Object.fromEntries(Object.entries(node).map(([key, value]) => [
        key,
        key === 'requirement-url' && typeof value === 'string' && Object.hasOwn(urlMap, value)
            ? urlMap[value] : rewriteRequirementUrls(value, urlMap),
    ]));
}

/** Publishes the demo schemas and returns a map of each logical schema URL to its Hub URL. */
export async function publishDemoControls(input: Omit<PublishOptions, 'hubUrl'> & { hubUrl: string }): Promise<Record<string, string>> {
    const options = { ...input, hubUrl: input.hubUrl.replace(/\/$/, '') };
    const { domain, fixtures, outDir } = options;

    const domains = values(await hub(options, 'GET', '/domains'))
        .map(entry => (isRecord(entry) ? entry.name : entry));
    if (!domains.includes(domain)) await hub(options, 'POST', '/domains', { name: domain });

    const existing = values(await hub(options, 'GET', `/domains/${domain}/controls`))
        .filter((entry): entry is ControlSummary => isRecord(entry)
            && typeof entry.id === 'string' && typeof entry.name === 'string');

    const schemaDir = new URL('controls-req-framework/', fixtures);
    const urlMap: Record<string, string> = {};
    for (const file of (await readdir(schemaDir)).filter(name => name.endsWith('.json')).sort()) {
        const text = await readFile(new URL(file, schemaDir), 'utf8');
        const schema: unknown = JSON.parse(text);
        if (!isRecord(schema) || typeof schema.$id !== 'string'
            || typeof schema.title !== 'string' || typeof schema.description !== 'string') {
            throw new Error(`Invalid requirement schema ${file}.`);
        }
        let id = existing.find(control => control.name === schema.title)?.id;
        if (id === undefined) {
            const created = await hub(options, 'POST', `/domains/${domain}/controls`, {
                name: schema.title, description: schema.description, requirementJson: text
            });
            if (!isRecord(created) || typeof created.id !== 'string') {
                throw new Error(`Hub did not return an id for ${schema.title}.`);
            }
            id = created.id;
        }
        const base = `/domains/${domain}/controls/${id}/requirement/versions`;
        let version = await latestVersion(options, id, base);
        // A rerun after a fixture edit publishes a new version, so the saved architectures link the current schema.
        if (!storedMatches(await hub(options, 'GET', `${base}/${version}`), schema)) {
            version = nextMinor(version);
            await hub(options, 'POST', `${base}/${version}`, {
                name: schema.title, description: schema.description, requirementJson: text
            });
        }
        urlMap[schema.$id] = `${options.hubUrl}/api/calm/domains/${domain}/controls/${id}/requirement/versions/${version}`;
    }

    const architectureDir = new URL('architecture/', fixtures);
    await mkdir(outDir, { recursive: true });
    for (const file of (await readdir(architectureDir)).filter(name => name.endsWith('.json'))) {
        const architecture: unknown = JSON.parse(await readFile(new URL(file, architectureDir), 'utf8'));
        await writeFile(new URL(file, outDir), `${JSON.stringify(rewriteRequirementUrls(architecture, urlMap), null, 4)}\n`);
    }
    return urlMap;
}
