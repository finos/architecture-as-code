import axios, { Axios } from 'axios';
import type { NarrativeDocumentType } from '@finos/calm-models/types';
import { AuthPlugin } from '../auth/auth-plugin';
import { initLogger, Logger } from '../logger';
import { DocumentMetadata, extractDocumentMetadata, validateDocumentId } from './document-id-utils';
import { ResourceType } from './resource-types.js';
import { buildExtensionRequest, extensionProxyPath, HubExtension, HubExtensionRequest, HubExtensionRoute } from './extensions.js';

export { ResourceType, RESOURCE_TYPES, isValidResourceType, hasIntegerRevisions } from './resource-types.js';
export type { HubExtension, HubExtensionCommand, HubExtensionRoute, HubExtensionRequest } from './extensions.js';
export { buildExtensionRequest, extensionProxyPath, numberText } from './extensions.js';

export interface HubExtensionResponse {
    status: number;
    contentType?: string;
    /** Parsed JSON for a JSON reply, else the text as sent. */
    data: unknown;
}

export interface HubExtensionCallOptions {
    /**
     * How long to wait for the reply, in milliseconds. The default 0 sets no client limit, because CALM Hub ends
     * each call at the `request-timeout-seconds` of the extension, which can be longer than the 30 s of other calls.
     */
    timeoutMs?: number;
}

export interface CalmHubOptions {
    calmHubUrl?: string;
    authPlugin?: AuthPlugin;
}

export interface HubNamespaceSummary {
    name: string;
    description?: string;
}

export interface HubCreateResult {
    location: string;
}

export interface HubNamespaceCreateResult {
    name: string;
    location: string;
}

/** The caller's personal namespace, from `/api/calm/me/namespace`. */
export interface HubPersonalNamespace {
    name: string;
    exists: boolean;
    owned: boolean;
}

export interface HubPersonalNamespaceCreateResult {
    name: string;
    created: boolean;
    location: string;
}

export interface HubDomainCreateResult {
    name: string;
    location: string;
}

export interface HubDomainSummary {
    name: string;
}

export interface HubControlSummary {
    /** String id from Hub; older numeric ids are represented as strings. */
    id?: string;
    name: string;
    description?: string;
}

export type ResourceChangeType = 'MAJOR' | 'MINOR' | 'PATCH';

export interface NarrativeDocumentRequest {
    name: string;
    description?: string;
    documentMarkdown: string;
}

export interface NarrativeDocumentVersion {
    documentMarkdown: string;
}

/** An ADR in the CALM `adr.json` (kebab-case) format that the name-based CALM Hub API sends and receives. */
export interface HubAdrDocument {
    $id?: string;
    slug?: string;
    title: string;
    status: string;
    'context-and-problem-statement': string;
    [key: string]: unknown;
}

/** Where CALM Hub stored an ADR revision. */
export interface HubAdrWriteResult {
    slug: string;
    revision: string;
    location: string;
}

const ADR_LOCATION_PATTERN = /\/calm\/namespaces\/[^/]+\/adrs\/([^/]+)\/versions\/([^/]+)$/;

export interface HubConventionSummary {
    id: number;
    name: string;
    description?: string;
    versionCount: number;
}

export interface HubConventionRequest {
    name: string;
    description?: string;
    /** The convention JSON, as a string. Hub validates it against the schema of its type. */
    conventionJson: string;
}

/** The default convention that applies to a namespace: its own, or that of its nearest ancestor. */
export interface HubNamespaceDefaultConvention {
    conventionType: string;
    /** The namespace that sets the default. */
    namespace: string;
    conventionId: number;
    version: string;
    /** True when an ancestor of the requested namespace sets the default. */
    inherited: boolean;
    convention: object;
}

export class HubClientError extends Error {
    /**
     * Creates a normalized Hub client error.
     * @param status HTTP status code or 0 for non-HTTP failures.
     * @param error Error message.
     * @param request Request label that failed.
     * @param body Response body, when the caller must show it as Hub sent it.
     */
    constructor(
        public readonly status: number,
        public readonly error: string,
        public readonly request: string,
        public readonly body?: unknown
    ) {
        super(`Hub error ${status} on ${request}: ${error}`);
        this.name = 'HubClientError';
    }
}

export class CalmHubClient {
    private readonly ax: Axios;
    private readonly logger: Logger;

