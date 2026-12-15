import { AxiosInstance } from 'axios';
import { getAuthHeaders } from '../authService.js';
import { InterfaceDetail } from '../model/interface.js';
import { apiClient } from './utils/api-client.js';
import { archivedParams } from './utils/archived-params.js';

export class InterfaceService {
    private readonly ax: AxiosInstance;

    constructor(axiosInstance?: AxiosInstance) {
        if (axiosInstance) {
            this.ax = axiosInstance;
        } else {
            this.ax = apiClient;
        }
    }

    public async fetchInterfacesForNamespace(namespace: string, includeArchived = false): Promise<InterfaceDetail[]> {
        const headers = await getAuthHeaders();
        return this.ax
            .get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/interfaces`, { headers, ...archivedParams(includeArchived) })
            .then((res) => {
                return Array.isArray(res.data?.values) ? res.data.values : [];
            })
            .catch((error) => {
                const errorMessage = `Error fetching interfaces for namespace ${namespace}:`;
                console.error('%s', errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }

    public async fetchInterfaceVersions(namespace: string, interfaceId: string): Promise<string[]> {
        const headers = await getAuthHeaders();
        return this.ax
            .get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/interfaces/${encodeURIComponent(interfaceId)}/versions`, { headers })
            .then((res) => {
                return Array.isArray(res.data?.values) ? res.data.values : [];
            })
            .catch((error) => {
                const errorMessage = `Error fetching versions for interface ${interfaceId}:`;
                console.error('%s', errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }

    public async fetchInterfaceForVersion(namespace: string, interfaceId: string, version: string): Promise<unknown> {
        const headers = await getAuthHeaders();
        return this.ax
            .get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/interfaces/${encodeURIComponent(interfaceId)}/versions/${encodeURIComponent(version)}`, { headers })
            .then((res) => res.data)
            .catch((error) => {
                const errorMessage = `Error fetching interface ${interfaceId} version ${version}:`;
                console.error('%s', errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }
}
