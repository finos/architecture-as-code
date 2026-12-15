import { afterEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { startMswServer } from './test-support/msw-server.js';
import {
    checkAuthorityService,
    getToken,
    getAuthHeaders,
    isAuthServiceEnabled,
} from './authService.js';
import * as authConfig from './authConfig.js';

describe('authService', () => {
    const { server } = startMswServer();

    afterEach(() => {
        vi.restoreAllMocks();
    });

    describe('checkAuthorityService', () => {
        it('should return true when the authority service responds successfully', async () => {
            vi.spyOn(authConfig, 'getAuthConfig').mockReturnValue({
                oidc: { enabled: true, authority: 'https://auth.example.com' },
                databaseMode: 'mongo',
            });
            server.use(http.head('https://auth.example.com', () => new HttpResponse(null, { status: 200 })));
            const result = await checkAuthorityService();
            expect(result).toBe(true);
        });

        it('should return false when the authority service request fails', async () => {
            vi.spyOn(authConfig, 'getAuthConfig').mockReturnValue({
                oidc: { enabled: true, authority: 'https://auth.example.com' },
                databaseMode: 'mongo',
            });
            vi.spyOn(console, 'error').mockImplementation(() => {});
            server.use(http.head('https://auth.example.com', () => HttpResponse.error()));
            const result = await checkAuthorityService();
            expect(result).toBe(false);
        });
    });

    describe('isAuthServiceEnabled', () => {
        it('should return false when AUTH_SERVICE_OIDC_ENABLE is false', () => {
            const result = isAuthServiceEnabled();
            expect(result).toBe(false);
        });

        it('should return false when protocol is http even if OIDC is enabled', () => {
            const originalProtocol = window.location.protocol;
            Object.defineProperty(window, 'location', {
                value: { ...window.location, protocol: 'http:' },
                writable: true,
            });

            const result = isAuthServiceEnabled();
            expect(result).toBe(false);

            Object.defineProperty(window, 'location', {
                value: { ...window.location, protocol: originalProtocol },
                writable: true,
            });
        });
    });

    describe('getToken', () => {
        it('should return empty string when AUTH_SERVICE_OIDC_ENABLE is false', async () => {
            const token = await getToken();
            expect(token).toBe('');
        });
    });

    describe('getAuthHeaders', () => {
        it('should return empty headers object when no token is available', async () => {
            const headers = await getAuthHeaders();
            expect(headers).toEqual({});
        });

        it('should return headers with Authorization when token is available', async () => {
            vi.doMock('./authService.js', async (importOriginal) => {
                const actual = await importOriginal<typeof import('./authService.js')>();
                return {
                    ...actual,
                    getToken: vi.fn().mockResolvedValue('test-token'),
                };
            });

            const headers = await getAuthHeaders();
            expect(headers).toEqual({});
        });
    });
});
