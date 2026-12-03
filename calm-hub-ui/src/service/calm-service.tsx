import { AxiosInstance } from 'axios';
import type { CalmTimelineSchema } from '@finos/calm-models/types';
import { Data, ResourceSummary, ResourceMapping, isSlug } from '../model/calm.js';
import { getAuthHeaders } from '../authService.js';
import { Decorator } from '../visualizer/contracts/decorator-contracts.js';
import { apiClient } from './utils/api-client.js';
import { archivedParams } from './utils/archived-params.js';

/**
 * Build the optional `limit`/`offset` query string for the namespace summary endpoints.
 * Returns an empty string when no `limit` is supplied so the request URL is unchanged (and the
 * backend returns the full list) — preserving backward-compatible behaviour.
 *
 * `offset` is only included alongside a `limit`: the backend applies it only with a limit
 * ($slice can't express offset-without-limit) and ignores an offset-only request, so sending
 * one would be a silent no-op that misleads callers into thinking paging is happening.
 *
 * Mirrors the `URLSearchParams` pattern used by `fetchDecoratorValues`.
 */
function summaryPageQuery(limit?: number, offset?: number): string {
    if (limit === undefined) {
        return '';
    }
    const params = new URLSearchParams();
    params.set('limit', String(limit));
    if (offset !== undefined) {
        params.set('offset', String(offset));
    }
    return `?${params.toString()}`;
}

/**
 * Extracts a server-provided error message from a failed request, falling back to
 * `fallback` when the response body doesn't carry one. Namespace/domain mutation
 * endpoints return either a plain-text body (e.g. "Invalid namespace provided: x")
 * or a `{"error": "..."}` JSON body, depending on the failure — this normalizes both
 * so the UI can surface the specific reason instead of one generic message for
 * every failure.
 */
function extractServerErrorMessage(error: unknown, fallback: string): string {
    const data = (error as { response?: { data?: unknown } })?.response?.data;
    if (typeof data === 'string' && data.trim()) {
        return data;
    }
    if (data && typeof data === 'object' && typeof (data as { error?: unknown }).error === 'string') {
        return (data as { error: string }).error;
    }
    return fallback;
}

/**
 * Service for interacting with CALM API endpoints.
 *
 * TODO: Add type safety for API responses by:
 * - Defining response interfaces (e.g., NamespacesResponse, PatternIDsResponse)
 * - Validating responses at runtime (e.g., with Zod or similar validation library)
 * - Using typed axios responses to ensure type safety throughout the call chain
 */
export class CalmService {
    private readonly ax: AxiosInstance;

    constructor(axiosInstance?: AxiosInstance) {
        if (axiosInstance) {
            this.ax = axiosInstance;
        } else {
            this.ax = apiClient;
        }
    }

