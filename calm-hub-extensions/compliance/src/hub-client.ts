import type { CalmArchitectureSchema } from '@finos/calm-models/types';
import { isRecord } from './inputs.js';
import type { HubRequirementSchema } from './mapper.js';
import { requireSegment, requireTarget } from './payload-schemas.js';
import { Problem } from './problem.js';

type Values<T> = { values: T[] };
type Credential = { remoteUser: string } | { bearerToken: string };

export interface HubDecorator {
    uniqueId: string;
    type: string;
    schema?: string;
    targetType?: string[];
    appliesTo?: string[];
    target: string[];
    createdBy?: string;
    data: unknown;
}

const domainPath = '/api/calm/domains/';
const hubPath = /^(?:\/api)?\/calm\/[A-Za-z0-9_./-]*$/;
const requirementPath = /^(?:\/api)?\/calm\/domains\/([\w.-]+)\/controls\/([\w.-]+)\/requirement\/versions\/([\w.-]+)$/;

export class HubClient {
    private readonly origins: Set<string>;
    private readonly hubOrigin: string;

    constructor(private readonly hubUrl: string, private readonly credential: Credential, publicUrl = hubUrl) {
        this.hubOrigin = new URL(hubUrl).origin;
        this.origins = new Set([new URL(hubUrl).origin, new URL(publicUrl).origin]);
    }

    private async request<T>(path: string, method = 'GET', body?: object): Promise<T> {
        // The credential must only go to the Hub, whatever a caller passes in.
        const url = new URL(path, this.hubUrl);
        if (url.origin !== this.hubOrigin || !hubPath.test(url.pathname) || url.pathname.split('/').includes('..')) {
            throw new Problem(400, 'Invalid CALM Hub path');
        }
        const headers = new Headers({ Accept: 'application/json' });
        if ('remoteUser' in this.credential) headers.set('Remote-User', this.credential.remoteUser);
        else headers.set('Authorization', `Bearer ${this.credential.bearerToken}`);
        if (body) headers.set('Content-Type', 'application/json');
        const response = await fetch(url, {
            method, headers, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(10_000),
        });
        if (response.status === 404 && method === 'GET') throw new Problem(404, 'Hub resource not found');
        if (!response.ok) throw new Problem(502, 'CALM Hub rejected the request');
        return response.json() as Promise<T>;
    }

    async architectureTarget(namespace: string, resourceId: string, version: string) {
        requireSegment('namespace', namespace);
        requireSegment('resourceId', resourceId);
        requireSegment('version', version);
        const architectures = `/api/calm/namespaces/${namespace}/architectures`;
        let id = resourceId;
        if (!/^\d+$/.test(id)) {
            const mappings = await this.request<Values<{ customId: string; id: string }>>(architectures.slice('/api'.length));
            id = mappings.values.find(entry => entry.customId === resourceId)?.id ?? '';
            if (!/^\d+$/.test(id)) throw new Problem(404, 'Architecture not found');
        }
        const target = `${architectures}/${id}/versions/${version.replaceAll('.', '-')}`;
        requireTarget(target);
        return target;
    }

    architecture(target: string) {
        return this.request<unknown>(target);
    }

    async decorators(namespace: string, target: string, type: string) {
        requireSegment('namespace', namespace);
        requireTarget(target);
        const base = `/api/calm/namespaces/${namespace}/decorators`;
        const query = new URLSearchParams({ target, type });
        const { values: ids } = await this.request<Values<number>>(`${base}?${query}`);
        const records = await Promise.all(ids.map(async id => ({ id, value: await this.request<HubDecorator>(`${base}/${id}`) })));
        return records.filter(({ value }) => value.target.includes(target)).sort((a, b) => b.id - a.id);
    }

    async saveDecorator(namespace: string, body: object, id?: number) {
        requireSegment('namespace', namespace);
        const base = `/api/calm/namespaces/${namespace}/decorators`;
        return id === undefined ? this.request(base, 'POST', body) : this.request(`${base}/${id}`, 'PUT', body);
    }

    async requirements(architecture: CalmArchitectureSchema, domains: readonly string[]): Promise<HubRequirementSchema[]> {
        const schemas = new Map<string, HubRequirementSchema>();
        const read = async (url: URL, domain: string, control: string, version: string, latest: boolean) => {
            const document = await this.request<unknown>(url.pathname);
            if (!isRecord(document)) throw new Problem(502, 'Invalid requirement schema from CALM Hub');
            const mappings: unknown = document['framework-mappings'];
            const requirementIds = Array.isArray(mappings) ? mappings.flatMap(entry => isRecord(entry)
                && entry.framework === 'FINOS CCC' && typeof entry['requirement-id'] === 'string'
                ? [entry['requirement-id']] : []) : [];
            return { url: url.href, domain, control, version, latest, requirementIds };
        };

        for (const domain of domains) {
            const base = `${domainPath}${encodeURIComponent(domain)}/controls`;
            const { values: controls } = await this.request<Values<{ id: string }>>(base);
            for (const { id } of controls) {
                const control = encodeURIComponent(id);
                const versions = `${base}/${control}/requirement/versions`;
                const { values } = await this.request<Values<string>>(versions);
                const version = values.at(-1);
                if (!version) continue;
                const url = new URL(`${versions}/${encodeURIComponent(version)}`, this.hubUrl);
                schemas.set(url.href, await read(url, domain, id, version, true));
            }
        }

        const exact = new Set([...architecture.nodes ?? [], ...architecture.relationships ?? []]
            .flatMap(element => Object.values(element.controls ?? {}).flatMap(control =>
                control.requirements.map(entry => entry['requirement-url']))));
        for (const reference of exact) {
            if (schemas.has(reference)) continue;
            const url = URL.parse(reference);
            if (!url) continue;
            const match = !url.search && !url.hash && !url.username && !url.password
                && this.origins.has(url.origin) && requirementPath.exec(url.pathname);
            if (!match || !domains.includes(match[1])) continue;
            try {
                const schema = await read(url, match[1], match[2], match[3], false);
                schemas.set(reference, { ...schema, url: reference });
            } catch (error) {
                if (!(error instanceof Problem) || error.status !== 404) throw error;
            }
        }
        return [...schemas.values()];
    }
}
