import { describe, it, expect, afterEach, vi } from 'vitest';
import axios from 'axios';
import { PersonalNamespaceService } from './personal-namespace-service.js';
import { http, HttpResponse } from 'msw';
import { startMswServer } from '../test-support/msw-server.js';

const PATH = '/api/calm/me/namespace';
const ax = axios.create();
const { server } = startMswServer();

describe('PersonalNamespaceService', () => {
    const service = new PersonalNamespaceService(ax);

    afterEach(() => {
        vi.restoreAllMocks();
    });

    describe('fetchPersonalNamespace', () => {
        it.each([
            [{ name: 'users.alice', exists: false, owned: false }, { status: 'available', name: 'users.alice' }],
            [{ name: 'users.alice', exists: true, owned: true }, { status: 'owned', name: 'users.alice' }],
            [{ name: 'users.alice', exists: true, owned: false }, { status: 'taken', name: 'users.alice' }],
        ])('maps %o to a state', async (body, expected) => {
            server.use(http.get(PATH, () => HttpResponse.json(body)));
            await expect(service.fetchPersonalNamespace()).resolves.toEqual(expected);
        });

        it('returns unavailable when the feature is off', async () => {
            server.use(http.get(PATH, () => new HttpResponse(null, { status: 404 })));
            await expect(service.fetchPersonalNamespace()).resolves.toEqual({ status: 'unavailable' });
        });

        it('returns unsupported for a user name that cannot be a segment', async () => {
            server.use(http.get(PATH, () => new HttpResponse(null, { status: 422 })));
            await expect(service.fetchPersonalNamespace()).resolves.toEqual({ status: 'unsupported' });
        });

        it('rejects on any other error', async () => {
            vi.spyOn(console, 'error').mockImplementation(() => {});
            server.use(http.get(PATH, () => new HttpResponse(null, { status: 500 })));
            await expect(service.fetchPersonalNamespace()).rejects.toThrow('Error fetching personal namespace:');
        });

        it('rejects on a network error', async () => {
            vi.spyOn(console, 'error').mockImplementation(() => {});
            server.use(http.get(PATH, () => HttpResponse.error()));
            await expect(service.fetchPersonalNamespace()).rejects.toThrow('Error fetching personal namespace:');
        });
    });

    describe('createPersonalNamespace', () => {
        it.each([201, 200])('returns owned on %i', async (status) => {
            server.use(http.put(PATH, () => HttpResponse.json({ name: 'users.alice', exists: true, owned: true }, { status })));
            await expect(service.createPersonalNamespace()).resolves.toEqual({ status: 'owned', name: 'users.alice' });
        });

        it('reads the state again on 409', async () => {
            server.use(http.put(PATH, () => new HttpResponse(null, { status: 409 })));
            server.use(http.get(PATH, () => HttpResponse.json({ name: 'users.alice', exists: true, owned: false })));
            await expect(service.createPersonalNamespace()).resolves.toEqual({ status: 'taken', name: 'users.alice' });
        });

        it('returns unavailable when the feature is off', async () => {
            server.use(http.put(PATH, () => new HttpResponse(null, { status: 404 })));
            await expect(service.createPersonalNamespace()).resolves.toEqual({ status: 'unavailable' });
        });

        it('returns unsupported on 422', async () => {
            server.use(http.put(PATH, () => new HttpResponse(null, { status: 422 })));
            await expect(service.createPersonalNamespace()).resolves.toEqual({ status: 'unsupported' });
        });

        it('rejects on any other error', async () => {
            vi.spyOn(console, 'error').mockImplementation(() => {});
            server.use(http.put(PATH, () => new HttpResponse(null, { status: 500 })));
            await expect(service.createPersonalNamespace()).rejects.toThrow('Error creating personal namespace:');
        });
    });
});