    public async fetchNamespaces(): Promise<string[]> {
        const headers = await getAuthHeaders();
        return this.ax
            .get('/api/calm/namespaces', { headers })
            .then((res) => {
                const namespaces = (res.data?.values ?? [])
                    .map((v: { name?: string }) => v?.name)
                    .filter((name: string | undefined): name is string => !!name);
                return namespaces.sort((a: string, b: string) => a.localeCompare(b));
            })
            .catch((error) => {
                const errorMessage = 'Error fetching namespaces:';
                console.error(errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }

    public async fetchNamespaceDetails(): Promise<{ name: string; description: string }[]> {
        const headers = await getAuthHeaders();
        return this.ax
            .get('/api/calm/namespaces', { headers })
            .then((res) => {
                const namespaces: { name: string; description: string }[] =
                    Array.isArray(res.data?.values) ? res.data.values : [];
                return namespaces.sort((a, b) => a.name.localeCompare(b.name));
            })
            .catch((error) => {
                const errorMessage = 'Error fetching namespaces:';
                console.error('%s', errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }

    public async fetchDomains(): Promise<string[]> {
        const headers = await getAuthHeaders();
        return this.ax
            .get('/api/calm/domains', { headers })
            .then((res) => {
                const domains: string[] = Array.isArray(res.data?.values) ? res.data.values : [];
                return domains.sort((a, b) => a.localeCompare(b));
            })
            .catch((error) => {
                const errorMessage = 'Error fetching domains:';
                console.error(errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }

    public async createNamespace(name: string, description: string): Promise<void> {
        const headers = await getAuthHeaders();
        return this.ax
            .post('/api/calm/namespaces', { name, description }, { headers })
            .then(() => undefined)
            .catch((error) => {
                const errorMessage = extractServerErrorMessage(error, `Error creating namespace ${name}:`);
                console.error('%s', errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }

    public async updateNamespace(name: string, description: string): Promise<void> {
        const headers = await getAuthHeaders();
        return this.ax
            .put(`/api/calm/namespaces/${encodeURIComponent(name)}`, { description }, { headers })
            .then(() => undefined)
            .catch((error) => {
                const errorMessage = extractServerErrorMessage(error, `Error updating namespace ${name}:`);
                console.error('%s', errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }

    public async deleteNamespace(name: string): Promise<void> {
        const headers = await getAuthHeaders();
        return this.ax
            .delete(`/api/calm/namespaces/${encodeURIComponent(name)}`, { headers })
            .then(() => undefined)
            .catch((error) => {
                const errorMessage = extractServerErrorMessage(error, `Error deleting namespace ${name}:`);
                console.error('%s', errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }

    public async createDomain(name: string): Promise<void> {
        const headers = await getAuthHeaders();
        return this.ax
            .post('/api/calm/domains', { name }, { headers })
            .then(() => undefined)
            .catch((error) => {
                const errorMessage = extractServerErrorMessage(error, `Error creating domain ${name}:`);
                console.error('%s', errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }

    public async deleteDomain(name: string): Promise<void> {
        const headers = await getAuthHeaders();
        return this.ax
            .delete(`/api/calm/domains/${encodeURIComponent(name)}`, { headers })
            .then(() => undefined)
            .catch((error) => {
                const errorMessage = extractServerErrorMessage(error, `Error deleting domain ${name}:`);
                console.error('%s', errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }

    public async fetchPatternSummaries(
        namespace: string,
        limit?: number,
        offset?: number,
        includeArchived = false
    ): Promise<ResourceSummary[]> {
        const headers = await getAuthHeaders();
        const query = summaryPageQuery(limit, offset);
        return this.ax
            .get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/patterns${query}`, {
                headers,
                ...archivedParams(includeArchived),
            })
            .then((res) => {
                return Array.isArray(res.data?.values) ? res.data.values : [];
            })
            .catch((error) => {
                const errorMessage = `Error fetching patterns for namespace ${namespace}:`;
                // arg1 is %s to prevent format string injection from `namespace`.
                console.error('%s', errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }

    public async fetchFlowSummaries(namespace: string, includeArchived = false): Promise<ResourceSummary[]> {
        const headers = await getAuthHeaders();
        return this.ax
            .get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/flows`, { headers, ...archivedParams(includeArchived) })
            .then((res) => {
                return Array.isArray(res.data?.values) ? res.data.values : [];
            })
            .catch((error) => {
                const errorMessage = `Error fetching flows for namespace ${namespace}:`;
                // arg1 is %s to prevent format string injection from `namespace`.
                console.error('%s', errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }

    public async fetchArchitectureSummaries(
        namespace: string,
        limit?: number,
        offset?: number,
        includeArchived = false
    ): Promise<ResourceSummary[]> {
        const headers = await getAuthHeaders();
        const query = summaryPageQuery(limit, offset);
        return this.ax
            .get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/architectures${query}`, {
                headers,
                ...archivedParams(includeArchived),
            })
            .then((res) => {
                return Array.isArray(res.data?.values) ? res.data.values : [];
            })
            .catch((error) => {
                const errorMessage = `Error fetching architectures for namespace ${namespace}:`;
                // arg1 is %s to prevent format string injection from `namespace`.
                console.error('%s', errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }

    public async fetchPatternVersions(namespace: string, patternID: string): Promise<string[]> {
        const headers = await getAuthHeaders();
        return this.ax
            .get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/patterns/${encodeURIComponent(patternID)}/versions`, { headers })
            .then((res) => res.data.values)
            .catch((error) => {
                const errorMessage = `Error fetching versions for pattern ID ${patternID}:`;
                // arg1 is %s to prevent format string injection from `patternID`.
                console.error('%s', errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }

    public async fetchFlowVersions(namespace: string, flowID: string): Promise<string[]> {
        const headers = await getAuthHeaders();
        return this.ax
            .get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/flows/${encodeURIComponent(flowID)}/versions`, { headers })
            .then((res) => res.data.values)
            .catch((error) => {
                const errorMessage = `Error fetching versions for flow ID ${flowID}:`;
                // arg1 is %s to prevent format string injection from `flowID`.
                console.error('%s', errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }

    public async fetchArchitectureVersions(namespace: string, architectureID: string): Promise<string[]> {
        const headers = await getAuthHeaders();
        return this.ax
            .get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/architectures/${encodeURIComponent(architectureID)}/versions`, {
                headers,
            })
            .then((res) => res.data.values)
            .catch((error) => {
                const errorMessage = `Error fetching versions for architecture ID ${architectureID}:`;
                // arg1 is %s to prevent format string injection from `architectureID`.
                console.error('%s', errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }

    public async fetchPattern(namespace: string, patternID: string, version: string): Promise<Data> {
        const headers = await getAuthHeaders();
        return this.ax
            .get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/patterns/${encodeURIComponent(patternID)}/versions/${encodeURIComponent(version)}`, {
                headers,
            })
            .then((res) => ({
                id: patternID,
                version: version,
                calmType: 'Patterns',
                name: namespace,
                data: res.data,
            }))
            .catch((error) => {
                const errorMessage = `Error fetching pattern for namespace ${namespace}, pattern ID ${patternID}, version ${version}:`;
                // arg1 is %s to prevent format string injection from `namespace`, `patternID`, and `version`.
                console.error('%s', errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }

    public async fetchFlow(namespace: string, flowID: string, version: string): Promise<Data> {
        const headers = await getAuthHeaders();
        return this.ax
            .get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/flows/${encodeURIComponent(flowID)}/versions/${encodeURIComponent(version)}`, {
                headers,
            })
            .then((res) => ({
                id: flowID,
                version: version,
                calmType: 'Flows',
                name: namespace,
                data: res.data,
            }))
            .catch((error) => {
                const errorMessage = `Error fetching flow for namespace ${namespace}, flow ID ${flowID}, version ${version}:`;
                // arg1 is %s to prevent format string injection from `namespace`, `flowID`, and `version`.
                console.error('%s', errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }

    public async fetchArchitecture(
        namespace: string,
        architectureID: string,
        version: string
    ): Promise<Data> {
        const headers = await getAuthHeaders();
        return this.ax
            .get(
                `/api/calm/namespaces/${encodeURIComponent(namespace)}/architectures/${encodeURIComponent(architectureID)}/versions/${encodeURIComponent(version)}`,
                { headers }
            )
            .then((res) => ({
                id: architectureID,
                version: version,
                calmType: 'Architectures',
                name: namespace,
                data: res.data,
            }))
            .catch((error) => {
                const errorMessage = `Error fetching architecture for namespace ${namespace}, architecture ID ${architectureID}, version ${version}:`;
                // arg1 is %s to prevent format string injection from `namespace`, `architectureID`, and `version`.
                console.error('%s', errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }

    public async fetchStandardSummaries(namespace: string, includeArchived = false): Promise<ResourceSummary[]> {
        const headers = await getAuthHeaders();
        return this.ax
            .get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/standards`, { headers, ...archivedParams(includeArchived) })
            .then((res) => {
                return Array.isArray(res.data?.values) ? res.data.values : [];
            })
            .catch((error) => {
                const errorMessage = `Error fetching standards for namespace ${namespace}:`;
                // arg1 is %s to prevent format string injection from `namespace`.
                console.error('%s', errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }

    public async fetchStandardVersions(namespace: string, standardID: string): Promise<string[]> {
        const headers = await getAuthHeaders();
        return this.ax
            .get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/standards/${encodeURIComponent(standardID)}/versions`, { headers })
            .then((res) => res.data.values)
            .catch((error) => {
                const errorMessage = `Error fetching versions for standard ID ${standardID}:`;
                // arg1 is %s to prevent format string injection from `standardID`.
                console.error('%s', errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }

    public async fetchStandard(namespace: string, standardID: string, version: string): Promise<Data> {
        const headers = await getAuthHeaders();
        return this.ax
            .get(
                `/api/calm/namespaces/${encodeURIComponent(namespace)}/standards/${encodeURIComponent(standardID)}/versions/${encodeURIComponent(version)}`,
                { headers }
            )
            .then((res) => ({
                id: standardID,
                version: version,
                calmType: 'Standards',
                name: namespace,
                data: res.data,
            }))
            .catch((error) => {
                const errorMessage = `Error fetching standard for namespace ${namespace}, standard ID ${standardID}, version ${version}:`;
                // arg1 is %s to prevent format string injection from `namespace`, `standardID`, and `version`.
                console.error('%s', errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }

    // --- Timelines ---

    /**
     * Fetch the timeline for an architecture. Returns the explicit timeline if
     * one references this architecture; otherwise the backend returns an implied
     * timeline projected from the architecture's version history. Either way the
     * response is a `calm-timeline.json` document describing each version as a
     * moment.
     */
    public async fetchArchitectureTimeline(
        namespace: string,
        architectureID: string
    ): Promise<CalmTimelineSchema> {
        const headers = await getAuthHeaders();
        return this.ax
            .get(
                `/api/calm/namespaces/${encodeURIComponent(namespace)}/architectures/${encodeURIComponent(architectureID)}/timeline`,
                { headers }
            )
            .then((res) => res.data)
            .catch((error) => {
                const errorMessage = `Error fetching timeline for architecture ID ${architectureID}:`;
                // arg1 is %s to prevent format string injection from `architectureID`.
                console.error('%s', errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }

    /**
     * Fetch decorator values for a given namespace with optional target and type filters.
     * Returns an empty array when the fetch fails.
    */
    public async fetchDecoratorValues(
        namespace: string,
        target?: string,
        type?: string
    ): Promise<Decorator[]> {
        return this.requestDecoratorValues(namespace, target, type).catch((error) => {
            const errorMessage = `Error fetching decorator values for namespace ${namespace}:`;
            // arg1 is %s to prevent format string injection from `namespace`.
            console.error('%s', errorMessage, error);
            return [];
        });
    }

    /** Requests decorator values, rejecting when the request fails. */
    private async requestDecoratorValues(namespace: string, target?: string, type?: string): Promise<Decorator[]> {
        const headers = await getAuthHeaders();
        const params = new URLSearchParams();
        if (target) params.set('target', target);
        if (type) params.set('type', type);
        const query = params.toString() ? `?${params.toString()}` : '';
        return this.ax
            .get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/decorators/values${query}`, { headers })
            .then((res) => {
                const values: unknown = res.data.values;
                // An entry that is not an object cannot be a decorator, and would break the views that read its fields.
                return Array.isArray(values) ? values.filter((value): value is Decorator => typeof value === 'object' && value !== null) : [];
            });
    }

    /**
     * Builds the decorator targets for one architecture version: the target of the version, and the target of the
     * architecture with no version, which applies to every version. A read matches a target string exactly.
     *
     * Resolves a slug identifier to its numeric ID via the mapping API. Returns undefined when the slug has no
     * mapping, and rejects when the mappings request fails, so the caller can tell a failure from no decorators.
     */
    public async resolveArchitectureTargets(
        namespace: string,
        id: string,
        version: string
    ): Promise<{ architectureTarget: string; versionTarget: string } | undefined> {
        const versionPath = version.replace(/\./g, '-');
        let targetId = id;
        if (isSlug(id)) {
            const mappings = await this.requestMappings(namespace, 'Architectures');
            const match = mappings.find((m) => m.customId === id);
            if (!match) return undefined;
            targetId = match.id;
        }
        const architectureTarget = `/api/calm/namespaces/${namespace}/architectures/${encodeURIComponent(targetId)}`;
        return { architectureTarget, versionTarget: `${architectureTarget}/versions/${versionPath}` };
    }

    /**
     * Fetches the decorators recorded against one architecture version, of one type or of all types, given the target
     * from `resolveArchitectureTargets`.
     *
     * Unlike `fetchDecoratorValues` this rejects when the request fails, so a caller that refreshes can tell a failed
     * refresh from a version with no decorators and keep what it last showed. It does not log: a caller polling an
     * unreachable hub would otherwise log every few seconds, so logging is left to the caller.
     */
    public async fetchDecoratorsForTarget(namespace: string, target: string, type?: string): Promise<Decorator[]> {
        return this.requestDecoratorValues(namespace, target, type).catch(() =>
            Promise.reject(new Error(`Error fetching ${type ?? 'all'} decorators for namespace ${namespace}`))
        );
    }

    // --- Front Controller API (name-based / slug-based access) ---

    /** Maps a calmType (e.g. 'Patterns') or a resource-type enum value (e.g. 'PATTERN')
     *  to the plural URL path segment used by the name-based API. */
    private calmTypeToPath(calmType: string): string {
        switch (calmType.toUpperCase()) {
            case 'ARCHITECTURE': case 'ARCHITECTURES': return 'architectures';
            case 'PATTERN':      case 'PATTERNS':      return 'patterns';
            case 'FLOW':         case 'FLOWS':         return 'flows';
            case 'STANDARD':     case 'STANDARDS':     return 'standards';
            case 'INTERFACE':    case 'INTERFACES':    return 'interfaces';
            default: return calmType.toLowerCase();
        }
    }

    /** Fetches all named resources of a given type from the name-based namespace API. */
    public async fetchMappings(namespace: string, type?: string): Promise<ResourceMapping[]> {
        if (!type) {
            await getAuthHeaders();
            return [];
        }
        return this.requestMappings(namespace, type).catch((error) => {
            const errorMessage = `Error fetching mappings for namespace ${namespace}:`;
            console.error('%s', errorMessage, error);
            return [];
        });
    }

    /** Like `fetchMappings`, but rejects when the request fails. */
    private async requestMappings(namespace: string, type: string): Promise<ResourceMapping[]> {
        const headers = await getAuthHeaders();
        return this.ax
            .get(`/calm/namespaces/${encodeURIComponent(namespace)}/${this.calmTypeToPath(type)}`, { headers })
            .then((res) => (Array.isArray(res.data?.values) ? res.data.values : []));
    }

    /** Fetches the list of versions for a named (slug) resource. */
    public async fetchVersionsByCustomId(namespace: string, customId: string, calmType: string): Promise<string[]> {
        const headers = await getAuthHeaders();
        const typePath = this.calmTypeToPath(calmType);
        return this.ax
            .get(`/calm/namespaces/${encodeURIComponent(namespace)}/${typePath}/${encodeURIComponent(customId)}/versions`, { headers })
            .then((res) => res.data.values)
            .catch((error) => {
                const errorMessage = `Error fetching versions for custom ID ${customId}:`;
                console.error('%s', errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }

    /** Fetches a specific version of a named (slug) resource. */
    public async fetchResourceByCustomId(namespace: string, customId: string, version: string, calmType: string): Promise<Data> {
        const headers = await getAuthHeaders();
        const typePath = this.calmTypeToPath(calmType);
        return this.ax
            .get(`/calm/namespaces/${encodeURIComponent(namespace)}/${typePath}/${encodeURIComponent(customId)}/versions/${encodeURIComponent(version)}`, { headers })
            .then((res) => ({
                id: customId,
                version: version,
                calmType: calmType as Data['calmType'],
                name: namespace,
                data: res.data,
            }))
            .catch((error) => {
                const errorMessage = `Error fetching resource ${customId} version ${version}:`;
                console.error('%s', errorMessage, error);
                return Promise.reject(new Error(errorMessage));
            });
    }
}