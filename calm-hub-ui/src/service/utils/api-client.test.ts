import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { http, HttpResponse } from 'msw';
import { startMswServer } from '../../test-support/msw-server.js';

vi.mock('../../../authService.js', () => ({
    getAuthHeaders: vi.fn().mockResolvedValue({}),
}));

const mockSetAuthError = vi.fn();
vi.mock('./auth-store.js', () => ({
    authStore: {
        setAuthError: mockSetAuthError,
    },
}));

const mockSetMigrationError = vi.fn();
vi.mock('./migration-store.js', () => ({
    migrationStore: {
        setMigrationError: mockSetMigrationError,
    },
}));

describe('apiClient interceptor', () => {
    const { server } = startMswServer();

    beforeEach(() => {
        vi.clearAllMocks();
    });

    afterEach(() => {
        vi.resetModules();
    });

    it('calls setAuthError(401) on 401', async () => {
        const { apiClient } = await import('./api-client.js');
        server.use(http.get('/test', () => new HttpResponse(null, { status: 401 })));

        await expect(apiClient.get('/test')).rejects.toThrow();
        expect(mockSetAuthError).toHaveBeenCalledWith(401);
    });

    it('calls setAuthError(403) on 403', async () => {
        const { apiClient } = await import('./api-client.js');
        server.use(http.get('/test', () => new HttpResponse(null, { status: 403 })));

        await expect(apiClient.get('/test')).rejects.toThrow();
        expect(mockSetAuthError).toHaveBeenCalledWith(403);
    });

    it('does not call setAuthError for other errors', async () => {
        const { apiClient } = await import('./api-client.js');
        server.use(http.get('/test', () => new HttpResponse(null, { status: 500 })));

        await expect(apiClient.get('/test')).rejects.toThrow();
        expect(mockSetAuthError).not.toHaveBeenCalled();
    });

    it('passes through successful responses unchanged', async () => {
        const { apiClient } = await import('./api-client.js');
        server.use(http.get('/test', () => HttpResponse.json({ ok: true })));

        const res = await apiClient.get('/test');
        expect(res.data).toEqual({ ok: true });
        expect(mockSetAuthError).not.toHaveBeenCalled();
    });

    it('calls setMigrationError with the backend-provided message on 503', async () => {
        const { apiClient } = await import('./api-client.js');
        server.use(http.get('/test', () => HttpResponse.text('CalmHub is applying a schema migration and cannot serve requests right now.', { status: 503 })));

        await expect(apiClient.get('/test')).rejects.toThrow();
        expect(mockSetMigrationError).toHaveBeenCalledWith(
            'CalmHub is applying a schema migration and cannot serve requests right now.'
        );
    });

    it('falls back to a default message on 503 when the body is not usable text', async () => {
        const { apiClient } = await import('./api-client.js');
        server.use(http.get('/test', () => HttpResponse.json({ unexpected: 'shape' }, { status: 503 })));

        await expect(apiClient.get('/test')).rejects.toThrow();
        expect(mockSetMigrationError).toHaveBeenCalledWith('CalmHub is temporarily unavailable. Please try again shortly.');
    });

    it('does not call setMigrationError for other errors', async () => {
        const { apiClient } = await import('./api-client.js');
        server.use(http.get('/test', () => new HttpResponse(null, { status: 500 })));

        await expect(apiClient.get('/test')).rejects.toThrow();
        expect(mockSetMigrationError).not.toHaveBeenCalled();
    });
});
