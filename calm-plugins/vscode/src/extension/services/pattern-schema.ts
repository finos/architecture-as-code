import * as fs from 'fs';
import * as path from 'path';
import { refuseNetworkPath } from '@finos/calm-shared/bundle';
import type { HubClient } from './hub-client';

/** The CLI allows the same remote host by default. */
const PUBLIC_HOST = 'calm.finos.org';
const FETCH_TIMEOUT_MS = 10000;

export interface PatternSources {
    /** The folder of the document that names the pattern. */
    baseDir: string;
    /** Folders besides `baseDir` that a pattern file can be in. */
    roots: string[];
    hub?: HubClient;
}

/**
 * The `$schema` of the pattern that a document's `$schema` names. The reference comes from the
 * document, so a file must be inside a known folder and a URL must be on a known host.
 */
export async function loadPatternSchema(ref: string, sources: PatternSources): Promise<string> {
    const pattern = await loadPattern(ref, sources);
    const schema = (pattern as { $schema?: unknown } | null)?.$schema;
    if (typeof schema !== 'string') throw new Error(`Pattern '${ref}' has no $schema`);
    return schema;
}

function loadPattern(ref: string, sources: PatternSources): Promise<unknown> {
    // Two characters or more, so that a Windows drive letter is not a scheme.
    const scheme = /^([a-z][a-z0-9+.-]+):/i.exec(ref)?.[1]?.toLowerCase();
    if (!scheme) return loadFile(ref, sources);

    const { hub } = sources;
    if (scheme === 'calm') {
        if (!hub) throw new Error(`Set the CALM Hub URL to load '${ref}'`);
        const { pathname, search } = new URL(ref);
        return hub.getDocument(`${pathname.startsWith('/') ? '' : '/'}${pathname}${search}`);
    }
    const url = new URL(ref);
    const hubUrl = hub?.getBaseUrl();
    if (hub && hubUrl && url.href.startsWith(`${hubUrl}/`)) return hub.getDocument(url.href.slice(hubUrl.length));
    if (url.protocol === 'https:' && url.host === PUBLIC_HOST) return loadPublic(url);
    throw new Error(`'${ref}' is not on the configured CALM Hub or https://${PUBLIC_HOST}`);
}

async function loadPublic(url: URL): Promise<unknown> {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`Request failed: ${response.status} ${url.href}`);
    return response.json();
}

async function loadFile(ref: string, { baseDir, roots }: PatternSources): Promise<unknown> {
    // Before realpath, which already connects to the other computer.
    refuseNetworkPath(ref);
    // Real paths, so that a symlink cannot lead out of a known folder.
    const file = await fs.promises.realpath(path.resolve(baseDir, ref));
    const folders = await Promise.all([baseDir, ...roots].map((dir) => fs.promises.realpath(dir).catch(() => undefined)));
    if (!folders.some((dir) => dir && file.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep))) {
        throw new Error(`'${ref}' is outside the workspace`);
    }
    return JSON.parse(await fs.promises.readFile(file, 'utf-8'));
}
