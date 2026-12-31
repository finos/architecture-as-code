import * as http from 'http';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as vscode from 'vscode';
import { HubAuthService } from './hub-auth-service';
import { HubClient } from './hub-client';

// Mock fetch globally for HubClient
const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

function jsonResponse(data: unknown, status = 200): Response {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => data,
    } as unknown as Response;
}

function createMockSecrets(): vscode.SecretStorage {
    const store = new Map<string, string>();
    return {
        get: vi.fn(async (key: string) => store.get(key)),
        store: vi.fn(async (key: string, value: string) => {
            store.set(key, value);
        }),
        delete: vi.fn(async (key: string) => {
            store.delete(key);
        }),
        onDidChange: vi.fn() as unknown,
    } as unknown as vscode.SecretStorage;
}

describe('HubAuthService', () => {
    let client: HubClient;
    let secrets: vscode.SecretStorage;
    let authService: HubAuthService;

    beforeEach(() => {
        mockFetch.mockReset();
        client = new HubClient('https://hub.example.com');
        secrets = createMockSecrets();
        authService = new HubAuthService(secrets, client, 'https://hub.example.com');
    });

    describe('initialize', () => {
        it('loads stored token and sets auth headers', async () => {
            // Pre-store a token in the mock secret storage
            await secrets.store('calm.hub.token.093a09df', 'stored-token');

            await authService.initialize();

            // The client should have the auth header set; verify by
            // checking that the next authenticated call uses it
            mockFetch.mockResolvedValueOnce(
                jsonResponse({ values: [] })
            );
            await client.getNamespaces();
            expect(mockFetch).toHaveBeenCalledWith(
                expect.any(String),
                expect.objectContaining({
                    headers: expect.objectContaining({
                        Authorization: 'Bearer stored-token',
                    }),
                })
            );
        });

        it('does nothing when no token is stored', async () => {
            await authService.initialize();

            mockFetch.mockResolvedValueOnce(
                jsonResponse({ values: [] })
            );
            await client.getNamespaces();
            expect(mockFetch).toHaveBeenCalledWith(
                expect.any(String),
                expect.objectContaining({
                    headers: expect.not.objectContaining({
                        Authorization: expect.any(String),
                    }),
                })
            );
        });
    });

    describe('discoverAndAuthenticate', () => {
        it('sends no stored token to a Hub that has no sign-in', async () => {
            await secrets.store('calm.hub.token.093a09df', 'stored-token');
            await authService.initialize();
            mockFetch.mockResolvedValue(jsonResponse({ values: [] }));

            await authService.discoverAndAuthenticate();
            await client.getNamespaces();

            expect(mockFetch.mock.lastCall![1].headers).not.toHaveProperty('Authorization');
        });

        it('succeeds without token when auth is disabled', async () => {
            // getAuthConfig call
            mockFetch.mockResolvedValueOnce(
                jsonResponse({ oidc: { enabled: false } })
            );

            const result = await authService.discoverAndAuthenticate();
            expect(result).toBe(true);
            expect(authService.isAuthenticated).toBe(true);
        });

        it('uses stored token when auth is enabled and token is valid', async () => {
            // Pre-store a token
            await secrets.store('calm.hub.token.093a09df', 'valid-token');
            await authService.initialize();

            // getAuthConfig
            mockFetch.mockResolvedValueOnce(
                jsonResponse({ oidc: { enabled: true } })
            );
            // getNamespaces validation call (token works)
            mockFetch.mockResolvedValueOnce(
                jsonResponse({ values: [{ name: 'ns1' }] })
            );

            const result = await authService.discoverAndAuthenticate();
            expect(result).toBe(true);
            expect(authService.isAuthenticated).toBe(true);
            expect(mockFetch).toHaveBeenLastCalledWith(
                'https://hub.example.com/api/calm/namespaces',
                expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer valid-token' }) })
            );
        });

        it('signs in through the Hub, and answers a bad callback without ending the sign-in', async () => {
            mockFetch.mockResolvedValueOnce(jsonResponse({ oidc: { enabled: true } }));
            const opened = new Promise<URL>((resolve) => {
                const openExternal = async (uri: vscode.Uri) => resolve(new URL(String(uri)));
                (vscode as unknown as { env: unknown }).env = { openExternal };
            });
            const signedIn = authService.discoverAndAuthenticate();
            const { searchParams } = await opened;
            const send = (requestPath: string) => new Promise<number | undefined>((resolve, reject) => {
                http.get({ host: '127.0.0.1', port: Number(searchParams.get('port')), path: requestPath, agent: false }, (res) => {
                    res.resume();
                    resolve(res.statusCode);
                }).on('error', reject);
            });

            expect(await send('/callback?token=t&nonce=wrong')).toBe(400);
            expect(await send('//')).toBe(400);
            expect(await send('/callback?error=denied')).toBe(400);
            expect(authService.isAuthenticated).toBe(false);
            expect(await send(`/callback?token=t&nonce=${searchParams.get('nonce')}`)).toBe(200);

            expect(await signedIn).toBe(true);
            expect(authService.isAuthenticated).toBe(true);
        });

        it.each(['stop', 'signOut'] as const)('saves no token when the user signs in after %s', async (end) => {
            mockFetch.mockResolvedValue(jsonResponse({ oidc: { enabled: true } }));
            const opened = Promise.withResolvers<URL>();
            (vscode as unknown as { env: unknown }).env = { openExternal: async (uri: vscode.Uri) => opened.resolve(new URL(String(uri))) };
            const signedIn = authService.discoverAndAuthenticate();
            const { searchParams } = await opened.promise;

            await authService[end]();
            const late = new Promise((resolve, reject) => {
                http.get({ host: '127.0.0.1', port: Number(searchParams.get('port')), path: `/callback?token=t&nonce=${searchParams.get('nonce')}`, agent: false }, resolve).on('error', reject);
            });

            await expect(late).rejects.toThrow('ECONNREFUSED');
            expect(await signedIn).toBe(false);
            expect(secrets.store).not.toHaveBeenCalled();
        });

        it.each(['stop', 'signOut'] as const)('asks for nothing more after %s, also with a stored token', async (end) => {
            await secrets.store('calm.hub.token.093a09df', 'stored-token');
            await authService.initialize();
            const openExternal = vi.fn();
            (vscode as unknown as { env: unknown }).env = { openExternal };
            mockFetch.mockResolvedValue(jsonResponse({ oidc: { enabled: true } }));

            const signedIn = authService.discoverAndAuthenticate();
            await authService[end]();

            expect(await signedIn).toBe(false);
            expect(mockFetch).toHaveBeenCalledOnce();
            expect(openExternal).not.toHaveBeenCalled();
        });

        it('opens no sign-in page when the user disconnects while the Hub checks a stored token', async () => {
            await secrets.store('calm.hub.token.093a09df', 'old-token');
            await authService.initialize();
            const openExternal = vi.fn();
            (vscode as unknown as { env: unknown }).env = { openExternal };
            const check = Promise.withResolvers<Response>();
            mockFetch.mockResolvedValueOnce(jsonResponse({ oidc: { enabled: true } })).mockReturnValueOnce(check.promise);

            const signedIn = authService.discoverAndAuthenticate();
            await vi.waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2));
            await authService.signOut();
            check.resolve(jsonResponse({}, 401));

            expect(await signedIn).toBe(false);
            expect(openExternal).not.toHaveBeenCalled();
        });

        it('rethrows when getAuthConfig throws so the caller can report the cause', async () => {
            mockFetch.mockRejectedValueOnce(new Error('Network error'));

            await expect(authService.discoverAndAuthenticate()).rejects.toThrow('Network error');
        });
    });

    describe('signOut', () => {
        it('clears token and auth headers', async () => {
            await secrets.store('calm.hub.token.093a09df', 'my-token');
            await authService.initialize();

            await authService.signOut();

            expect(secrets.delete).toHaveBeenCalledWith('calm.hub.token.093a09df');
            expect(authService.isAuthenticated).toBe(false);

            // Verify auth headers are cleared
            mockFetch.mockResolvedValueOnce(
                jsonResponse({ values: [] })
            );
            await client.getNamespaces();
            expect(mockFetch).toHaveBeenCalledWith(
                expect.any(String),
                expect.objectContaining({
                    headers: expect.not.objectContaining({
                        Authorization: expect.any(String),
                    }),
                })
            );
        });
    });

    describe('isAuthenticated', () => {
        it('is false initially', () => {
            expect(authService.isAuthenticated).toBe(false);
        });

        it('is true after successful auth with disabled auth', async () => {
            mockFetch.mockResolvedValueOnce(
                jsonResponse({ oidc: { enabled: false } })
            );
            await authService.discoverAndAuthenticate();
            expect(authService.isAuthenticated).toBe(true);
        });
    });
});