    /**
     * Creates a Hub client bound to a base URL and optional auth plugin.
     * @param options Hub connection options.
     * @param axiosInstance Optional injected axios instance for testing.
     */
    constructor(options: CalmHubOptions, axiosInstance?: Axios) {
        const baseUrl = options.calmHubUrl;
       
        if (axiosInstance) {
            this.ax = axiosInstance;
        } else {
            this.ax = axios.create({
                baseURL: baseUrl,
                timeout: 30000,
                headers: {
                    'Content-Type': 'application/json'
                }
            });
        }
        
        if (options.authPlugin) {
            const authPlugin = options.authPlugin;
            this.ax.interceptors.request.use(async (config) => {
                const fullUrl = (config.baseURL || '') + (config.url || '');
                const authHeaders = await authPlugin.getAuthHeaders(fullUrl, config.data);
                Object.assign(config.headers, authHeaders);
                return config;
            });
        }

        this.logger = initLogger(false, 'calm-hub-client');
    }

    // ── Namespaces ───────────────────────────────────────────────────────────

    /**
     * Creates a namespace.
     * @param name Namespace name.
     * @param description Namespace description.
     * @returns Created namespace result with location.
     */
    async createNamespace(name: string, description: string): Promise<HubNamespaceCreateResult> {
        // TODO should this move to user facing API? there is not a /calm/namespaces currently
        const endpoint = 'POST /api/calm/namespaces';
        try {
            const response = await this.ax.post('/api/calm/namespaces', { name, description });
            const location = (response.headers['location'] as string | undefined) ?? `/api/calm/namespaces/${name}`;
            return { name, location };
        } catch (err) {
            throw this.wrapError(err, endpoint);
        }
    }

    /**
     * Gets the caller's personal namespace. Hub returns 404 when personal namespaces are off,
     * and 422 when the caller's user name cannot be a namespace segment.
     */
    async getPersonalNamespace(): Promise<HubPersonalNamespace> {
        const endpoint = 'GET /api/calm/me/namespace';
        try {
            const response = await this.ax.get('/api/calm/me/namespace');
            return response.data as HubPersonalNamespace;
        } catch (err) {
            throw this.wrapError(err, endpoint);
        }
    }

    /**
     * Creates the caller's personal namespace. `created` is false when the caller already owns it.
     * Hub returns 409 when another user holds the name.
     */
    async createPersonalNamespace(): Promise<HubPersonalNamespaceCreateResult> {
        const endpoint = 'PUT /api/calm/me/namespace';
        try {
            const response = await this.ax.put('/api/calm/me/namespace');
            const { name } = response.data as HubPersonalNamespace;
            const location = (response.headers['location'] as string | undefined) ?? `/api/calm/namespaces/${name}`;
            return { name, created: response.status === 201, location };
        } catch (err) {
            throw this.wrapError(err, endpoint);
        }
    }

    // ── Narrative documents ─────────────────────────────────────────────────

    async createNarrativeDocument(
        namespace: string,
        type: NarrativeDocumentType,
        request: NarrativeDocumentRequest
    ): Promise<string | undefined> {
        this.logger.debug(`Creating narrative document for namespace=${namespace} with type=${type}`);
        const endpoint = `/api/calm/namespaces/${namespace}/documents/${type}`;
        try {
            const response = await this.ax.post(endpoint, request);
            this.logger.debug(`Received create narrative document response: ${JSON.stringify(response.headers)}`);
            return response.headers.location as string | undefined;
        } catch (err) {
            throw this.wrapError(err, `POST ${endpoint}`);
        }
    }

    async createNarrativeDocumentVersion(
        namespace: string,
        type: NarrativeDocumentType,
        id: number,
        version: string,
        request: NarrativeDocumentRequest
    ): Promise<string> {
        const endpoint = `/api/calm/namespaces/${namespace}/documents/${type}/${id}/versions/${version}`;
        this.logger.debug(`Creating narrative document version ${version} for namespace=${namespace}, document type=${type} and id=${id}`);
        return this.createNarrativeDocumentAt(endpoint, request, `POST ${endpoint}`);
    }

    async getNarrativeDocumentVersions(namespace: string, type: NarrativeDocumentType, id: number): Promise<string[]> {
        this.logger.debug(`Getting narrative document versions for namespace=${namespace}, document type=${type} and id=${id}`);
        const endpoint = `/api/calm/namespaces/${namespace}/documents/${type}/${id}/versions`;
        try {
            const response = await this.ax.get(endpoint);
            this.logger.debug(`Received narrative document versions response: ${JSON.stringify(response.data)}`);
            if (!response.data || typeof response.data !== 'object' || !Array.isArray(response.data.values) ||
                !response.data.values.every((value: unknown) => typeof value === 'string')) {
                throw new HubClientError(0, 'Response does not contain a string values array', `GET ${endpoint}`);
            }
            return response.data.values;
        } catch (err) {
            throw this.wrapError(err, `GET ${endpoint}`);
        }
    }

