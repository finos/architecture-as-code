import { describe, it, expect } from 'vitest';
import { InterfaceService } from './interface-service.js';
import axios from 'axios';
import { http, HttpResponse } from 'msw';
import { startMswServer } from '../test-support/msw-server.js';

const ax = axios.create();
const { server } = startMswServer();

const namespace = 'org.finos';
const interfaceId = '1';
const version = '1.0.0';

describe('InterfaceService', () => {
    const interfaceService = new InterfaceService(ax);

    // ──────────────────────────────────────────────────
    // fetchInterfacesForNamespace
    // ──────────────────────────────────────────────────
    describe('fetchInterfacesForNamespace', () => {
        const expectedInterfaces = [
            { id: '1', name: 'Payment API', description: 'Payment gateway interface' },
            { id: '2', name: 'Auth API', description: 'Authentication interface' },
        ];

        it('should call the correct endpoint and return interfaces', async () => {
            server.use(http.get(`/api/calm/namespaces/${namespace}/interfaces`, () => HttpResponse.json({ values: expectedInterfaces })));

            const result = await interfaceService.fetchInterfacesForNamespace(namespace);
            expect(result).toEqual(expectedInterfaces);
        });

        it('should handle an empty interfaces array', async () => {
            server.use(http.get(`/api/calm/namespaces/${namespace}/interfaces`, () => HttpResponse.json({ values: [] })));

            const result = await interfaceService.fetchInterfacesForNamespace(namespace);
            expect(result).toEqual([]);
        });

        it('should default to empty array when values is missing', async () => {
            server.use(http.get(`/api/calm/namespaces/${namespace}/interfaces`, () => HttpResponse.json({})));

            const result = await interfaceService.fetchInterfacesForNamespace(namespace);
            expect(result).toEqual([]);
        });

        it('should throw an error when backend returns error status', async () => {
            server.use(http.get(`/api/calm/namespaces/${namespace}/interfaces`, () => HttpResponse.json({ message: 'Error' }, { status: 500 })));

            await expect(interfaceService.fetchInterfacesForNamespace(namespace)).rejects.toThrowError();
        });
    });

    // ──────────────────────────────────────────────────
    // fetchInterfaceVersions
    // ──────────────────────────────────────────────────
    describe('fetchInterfaceVersions', () => {
        it('should call the correct endpoint and return versions', async () => {
            const expected = ['1.0.0', '2.0.0'];
            server.use(http.get(`/api/calm/namespaces/${namespace}/interfaces/${interfaceId}/versions`, () => HttpResponse.json({ values: expected })));

            const result = await interfaceService.fetchInterfaceVersions(namespace, interfaceId);
            expect(result).toEqual(expected);
        });

        it('should handle an empty versions array', async () => {
            server.use(http.get(`/api/calm/namespaces/${namespace}/interfaces/${interfaceId}/versions`, () => HttpResponse.json({ values: [] })));

            const result = await interfaceService.fetchInterfaceVersions(namespace, interfaceId);
            expect(result).toEqual([]);
        });

        it('should default to empty array when values is missing', async () => {
            server.use(http.get(`/api/calm/namespaces/${namespace}/interfaces/${interfaceId}/versions`, () => HttpResponse.json({})));

            const result = await interfaceService.fetchInterfaceVersions(namespace, interfaceId);
            expect(result).toEqual([]);
        });

        it('should throw an error when backend returns error status', async () => {
            server.use(http.get(`/api/calm/namespaces/${namespace}/interfaces/${interfaceId}/versions`, () => HttpResponse.json({ message: 'Error' }, { status: 500 })));

            await expect(interfaceService.fetchInterfaceVersions(namespace, interfaceId)).rejects.toThrowError();
        });
    });

    // ──────────────────────────────────────────────────
    // fetchInterfaceForVersion
    // ──────────────────────────────────────────────────
    describe('fetchInterfaceForVersion', () => {
        const interfaceJson = { openapi: '3.0.0', info: { title: 'Payment API', version: '1.0.0' } };

        it('should call the correct endpoint and return the interface JSON', async () => {
            server.use(http.get(`/api/calm/namespaces/${namespace}/interfaces/${interfaceId}/versions/${version}`, () => HttpResponse.json(interfaceJson)));

            const result = await interfaceService.fetchInterfaceForVersion(namespace, interfaceId, version);
            expect(result).toEqual(interfaceJson);
        });

        it('should throw an error when backend returns error status', async () => {
            server.use(http.get(`/api/calm/namespaces/${namespace}/interfaces/${interfaceId}/versions/${version}`, () => HttpResponse.json({ message: 'Error' }, { status: 500 })));

            await expect(interfaceService.fetchInterfaceForVersion(namespace, interfaceId, version)).rejects.toThrowError();
        });
    });
});
