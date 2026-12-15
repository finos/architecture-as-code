import { AxiosInstance } from 'axios';
import { GroupedSearchResults } from '../model/search.js';
import { getAuthHeaders } from '../authService.js';
import { apiClient } from './utils/api-client.js';
import { archivedParams } from './utils/archived-params.js';

export class SearchService {
    private readonly ax: AxiosInstance;

    constructor(axiosInstance?: AxiosInstance) {
        if (axiosInstance) {
            this.ax = axiosInstance;
        } else {
            this.ax = apiClient;
        }
    }

    public async search(query: string, includeArchived = false): Promise<GroupedSearchResults> {
        const headers = await getAuthHeaders();
        return this.ax
            .get(`/calm/search?q=${encodeURIComponent(query)}`, { headers, ...archivedParams(includeArchived) })
            .then((res) => res.data)
            .catch((error) => {
                const errorMessage = 'Error performing search:';
                console.error(errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }
}