    async getNarrativeDocumentVersion(
        namespace: string,
        type: NarrativeDocumentType,
        id: number,
        version: string
    ): Promise<NarrativeDocumentVersion> {
        this.logger.debug(`Getting narrative document version ${version} for namespace=${namespace}, document type=${type} and id=${id}`);
        const endpoint = `/api/calm/namespaces/${namespace}/documents/${type}/${id}/versions/${version}`;
        try {
            const response = await this.ax.get(endpoint);
            this.logger.debug(`Received narrative document version response: ${JSON.stringify(response.data)}`);
            if (!response.data || typeof response.data !== 'object' || typeof response.data.documentMarkdown !== 'string') {
                throw new HubClientError(0, 'Response does not contain documentMarkdown', `GET ${endpoint}`);
            }
            return { documentMarkdown: response.data.documentMarkdown };
        } catch (err) {
            if (err instanceof HubClientError) throw err;
            throw this.wrapError(err, `GET ${endpoint}`);
        }
    }

    private async createNarrativeDocumentAt(
        endpoint: string,
        request: NarrativeDocumentRequest,
        requestLabel: string
    ): Promise<string> {
        try {
            const response = await this.ax.post(endpoint, request);
            this.logger.debug(`Received create narrative document version response: ${JSON.stringify(response.headers)}`);
            const location = response.headers.location as string | undefined;
            if (!location) {
                throw new HubClientError(0, 'Response does not include Location header', requestLabel);
            }
            return location;
        } catch (err) {
            if (err instanceof HubClientError) throw err;
            throw this.wrapError(err, requestLabel);
        }
    }

    // ── Conventions ──────────────────────────────────────────────────────────────

    async listConventions(namespace: string, conventionType: string): Promise<HubConventionSummary[]> {
        const endpoint = `/api/calm/namespaces/${namespace}/conventions/${conventionType}`;
        try {
            const response = await this.ax.get(endpoint);
            return this.extractValues<HubConventionSummary>(response.data, `GET ${endpoint}`);
        } catch (err) {
            throw this.wrapError(err, `GET ${endpoint}`);
        }
    }

    /**
     * Creates a convention at version 1.0.0.
     * @returns The location of the new version.
     */
    async createConvention(namespace: string, conventionType: string, request: HubConventionRequest): Promise<string> {
        const endpoint = `/api/calm/namespaces/${namespace}/conventions/${conventionType}`;
        return this.postConvention(endpoint, request);
    }

    async createConventionVersion(namespace: string, conventionType: string, id: number, version: string, request: HubConventionRequest): Promise<string> {
        const endpoint = `/api/calm/namespaces/${namespace}/conventions/${conventionType}/${id}/versions/${version}`;
        return this.postConvention(endpoint, request);
    }

    /** Returns the versions of a convention, oldest first. */
    async getConventionVersions(namespace: string, conventionType: string, id: number): Promise<string[]> {
        const endpoint = `/api/calm/namespaces/${namespace}/conventions/${conventionType}/${id}/versions`;
        try {
            const response = await this.ax.get(endpoint);
            return this.extractValues<string>(response.data, `GET ${endpoint}`);
        } catch (err) {
            throw this.wrapError(err, `GET ${endpoint}`);
        }
    }

    async getConventionVersion(namespace: string, conventionType: string, id: number, version: string): Promise<object> {
        const endpoint = `/api/calm/namespaces/${namespace}/conventions/${conventionType}/${id}/versions/${version}`;
        try {
            const response = await this.ax.get(endpoint);
            return this.requireObject(response.data, `GET ${endpoint}`);
        } catch (err) {
            throw this.wrapError(err, `GET ${endpoint}`);
        }
    }

    /**
     * Returns the default convention that applies to a namespace, which it can inherit from an ancestor.
     * @returns The default, or undefined when Hub returns 204 because no namespace in the chain sets one.
     * @throws HubClientError with status 404 when the namespace does not exist.
     */
    async getNamespaceDefaultConvention(namespace: string, conventionType: string): Promise<HubNamespaceDefaultConvention | undefined> {
        const endpoint = `/api/calm/namespaces/${namespace}/conventions/${conventionType}/default`;
        try {
            const response = await this.ax.get(endpoint);
            if (response.status === 204) {
                return undefined;
            }
            const body = this.requireObject(response.data, `GET ${endpoint}`) as HubNamespaceDefaultConvention;
            if (typeof body.conventionId !== 'number' || typeof body.version !== 'string' || !body.convention || typeof body.convention !== 'object') {
                throw new HubClientError(0, 'Response does not contain conventionId, version and convention', `GET ${endpoint}`);
            }
            return body;
        } catch (err) {
            throw this.wrapError(err, `GET ${endpoint}`);
        }
    }

