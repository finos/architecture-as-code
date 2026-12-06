import { describe, it, expect } from 'vitest';
import axios from 'axios';
import { UserAccessService } from './user-access-service.js';
import { UserAccess, UserAccessRequest } from '../model/user-access.js';
import { http, HttpResponse } from 'msw';
import { startMswServer } from '../test-support/msw-server.js';

const ax = axios.create();
const { server, requests } = startMswServer();
const service = new UserAccessService(ax);

const namespace = 'finos';
const domain = 'payments';

const grant1: UserAccess = { userAccessId: 1, username: 'alice', permission: 'read', namespace };
const grant2: UserAccess = { userAccessId: 2, username: 'bob', permission: 'write', namespace };
const wildcardGrant: UserAccess = { userAccessId: 3, username: '*', permission: 'read', namespace };
const domainGrant: UserAccess = { userAccessId: 10, username: 'carol', permission: 'admin', domain };


describe('UserAccessService', () => {

    // ──────────────────────────────────────────────────
    // getCurrentUserAccess
    // ──────────────────────────────────────────────────
    describe('getCurrentUserAccess', () => {
        it('returns grants from the current user endpoint', async () => {
            server.use(http.get('/api/calm/user-access/current', () => HttpResponse.json([grant1, wildcardGrant])));

            const result = await service.getCurrentUserAccess();
            expect(result).toEqual([grant1, wildcardGrant]);
        });

        it('returns empty array when response is empty', async () => {
            server.use(http.get('/api/calm/user-access/current', () => HttpResponse.json([])));

            const result = await service.getCurrentUserAccess();
            expect(result).toEqual([]);
        });

        it('returns empty array when response is not an array', async () => {
            server.use(http.get('/api/calm/user-access/current', () => new HttpResponse(null)));

            const result = await service.getCurrentUserAccess();
            expect(result).toEqual([]);
        });

        it('includes wildcard grants in the result', async () => {
            server.use(http.get('/api/calm/user-access/current', () => HttpResponse.json([grant1, wildcardGrant])));

            const result = await service.getCurrentUserAccess();
            expect(result.some((g) => g.username === '*')).toBe(true);
        });

        it('rejects on server error', async () => {
            server.use(http.get('/api/calm/user-access/current', () => new HttpResponse(null, { status: 500 })));

            await expect(service.getCurrentUserAccess()).rejects.toThrow();
        });
    });

    // ──────────────────────────────────────────────────
    // getNamespaceUserAccess
    // ──────────────────────────────────────────────────
    describe('getNamespaceUserAccess', () => {
        it('returns grants for the given namespace', async () => {
            server.use(http.get(`/api/calm/namespaces/${namespace}/user-access`, () => HttpResponse.json([grant1, grant2])));

            const result = await service.getNamespaceUserAccess(namespace);
            expect(result).toEqual([grant1, grant2]);
        });

        it('returns empty array when no grants exist', async () => {
            server.use(http.get(`/api/calm/namespaces/${namespace}/user-access`, () => HttpResponse.json([])));

            const result = await service.getNamespaceUserAccess(namespace);
            expect(result).toEqual([]);
        });

        it('rejects on server error', async () => {
            server.use(http.get(`/api/calm/namespaces/${namespace}/user-access`, () => new HttpResponse(null, { status: 500 })));

            await expect(service.getNamespaceUserAccess(namespace)).rejects.toThrow();
        });
    });

    // ──────────────────────────────────────────────────
    // grantNamespaceAccess
    // ──────────────────────────────────────────────────
    describe('grantNamespaceAccess', () => {
        const request: UserAccessRequest = { username: 'alice', subjectType: 'user', permission: 'read' };

        it('posts to the correct endpoint and resolves void on success', async () => {
            server.use(http.post(`/api/calm/namespaces/${namespace}/user-access`, () => new HttpResponse(null, { status: 201 })));

            await expect(service.grantNamespaceAccess(namespace, request)).resolves.toBeUndefined();
        });

        it('sends the request body', async () => {
            server.use(http.post(`/api/calm/namespaces/${namespace}/user-access`, () => new HttpResponse(null, { status: 201 })));

            await expect(service.grantNamespaceAccess(namespace, request)).resolves.toBeUndefined();
            expect(await requests[0].json()).toEqual(request);
        });

        it('rejects on server error', async () => {
            server.use(http.post(`/api/calm/namespaces/${namespace}/user-access`, () => new HttpResponse(null, { status: 400 })));

            await expect(service.grantNamespaceAccess(namespace, request)).rejects.toThrow();
        });
    });

    // ──────────────────────────────────────────────────
    // revokeNamespaceAccess
    // ──────────────────────────────────────────────────
    describe('revokeNamespaceAccess', () => {
        it('sends DELETE to the correct endpoint', async () => {
            server.use(http.delete(`/api/calm/namespaces/${namespace}/user-access/1`, () => new HttpResponse(null, { status: 204 })));

            await expect(service.revokeNamespaceAccess(namespace, 1)).resolves.toBeUndefined();
        });

        it('rejects when the grant is not found', async () => {
            server.use(http.delete(`/api/calm/namespaces/${namespace}/user-access/999`, () => new HttpResponse(null, { status: 404 })));

            await expect(service.revokeNamespaceAccess(namespace, 999)).rejects.toThrow();
        });
    });

    // ──────────────────────────────────────────────────
    // getDomainUserAccess
    // ──────────────────────────────────────────────────
    describe('getDomainUserAccess', () => {
        it('returns grants for the given domain', async () => {
            server.use(http.get(`/api/calm/domains/${domain}/user-access`, () => HttpResponse.json([domainGrant])));

            const result = await service.getDomainUserAccess(domain);
            expect(result).toEqual([domainGrant]);
        });

        it('returns empty array when response body is not an array', async () => {
            server.use(http.get(`/api/calm/domains/${domain}/user-access`, () => new HttpResponse(null)));

            const result = await service.getDomainUserAccess(domain);
            expect(result).toEqual([]);
        });

        it('rejects on server error', async () => {
            server.use(http.get(`/api/calm/domains/${domain}/user-access`, () => new HttpResponse(null, { status: 500 })));

            await expect(service.getDomainUserAccess(domain)).rejects.toThrow();
        });
    });

    // ──────────────────────────────────────────────────
    // grantDomainAccess
    // ──────────────────────────────────────────────────
    describe('grantDomainAccess', () => {
        const request: UserAccessRequest = { username: 'carol', subjectType: 'user', permission: 'admin' };

        it('posts to the correct endpoint and resolves void on success', async () => {
            server.use(http.post(`/api/calm/domains/${domain}/user-access`, () => new HttpResponse(null, { status: 201 })));

            await expect(service.grantDomainAccess(domain, request)).resolves.toBeUndefined();
        });

        it('rejects on server error', async () => {
            server.use(http.post(`/api/calm/domains/${domain}/user-access`, () => new HttpResponse(null, { status: 400 })));

            await expect(service.grantDomainAccess(domain, request)).rejects.toThrow();
        });
    });

    // ──────────────────────────────────────────────────
    // revokeDomainAccess
    // ──────────────────────────────────────────────────
    describe('revokeDomainAccess', () => {
        it('sends DELETE to the correct endpoint', async () => {
            server.use(http.delete(`/api/calm/domains/${domain}/user-access/10`, () => new HttpResponse(null, { status: 204 })));

            await expect(service.revokeDomainAccess(domain, 10)).resolves.toBeUndefined();
        });

        it('rejects when the grant is not found', async () => {
            server.use(http.delete(`/api/calm/domains/${domain}/user-access/999`, () => new HttpResponse(null, { status: 404 })));

            await expect(service.revokeDomainAccess(domain, 999)).rejects.toThrow();
        });
    });
});
