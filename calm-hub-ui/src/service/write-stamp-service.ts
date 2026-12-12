import axios, { AxiosInstance } from 'axios';
import { getAuthHeaders } from '../authService.js';
import { isSlug, type WriteStamps } from '../model/calm.js';

const STAMP_FIELDS = ['creationDateTime', 'createdBy', 'updateDateTime', 'updatedBy'] as const;

/**
 * Reads who created and updated each version of a resource (#3912). It has its own axios instance: the stamps are
 * extra information, so a failure must not open the global auth or outage page.
 */
export class WriteStampService {
    private readonly ax: AxiosInstance;

    constructor(axiosInstance?: AxiosInstance) {
        this.ax = axiosInstance ?? axios.create();
    }

    /**
     * The stamps of each version, keyed by version. A version with no stamps is not in the result. A slug id goes
     * to the name-based route: MongoDB and standalone modes refuse a non-numeric id on the numeric one.
     */
    public async fetchVersionStamps(namespace: string, typeSegment: string, id: string): Promise<Record<string, WriteStamps>> {
        const headers = await getAuthHeaders();
        const base = isSlug(id) ? '/calm/namespaces' : '/api/calm/namespaces';
        return this.ax
            .get(`${base}/${encodeURIComponent(namespace)}/${typeSegment}/${encodeURIComponent(id)}/versions`, {
                headers,
                params: { detail: true },
            })
            .then((res) => toStampMap(res.data?.values))
            .catch((error) => {
                const errorMessage = `Error fetching version stamps for ${typeSegment} ${id}:`;
                console.error('%s', errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }
}

function toStampMap(values: unknown): Record<string, WriteStamps> {
    const stamps: Record<string, WriteStamps> = {};
    if (!Array.isArray(values)) return stamps;
    for (const value of values) {
        if (typeof value !== 'object' || value === null) continue;
        const entry = value as Record<string, unknown>;
        if (typeof entry.version !== 'string' && typeof entry.version !== 'number') continue;
        const fields: WriteStamps = {};
        for (const field of STAMP_FIELDS) {
            if (typeof entry[field] === 'string' && entry[field] !== '') fields[field] = entry[field] as string;
        }
        if (Object.keys(fields).length > 0) stamps[String(entry.version)] = fields;
    }
    return stamps;
}