    /** Names a convention version in the namespace as its default for the type. Needs ADMIN on the namespace. */
    async setNamespaceDefaultConvention(namespace: string, conventionType: string, conventionId: number, version: string): Promise<void> {
        const endpoint = `/api/calm/namespaces/${namespace}/conventions/${conventionType}/default`;
        try {
            await this.ax.put(endpoint, { conventionId, version });
        } catch (err) {
            throw this.wrapError(err, `PUT ${endpoint}`);
        }
    }

    private async postConvention(endpoint: string, request: HubConventionRequest): Promise<string> {
        try {
            const response = await this.ax.post(endpoint, request);
            const location = response.headers.location as string | undefined;
            if (!location) {
                throw new HubClientError(0, 'Response does not include Location header', `POST ${endpoint}`);
            }
            return location;
        } catch (err) {
            const error = this.wrapError(err, `POST ${endpoint}`);
            const fieldErrors = axios.isAxiosError(err) ? err.response?.data?.errors : undefined;
            if (!Array.isArray(fieldErrors) || fieldErrors.length === 0) {
                throw error;
            }
            const details = fieldErrors.map((e: { location?: string; error?: string }) => `${e.location || '/'}: ${e.error}`).join('; ');
            const moreErrors = axios.isAxiosError(err) ? err.response?.data?.moreErrors : undefined;
            const more = typeof moreErrors === 'number' && moreErrors > 0 ? `; and ${moreErrors} more` : '';
            throw new HubClientError(error.status, `${error.error}: ${details}${more}`, error.request);
        }
    }

