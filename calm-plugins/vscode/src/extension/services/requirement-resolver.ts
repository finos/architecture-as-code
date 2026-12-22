import * as fs from 'fs';
import * as nodePath from 'path';
import { tagsFromIdentity, type HubClient } from './hub-client';
import { isCanonicalControlUrl, isLocalControlPath, parseCanonicalControlUrl, parseControlCurie } from './control-curie';
import { resolveLocalPath } from './path-resolver';
import { parseRequirementSchema, type ParseResult } from './requirement-parser';
import type { ControlIdentity } from '../types/messages';
import type { LocalControlDef } from '../../core/asset-types';

export interface RequirementSources {
    /** The workspace folders. */
    roots: string[];
    externalPath?: string;
    hub?: HubClient;
    /** Only asked for when the reference is not a file path. */
    localControls(): Promise<LocalControlDef[]>;
}

const failed = (warning: string): ParseResult => ({ parsed: null, warnings: [warning] });

const readJson = async (file: string) => JSON.parse(await fs.promises.readFile(file, 'utf-8'));

async function resolveFile(ref: string, { roots, externalPath }: RequirementSources): Promise<ParseResult> {
    const file = resolveLocalPath(ref, roots, externalPath?.trim() || undefined);
    if (!file) return failed(`Control file not found or outside workspace: ${ref}`);
    const stem = nodePath.basename(file).replace(/(\.requirement)?\.json$/, '');
    return parseRequirementSchema(await readJson(file), { controlId: stem, name: stem, description: stem });
}

/** The requirement schema that a `requirement-url` names: a local file, else one on the Hub. */
export async function resolveRequirement(
    ref: string,
    identity: Pick<ControlIdentity, 'hubId' | 'path' | 'variant'> | undefined,
    sources: RequirementSources,
): Promise<ParseResult> {
    if (isLocalControlPath(ref)) return resolveFile(ref, sources);

    const parts = isCanonicalControlUrl(ref) ? parseCanonicalControlUrl(ref) : parseControlCurie(ref);
    if (!parts) return failed('Unrecognized or invalid control reference');

    // Local fallback: match by slug against scanned workspace controls.
    const local = (await sources.localControls()).find((c) => c.id === parts.controlName);
    if (local) {
        const { controlId, name, description } = local;
        return parseRequirementSchema(await readJson(local.filePath), { controlId, name, description });
    }

    const { hub } = sources;
    if (!hub) return failed(`Control "${parts.controlName}" not found locally (Hub not connected)`);
    try {
        const tags = tagsFromIdentity(identity);
        const resolved = identity?.hubId
            ? { id: identity.hubId, domain: parts.domain, tags }
            : await hub.resolveControlId(parts.domain, parts.controlName, tags);
        const readTags = tags ?? resolved.tags;
        const versions = await hub.getRequirementVersions(resolved.domain, resolved.id, readTags);
        const version = parts.version ?? versions[versions.length - 1];
        if (version) {
            const schema = await hub.getRequirementAtVersion(resolved.domain, resolved.id, version, readTags);
            if (schema && typeof schema === 'object') {
                const name = parts.controlName;
                return parseRequirementSchema(schema as Record<string, unknown>, { controlId: name, name, description: name });
            }
        }
    } catch { /* reported as not found */ }
    return failed(`Control "${parts.controlName}" not found in domain "${parts.domain}"`);
}
