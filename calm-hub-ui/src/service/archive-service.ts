import axios, { AxiosInstance } from 'axios';
import { getAuthHeaders } from '../authService.js';
import type { ArchiveTarget, ItemMetadata } from '../model/archive.js';
import { isSlug } from '../model/calm.js';

const MERGE_PATCH = 'application/merge-patch+json';

/**
 * Reads, archives and unarchives one document or one version (#2856). It has its own axios instance: a failed
 * read of the archive state must not open the global auth or outage page.
 */
export class ArchiveService {
    private readonly ax: AxiosInstance;

    constructor(axiosInstance?: AxiosInstance) {
        this.ax = axiosInstance ?? axios.create();
    }

    public async fetchMetadata(target: ArchiveTarget): Promise<ItemMetadata> {
        const headers = await getAuthHeaders();
        return this.ax
            .get(metadataPath(target), { headers })
            .then((res) => toItemMetadata(res.data))
            .catch((error) => {
                const errorMessage = `Error fetching metadata of ${describe(target)}:`;
                console.error('%s', errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }

    public archive(target: ArchiveTarget): Promise<ItemMetadata> {
        return this.patchStatus(target, 'ARCHIVED', 'archiving');
    }

    /** A `null` status removes the key, so the item is active again. */
    public unarchive(target: ArchiveTarget): Promise<ItemMetadata> {
        return this.patchStatus(target, null, 'unarchiving');
    }

    private async patchStatus(target: ArchiveTarget, status: 'ARCHIVED' | null, action: string): Promise<ItemMetadata> {
        const headers = await getAuthHeaders();
        return this.ax
            .patch(metadataPath(target), { status }, { headers: { ...headers, 'Content-Type': MERGE_PATCH } })
            .then((res) => toItemMetadata(res.data))
            .catch((error) => {
                const errorMessage = `Error ${action} ${describe(target)}:`;
                console.error('%s', errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }
}

/** A slug id goes to the name-based route: MongoDB and standalone modes refuse a non-numeric id on the numeric one. */
function metadataPath({ namespace, typeSegment, id, version }: ArchiveTarget): string {
    const base = isSlug(id) ? '/calm/namespaces' : '/api/calm/namespaces';
    const item = `${base}/${encodeURIComponent(namespace)}/${typeSegment}/${encodeURIComponent(id)}`;
    // An ADR has revisions, not versions.
    const levels = typeSegment === 'adrs' ? 'revisions' : 'versions';
    return version === undefined ? `${item}/metadata` : `${item}/${levels}/${encodeURIComponent(version)}/metadata`;
}

function describe({ typeSegment, id, version }: ArchiveTarget): string {
    return version === undefined ? `${typeSegment} ${id}` : `${typeSegment} ${id} version ${version}`;
}

function toItemMetadata(data: unknown): ItemMetadata {
    const body = typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};
    const calm = typeof body.calm === 'object' && body.calm !== null ? (body.calm as Record<string, unknown>) : {};
    const via = calm.archivedVia;
    return {
        status: body.status === 'ARCHIVED' ? 'ARCHIVED' : 'ACTIVE',
        user: typeof body.user === 'object' && body.user !== null ? (body.user as Record<string, unknown>) : {},
        calm: {
            archivedDateTime: typeof calm.archivedDateTime === 'string' ? calm.archivedDateTime : undefined,
            archivedBy: typeof calm.archivedBy === 'string' ? calm.archivedBy : undefined,
            archivedVia: via === 'document' || via === 'version' ? via : undefined,
        },
    };
}