    private requireObject(data: unknown, endpoint: string): object {
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
            throw new HubClientError(0, 'Unexpected response body from CALM Hub: expected a JSON object', endpoint);
        }
        return data;
    }

    /**
     * Lists namespaces.
     * @returns Namespace summaries.
     */
    async listNamespaces(): Promise<HubNamespaceSummary[]> {
        const endpoint = 'GET /api/calm/namespaces';
        try {
            const response = await this.ax.get('/api/calm/namespaces');
            return this.extractValues<HubNamespaceSummary>(response.data, endpoint);
        } catch (err) {
            throw this.wrapError(err, endpoint);
        }
    }

    // ── Extensions ───────────────────────────────────────────────────────────

    /**
     * Lists the extensions that this CALM Hub enabled, in order.
     * @returns The extensions, with only the routes and commands that this Hub can run.
     */
    async listExtensions(): Promise<HubExtension[]> {
        const endpoint = 'GET /api/calm/extensions';
        try {
            const response = await this.ax.get('/api/calm/extensions');
            return this.extractValues<HubExtension>(response.data, endpoint);
        } catch (err) {
            throw this.wrapError(err, endpoint);
        }
    }

    /**
     * Calls a route of an extension through the Hub proxy. On an error reply, the thrown
     * HubClientError carries the reply body as Hub sent it.
     * @param extension The extension, as listExtensions returns it. Its routes keep a filled path from calling another route.
     * @param route The route that the command names.
     * @param input The command input object.
     * @param options The client timeout. When it ends a write, CALM Hub and the extension can still complete the write.
     * @returns The reply status, content type and body.
     */
    async callExtension(
        extension: Pick<HubExtension, 'id' | 'routes'>,
        route: HubExtensionRoute,
        input: Record<string, unknown>,
        options: HubExtensionCallOptions = {}
    ): Promise<HubExtensionResponse> {
        let request: HubExtensionRequest;
        try {
            request = buildExtensionRequest(extension.id, route, input, extension.routes);
        } catch (err) {
            throw new HubClientError(0, (err as Error).message, `${route.method.toUpperCase()} ${extensionProxyPath(extension.id, route.path)}`);
        }
        const endpoint = `${request.method} ${request.path}`;
        try {
            const response = await this.ax.request({
                method: request.method,
                url: request.path,
                params: request.query.length > 0 ? new URLSearchParams(request.query) : undefined,
                data: request.body,
                // Hub refuses a POST with no JSON Content-Type, also with no body (CSRF).
                headers: request.method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
                responseType: 'text',
                transformResponse: (data: unknown) => data,
                timeout: options.timeoutMs ?? 0,
            });
            const contentType = contentTypeOf(response.headers);
            return { status: response.status, contentType, data: parseReply(response.data, contentType) };
        } catch (err) {
            if (axios.isAxiosError(err) && err.response) {
                const status = err.response.status;
                const body = parseReply(err.response.data, contentTypeOf(err.response.headers));
                // An auth gateway can send an empty 401 or 403.
                if (body === '' || body === undefined) {
                    throw new HubClientError(status, EMPTY_REPLY_MESSAGES[status] ?? err.message, endpoint);
                }
                throw new HubClientError(status, replyMessage(body, err.message), endpoint, body);
            }
            if (axios.isAxiosError(err) && WRITE_UNKNOWN_CODES.has(err.code ?? '') && request.method !== 'GET') {
                throw new HubClientError(0, `${err.message}. CALM Hub and the extension can still complete the call, `
                    + 'so check whether the write happened before you send it again', endpoint);
            }
            throw this.wrapError(err, endpoint);
        }
    }

    // ── Domains/Controls ─────────────────────────────────────────────────────

    /**
     * Creates a domain.
     * @param name Domain name.
     * @returns Created domain metadata.
     */
    async createDomain(name: string): Promise<HubDomainCreateResult> {
        const endpoint = '/calm/domains';
        try {
            await this.ax.post(endpoint, { name });
            return { name, location: `${endpoint}/${name}` };
        } catch (err) {
            throw this.wrapError(err, `POST ${endpoint}`);
        }
    }

    /**
     * Lists domains.
     * @returns Domain summaries.
     */
    async listDomains(): Promise<HubDomainSummary[]> {
        const endpoint = '/calm/domains';
        try {
            const response = await this.ax.get(endpoint);
            const names = this.extractValues<string>(response.data, `GET ${endpoint}`);
            return names.map(name => ({ name }));
        } catch (err) {
            throw this.wrapError(err, `GET ${endpoint}`);
        }
    }

    // ── Controls (User Facing API, domain-scoped, name-addressed) ─────────────

    /**
     * Lists the controls in a domain. Each control carries its addressing name (slug) plus id/description.
     * @param domain Domain name.
     * @returns The control summaries, or an empty list if the domain has none.
     */
    async listControls(domain: string): Promise<HubControlSummary[]> {
        const endpoint = `/calm/domains/${domain}/controls`;
        try {
            const response = await this.ax.get(endpoint);
            return this.extractValues<HubControlSummary>(response.data, `GET ${endpoint}`);
        } catch (err) {
            throw this.wrapError(err, `GET ${endpoint}`);
        }
    }

    /**
     * Lists the configurations for a named control. Each configuration carries its addressing name (slug).
     * @param domain Domain name.
     * @param controlName Control name (slug).
     * @returns The configuration summaries, or an empty list if the control has none.
     */
    async listControlConfigurations(domain: string, controlName: string): Promise<HubControlSummary[]> {
        const endpoint = `/calm/domains/${domain}/controls/${controlName}/configurations`;
        try {
            const response = await this.ax.get(endpoint);
            return this.extractValues<HubControlSummary>(response.data, `GET ${endpoint}`);
        } catch (err) {
            throw this.wrapError(err, `GET ${endpoint}`);
        }
    }

    /**
     * Lists the requirement versions for a named control, or [] if the control/requirement does not exist yet.
     * @param domain Domain name.
     * @param controlName Control name (slug).
     */
    async getControlRequirementVersions(domain: string, controlName: string): Promise<string[]> {
        const endpoint = `/calm/domains/${domain}/controls/${controlName}/requirement/versions`;
        try {
            const response = await this.ax.get(endpoint);
            return this.extractValues<string>(response.data, `GET ${endpoint}`);
        } catch (err) {
            if (axios.isAxiosError(err) && err.status === 404) {
                return [];
            }
            throw this.wrapError(err, `GET ${endpoint}`);
        }
    }

    /**
     * Gets a control requirement document at a specific version.
     * @param domain Domain name.
     * @param controlName Control name (slug).
     * @param version Version label.
     */
    async getControlRequirementVersion(domain: string, controlName: string, version: string): Promise<object> {
        const endpoint = `/calm/domains/${domain}/controls/${controlName}/requirement/versions/${version}`;
        try {
            const response = await this.ax.get(endpoint);
            return response.data as object;
        } catch (err) {
            throw this.wrapError(err, `GET ${endpoint}`);
        }
    }

    /**
     * Creates a control requirement version by POSTing the raw document to the versioned endpoint.
     * @param domain Domain name.
     * @param controlName Control name (slug).
     * @param version Version label.
     * @param json Raw requirement document.
     * @returns The location of the created version.
     */
    async createControlRequirementVersion(domain: string, controlName: string, version: string, json: string): Promise<string> {
        const endpoint = `/calm/domains/${domain}/controls/${controlName}/requirement/versions/${version}`;
        try {
            const response = await this.ax.post(endpoint, json);
            return (response.headers.location as string | undefined) ?? endpoint;
        } catch (err) {
            throw this.wrapError(err, `POST ${endpoint}`);
        }
    }

    /**
     * Lists the versions of a named control's configuration, or [] if the configuration does not exist yet.
     * @param domain Domain name.
     * @param controlName Control name (slug).
     * @param configName Configuration name (slug).
     */
    async getControlConfigurationVersions(domain: string, controlName: string, configName: string): Promise<string[]> {
        const endpoint = `/calm/domains/${domain}/controls/${controlName}/configurations/${configName}/versions`;
        try {
            const response = await this.ax.get(endpoint);
            return this.extractValues<string>(response.data, `GET ${endpoint}`);
        } catch (err) {
            if (axios.isAxiosError(err) && err.status === 404) {
                return [];
            }
            throw this.wrapError(err, `GET ${endpoint}`);
        }
    }

    /**
     * Gets a control configuration document at a specific version.
     * @param domain Domain name.
     * @param controlName Control name (slug).
     * @param configName Configuration name (slug).
     * @param version Version label.
     */
    async getControlConfigurationVersion(domain: string, controlName: string, configName: string, version: string): Promise<object> {
        const endpoint = `/calm/domains/${domain}/controls/${controlName}/configurations/${configName}/versions/${version}`;
        try {
            const response = await this.ax.get(endpoint);
            return response.data as object;
        } catch (err) {
            throw this.wrapError(err, `GET ${endpoint}`);
        }
    }

    /**
     * Creates a control configuration version by POSTing the raw document to the versioned endpoint.
     * @param domain Domain name.
     * @param controlName Control name (slug).
     * @param configName Configuration name (slug).
     * @param version Version label.
     * @param json Raw configuration document.
     * @returns The location of the created version.
     */
    async createControlConfigurationVersion(domain: string, controlName: string, configName: string, version: string, json: string): Promise<string> {
        const endpoint = `/calm/domains/${domain}/controls/${controlName}/configurations/${configName}/versions/${version}`;
        try {
            const response = await this.ax.post(endpoint, json);
            return (response.headers.location as string | undefined) ?? endpoint;
        } catch (err) {
            throw this.wrapError(err, `POST ${endpoint}`);
        }
    }

    async getNamespaceMappings(namespace: string, type: ResourceType): Promise<string[]> {
        this.logger.debug(`Getting mappings for namespace=${namespace} with type=${type ?? 'ANY'}`);
        const endpoint = `/calm/namespaces/${namespace}/${type}`;
        try {
            const response = await this.ax.get(endpoint);
            this.logger.debug(`Received mappings response: ${JSON.stringify(response.data)}`);
            const items = this.extractValues<{ customId: string }>(response.data, `GET ${endpoint}`);
            return items.map(item => item.customId);
        } catch (err) {
            throw this.wrapError(err, `GET ${endpoint}`);
        }
    }

    async createMappedResourceVersion(
        metadata: DocumentMetadata,
        json: string): Promise<string> {
        const endpoint = `/calm/namespaces/${metadata.namespace}/${metadata.type}/${metadata.mapping}/versions/${metadata.version}`;

        const actualMetadata = extractDocumentMetadata(json);
        if (!actualMetadata) {
            throw new HubClientError(0, 'Failed to extract document metadata for mapping update', endpoint);
        }
        if (!actualMetadata.version) {
            actualMetadata.version = '1.0.0';
        }
        try {
            validateDocumentId(metadata, actualMetadata);
        } catch(error) {
            throw this.wrapError(error, `POST ${endpoint}`);
        }

        this.logger.debug(`Updating mapped resource in namespace=${metadata.namespace} with mappingId=${metadata.mapping}`);

        try {
            const response = await this.ax.post(endpoint, json);
            this.logger.debug(`Received update mapping response: ${JSON.stringify(response.headers)}`);
            return (response.headers.location as string | undefined) ?? endpoint;
        } catch (err) {
            throw this.wrapError(err, `POST ${endpoint}`);
        }
    }
    
    /**
     * Return the list of versions fo a resource, or [] if none exist.
     * @param namespace The namespace to query
     * @param mappingId The mapping ID to query versions for
     * @param resourceType The resource type that this mapping ID belongs to
     * @returns The list of versions of that resource, or an empty list if the resource doesn't exist
     */
    async getMappedResourceVersions(namespace: string, mappingId: string, resourceType: ResourceType): Promise<string[]> {
        this.logger.debug(`Getting mapped resource versions for namespace=${namespace}, resource type=${resourceType} and mappingId=${mappingId}`);
        const endpoint = `/calm/namespaces/${namespace}/${resourceType}/${mappingId}/versions`;
        try {
            const response = await this.ax.get(endpoint);
            this.logger.debug(`Received mapped resource versions response: ${JSON.stringify(response.data)}`);
            return this.extractValues<string>(response.data, `GET ${endpoint}`);
        } catch (err) {
            if (axios.isAxiosError(err) && err.status === 404) {
                return [];
            }
            throw this.wrapError(err, `GET ${endpoint}`);
        }
    }

    /**
     * Return the latest version of a resource.
     * CALM Hub has no latest-version endpoint, so this reads the last entry of the version list.
     * CALM Hub returns that list in ascending order. It is not sorted again as semver here,
     * because in GitHub storage mode the versions are commit SHAs.
     * @param namespace The namespace to query
     * @param mappingId The mapping ID of the resource
     * @param resourceType The resource type that this mapping ID belongs to
     * @returns The latest version of the resource
     */
    async getMappedResourceLatestVersion(namespace: string, mappingId: string, resourceType: ResourceType): Promise<object> {
        this.logger.debug(`Getting latest version for namespace=${namespace}, resource type=${resourceType} and mappingId=${mappingId}`);
        const versions = await this.getMappedResourceVersions(namespace, mappingId, resourceType);
        const latestVersion = versions[versions.length - 1];
        if (latestVersion === undefined) {
            throw new HubClientError(404, `No versions found for ${resourceType} '${mappingId}' in namespace '${namespace}'`,
                `GET /calm/namespaces/${namespace}/${resourceType}/${mappingId}/versions`);
        }
        return this.getMappedResourceByVersion(namespace, mappingId, latestVersion, resourceType);
    }

    async getMappedResourceByVersion(namespace: string, mappingId: string, version: string, resourceType: ResourceType): Promise<object> {
        this.logger.debug(`Getting version ${version} for namespace=${namespace}, resource type=${resourceType} and mappingId=${mappingId}`);
        const endpoint = `/calm/namespaces/${namespace}/${resourceType}/${mappingId}/versions/${version}`;
        try {
            const response = await this.ax.get(endpoint);
            this.logger.debug(`Received version response: ${JSON.stringify(response.data)}`);
            return response.data as object;
        } catch (err) {
            throw this.wrapError(err, `GET ${endpoint}`);
        }
    }
    
    // ── ADRs (name-based API) ───────────────────────────────────────────────

    /** Lists the slugs of the ADRs in a namespace. */
    async listAdrs(namespace: string): Promise<string[]> {
        return this.getNamespaceMappings(namespace, 'adrs');
    }

    /** Lists the revisions of an ADR in ascending order, or [] if the ADR does not exist. */
    async getAdrRevisions(namespace: string, slug: string): Promise<string[]> {
        return this.getMappedResourceVersions(namespace, slug, 'adrs');
    }

    /**
     * Gets an ADR in `adr.json` format.
     * @param revision The revision to get. Omit it to get the latest revision.
     */
    async getAdr(namespace: string, slug: string, revision?: string): Promise<HubAdrDocument> {
        const endpoint = revision === undefined
            ? `/calm/namespaces/${namespace}/adrs/${slug}`
            : `/calm/namespaces/${namespace}/adrs/${slug}/versions/${revision}`;
        try {
            const response = await this.ax.get(endpoint);
            if (!response.data || typeof response.data !== 'object' || Array.isArray(response.data)) {
                throw new HubClientError(0, 'Unexpected response body from CALM Hub: expected an ADR object', `GET ${endpoint}`);
            }
            return response.data as HubAdrDocument;
        } catch (err) {
            throw this.wrapError(err, `GET ${endpoint}`);
        }
    }

    /** Creates an ADR. CALM Hub assigns the slug from the document's `slug`, or else from its title. */
    async createAdr(namespace: string, adr: HubAdrDocument): Promise<HubAdrWriteResult> {
        return this.writeAdr(`/calm/namespaces/${namespace}/adrs`, adr);
    }

    /** Adds a revision to an existing ADR. */
    async updateAdr(namespace: string, slug: string, adr: HubAdrDocument): Promise<HubAdrWriteResult> {
        return this.writeAdr(`/calm/namespaces/${namespace}/adrs/${slug}`, adr);
    }

    private async writeAdr(endpoint: string, adr: HubAdrDocument): Promise<HubAdrWriteResult> {
        try {
            const response = await this.ax.post(endpoint, adr);
            const location = response.headers.location as string | undefined;
            const match = location ? ADR_LOCATION_PATTERN.exec(location) : null;
            if (!location || !match) {
                throw new HubClientError(0, `CALM Hub did not return the location of the ADR revision (Location: ${location ?? 'absent'})`, `POST ${endpoint}`);
            }
            return { slug: match[1], revision: match[2], location };
        } catch (err) {
            throw this.wrapError(err, `POST ${endpoint}`);
        }
    }

    /**
     * Extracts the `values` array from a Hub list-response body, treating an object with no
     * `values` key (or a genuinely absent body) as a legitimately empty list. Anything else -
     * a string, `null`, an array, or another non-object - is rejected rather than silently
     * swallowed, since a 200 response that doesn't look like Hub JSON is more likely an auth
     * gateway/proxy returning a login page for a failed/expired credential than an actual
     * empty result.
     * @param data Response body.
     * @param endpoint Endpoint label for error context.
     * @returns The extracted values array, or [] when absent.
     */
    private extractValues<T>(data: unknown, endpoint: string): T[] {
        if (data === undefined) {
            return [];
        }
        if (data === null || typeof data !== 'object' || Array.isArray(data)) {
            const bodyHint = typeof data === 'string'
                ? ' - received a string body, which may indicate an auth gateway returned a login page instead of a valid response'
                : ` - received a ${data === null ? 'null' : typeof data} body`;
            throw new HubClientError(0, `Unexpected response body from CALM Hub: expected an object with a "values" array${bodyHint}`, endpoint);
        }
        return (data as { values?: T[] }).values ?? [];
    }

    /**
     * Converts unknown errors into HubClientError with endpoint context.
     * @param err Unknown thrown value.
     * @param endpoint Endpoint label.
     * @returns Normalized Hub client error.
     */
    private wrapError(err: unknown, endpoint: string): HubClientError {
        if (err instanceof HubClientError) return err;
        if (axios.isAxiosError(err) && err.response) {
            const status = err.response.status;
            const body = err.response.data;
            let message: string;
            if (typeof body === 'string') {
                message = body;
            } else if (body && typeof body === 'object' && 'error' in body) {
                message = String((body as { error: string }).error);
            } else {
                message = err.message;
            }
            return new HubClientError(status, message, endpoint);
        }
        return new HubClientError(0, err instanceof Error ? err.message : String(err), endpoint);
    }
}

