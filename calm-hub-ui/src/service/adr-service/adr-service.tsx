import { AxiosInstance } from 'axios';
import { getAuthHeaders } from '../../authService.js';
import { CalmAdrMetaSchema } from '@finos/calm-models/types';
import { AdrSummary } from '../../model/calm.js';
import { apiClient } from '../utils/api-client.js';
import { archivedParams } from '../utils/archived-params.js';

export class AdrService {
    private readonly ax: AxiosInstance;

    constructor(axiosInstance?: AxiosInstance) {
        if (axiosInstance) {
            this.ax = axiosInstance;
        } else {
            this.ax = apiClient;
        }
    }
    /**
     * Fetch ADR summaries for a given namespace.
     */
    async fetchAdrSummaries(namespace: string, includeArchived = false): Promise<AdrSummary[]> {
        const headers = await getAuthHeaders();
        return this.ax
            .get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/adrs`, {
                headers,
                ...archivedParams(includeArchived),
            })
            .then((res) => {
                return Array.isArray(res.data?.values) ? res.data.values : [];
            })
            .catch((error) => {
                const errorMessage = `Error fetching ADR summaries for namespace ${namespace}:`;
                console.error('Error fetching ADR summaries for namespace %s:', namespace, error);
                return Promise.reject(new Error(errorMessage));
            });
    }

    /**
     * Fetch revisions for a given namespace and adr ID and set them using the provided setter function.
     */
    async fetchAdrRevisions(namespace: string, adrID: string): Promise<number[]> {
        const headers = await getAuthHeaders();
        return this.ax
            .get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/adrs/${encodeURIComponent(adrID)}/revisions`, {
                headers,
            })
            .then((res) => (Array.isArray(res.data?.values) ? res.data.values : []))
            .catch((error) => {
                const errorMessage = `Error fetching revisions for ADR ID ${adrID}:`;
                console.error('Error fetching revisions for ADR ID %s:', adrID, error);
                return Promise.reject(new Error(errorMessage));
            });
    }

    /**
     * Fetch a specific adr by namespace, adr ID, and revision, and set it using the provided setter function.
     */
    async fetchAdr(namespace: string, adrID: string, revision: string): Promise<CalmAdrMetaSchema> {
        const headers = await getAuthHeaders();
        return this.ax
            .get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/adrs/${encodeURIComponent(adrID)}/revisions/${encodeURIComponent(revision)}`, {
                headers,
            })
            .then((res) => res.data)
            .catch((error) => {
                const errorMessage = `Error fetching adr for namespace ${namespace}, adr ID ${adrID}, revision ${revision}:`;
                console.error('Error fetching adr for namespace %s, adr ID %s, revision %s:', namespace, adrID, revision, error);
                return Promise.reject(new Error(errorMessage));
            });
    }
}
