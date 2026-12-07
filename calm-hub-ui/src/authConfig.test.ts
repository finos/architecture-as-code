import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { http, HttpResponse } from 'msw';
import { startMswServer } from './test-support/msw-server.js';
import { getAuthConfig, isOidcEnabled, isGitHubMode } from './authConfig.js';

describe('authConfig', () => {
    const { server } = startMswServer();

    beforeEach(() => {
        vi.resetModules();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    describe('fetchAuthConfig', () => {
        it('should fetch config from backend', async () => {
            const mockConfig = {
                oidc: { enabled: true, provider: 'entra-id', authority: 'https://login.microsoft.com/tenant', clientId: 'client-123', scopes: ['openid', 'profile'] },
                databaseMode: 'github',
            };
            server.use(http.get('/api/calm/auth/config', () => HttpResponse.json(mockConfig)));

            const { fetchAuthConfig: fetch } = await import('./authConfig.js');
            const result = await fetch();

            expect(result.oidc.enabled).toBe(true);
            expect(result.oidc.provider).toBe('entra-id');
            expect(result.databaseMode).toBe('github');
        });

        it('should retry once and succeed on transient failure', async () => {
            const mockConfig = {
                oidc: { enabled: true, provider: 'generic-oidc' },
                databaseMode: 'mongo',
            };
            server.use(
                http.get('/api/calm/auth/config', () => HttpResponse.error(), { once: true }),
                http.get('/api/calm/auth/config', () => HttpResponse.json(mockConfig)),
            );

            const { fetchAuthConfig: fetch } = await import('./authConfig.js');
            const result = await fetch();

            expect(result.oidc.enabled).toBe(true);
        });

        it('should throw when both attempts fail', async () => {
            server.use(http.get('/api/calm/auth/config', () => HttpResponse.error()));

            const { fetchAuthConfig: fetch } = await import('./authConfig.js');

            await expect(fetch()).rejects.toThrow('Unable to load authentication configuration');
        });
    });

    describe('getAuthConfig', () => {
        it('should return default config before fetch', () => {
            const config = getAuthConfig();
            expect(config.oidc.enabled).toBe(false);
        });
    });

    describe('isOidcEnabled', () => {
        it('should return false when not fetched', () => {
            expect(isOidcEnabled()).toBe(false);
        });
    });

    describe('isGitHubMode', () => {
        it('should return false when not fetched', () => {
            expect(isGitHubMode()).toBe(false);
        });
    });
});