function contentTypeOf(headers: unknown): string | undefined {
    const value = (headers as Record<string, unknown> | undefined)?.['content-type'];
    return typeof value === 'string' ? value : undefined;
}

function parseReply(data: unknown, contentType: string | undefined): unknown {
    if (typeof data !== 'string' || !contentType || !/[/+]json\b/i.test(contentType)) {
        return data;
    }
    try {
        return JSON.parse(data);
    } catch {
        return data;
    }
}

// The client stopped waiting, or the connection dropped, after it sent the request.
const WRITE_UNKNOWN_CODES = new Set(['ECONNABORTED', 'ETIMEDOUT', 'ECONNRESET']);

const EMPTY_REPLY_MESSAGES: Record<number, string> = {
    401: 'Authentication is required, or the credentials are not valid',
    403: 'Access is denied',
    // Vert.x refuses a request line that is too long with an empty 414. MCP checks the same limit.
    414: 'The path and query are too long for CALM Hub',
};

// Hub sends { error }. An extension can pass through an RFC 9457 problem+json body with a title and a detail.
function replyMessage(body: unknown, fallback: string): string {
    if (typeof body === 'string' && body.trim() !== '') return body;
    if (body && typeof body === 'object') {
        const { error, title, detail } = body as { error?: unknown, title?: unknown, detail?: unknown };
        if (typeof error === 'string') return error;
        const parts = [title, detail].filter((part): part is string => typeof part === 'string' && part !== '');
        if (parts.length > 0) return parts.join(': ');
    }
    return fallback;
}
