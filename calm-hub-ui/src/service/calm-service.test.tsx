import { describe, expect, it, vi } from 'vitest';
import { CalmService } from './calm-service.js';
import axios from 'axios';
import { http, HttpResponse } from 'msw';
import { startMswServer } from '../test-support/msw-server.js';

const ax = axios.create();
const { server, requests } = startMswServer();
const pathOf = (request: Request) => {
    const { pathname, search } = new URL(request.url);
    return pathname + search;
};

const namespace = 'test-namespace';
const resourceId = '1';
const version = '1.0.0';

describe('CalmService', () => {
    const calmService = new CalmService(ax);

    describe('fetchNamespaces', () => {
        it('should retrieve all namespaces', async () => {
            const expectedNamespaces = [
                {
                    "name": "ns1",
                    "description": "namespace 1"
                },
                {
                    "name": "ns2",
                    "description": "namespace 2"
                },
                {
                    "name": "ns3",
                    "description": "namespace 3"
                }
            ];
            server.use(http.get('/api/calm/namespaces', () => HttpResponse.json({ values: expectedNamespaces })));
            const actual = await calmService.fetchNamespaces();
            expect(actual).toEqual(expectedNamespaces.map(ns => ns.name));
        });

        it('should throw an error when backend returns error status', async () => {
            server.use(http.get('/api/calm/namespaces', () => HttpResponse.json({ message: 'Error' }, { status: 500 })));
            await expect(calmService.fetchNamespaces()).rejects.toThrowError();
        });

        it('should return namespaces in alphabetical order regardless of API response order', async () => {
            server.use(http.get('/api/calm/namespaces', () => HttpResponse.json({
                values: [
                    { name: 'zebra', description: '' },
                    { name: 'apple', description: '' },
                    { name: 'mango', description: '' },
                ],
            })));
            const actual = await calmService.fetchNamespaces();
            expect(actual).toEqual(['apple', 'mango', 'zebra']);
        });
    });

    describe('fetchNamespaceDetails', () => {
        it('should retrieve namespace name and description pairs', async () => {
            const expectedNamespaces = [
                { name: 'ns1', description: 'namespace 1' },
                { name: 'ns2', description: 'namespace 2' },
            ];
            server.use(http.get('/api/calm/namespaces', () => HttpResponse.json({ values: expectedNamespaces })));
            const actual = await calmService.fetchNamespaceDetails();
            expect(actual).toEqual(expectedNamespaces);
        });

        it('should return namespaces in alphabetical order regardless of API response order', async () => {
            server.use(http.get('/api/calm/namespaces', () => HttpResponse.json({
                values: [
                    { name: 'zebra', description: '' },
                    { name: 'apple', description: '' },
                    { name: 'mango', description: '' },
                ],
            })));
            const actual = await calmService.fetchNamespaceDetails();
            expect(actual.map((ns) => ns.name)).toEqual(['apple', 'mango', 'zebra']);
        });

        it('should throw an error when backend returns error status', async () => {
            server.use(http.get('/api/calm/namespaces', () => HttpResponse.json({ message: 'Error' }, { status: 500 })));
            await expect(calmService.fetchNamespaceDetails()).rejects.toThrowError();
        });
    });

    describe('createNamespace', () => {
        it('should post the name and description', async () => {
            server.use(http.post('/api/calm/namespaces', () => new HttpResponse(null, { status: 201 })));
            await expect(calmService.createNamespace('ns1', 'desc')).resolves.toBeUndefined();
            expect(await requests[0].json()).toEqual({ name: 'ns1', description: 'desc' });
        });

        it('should surface the server-provided error message from a JSON error body', async () => {
            server.use(http.post('/api/calm/namespaces', () => HttpResponse.json({ error: 'Namespace already exists' }, { status: 409 })));
            await expect(calmService.createNamespace('ns1', 'desc')).rejects.toThrowError('Namespace already exists');
        });

        it('should surface the server-provided error message from a plain-text error body', async () => {
            server.use(http.post('/api/calm/namespaces', () => HttpResponse.text('Invalid namespace provided: ns1', { status: 404 })));
            await expect(calmService.createNamespace('ns1', 'desc')).rejects.toThrowError('Invalid namespace provided: ns1');
        });

        it('should fall back to a generic error message when the body has no error text', async () => {
            server.use(http.post('/api/calm/namespaces', () => HttpResponse.json({ message: 'unexpected' }, { status: 500 })));
            await expect(calmService.createNamespace('ns1', 'desc')).rejects.toThrowError('Error creating namespace ns1:');
        });
    });

    describe('updateNamespace', () => {
        it('should put the new description', async () => {
            server.use(http.put('/api/calm/namespaces/ns1', () => new HttpResponse(null, { status: 204 })));
            await expect(calmService.updateNamespace('ns1', 'new desc')).resolves.toBeUndefined();
            expect(await requests[0].json()).toEqual({ description: 'new desc' });
        });

        it('should surface the server-provided error message when the namespace is missing', async () => {
            server.use(http.put('/api/calm/namespaces/missing', () => HttpResponse.text('Invalid namespace provided: missing', { status: 404 })));
            await expect(calmService.updateNamespace('missing', 'desc'))
                .rejects.toThrowError('Invalid namespace provided: missing');
        });
    });

    describe('deleteNamespace', () => {
        it('should delete the namespace', async () => {
            server.use(http.delete('/api/calm/namespaces/ns1', () => new HttpResponse(null, { status: 204 })));
            await expect(calmService.deleteNamespace('ns1')).resolves.toBeUndefined();
        });

        it('should surface the server-provided error message when the namespace is not empty', async () => {
            server.use(http.delete('/api/calm/namespaces/ns1', () => new HttpResponse('Namespace ns1 contains resources and cannot be deleted', { status: 409 })));
            await expect(calmService.deleteNamespace('ns1'))
                .rejects.toThrowError('Namespace ns1 contains resources and cannot be deleted');
        });
    });

    describe('fetchDomains', () => {
        it('should retrieve all domains', async () => {
            server.use(http.get('/api/calm/domains', () => HttpResponse.json({ values: ['retail', 'wholesale'] })));
            const actual = await calmService.fetchDomains();
            expect(actual).toEqual(['retail', 'wholesale']);
        });

        it('should return domains in alphabetical order regardless of API response order', async () => {
            server.use(http.get('/api/calm/domains', () => HttpResponse.json({ values: ['wholesale', 'retail'] })));
            const actual = await calmService.fetchDomains();
            expect(actual).toEqual(['retail', 'wholesale']);
        });

        it('should throw an error when backend returns error status', async () => {
            server.use(http.get('/api/calm/domains', () => HttpResponse.json({ message: 'Error' }, { status: 500 })));
            await expect(calmService.fetchDomains()).rejects.toThrowError();
        });
    });

    describe('createDomain', () => {
        it('should post the name', async () => {
            server.use(http.post('/api/calm/domains', () => new HttpResponse(null, { status: 201 })));
            await expect(calmService.createDomain('retail')).resolves.toBeUndefined();
            expect(await requests[0].json()).toEqual({ name: 'retail' });
        });

        it('should surface the server-provided error message on conflict', async () => {
            server.use(http.post('/api/calm/domains', () => HttpResponse.json({ error: 'Domain already exists' }, { status: 409 })));
            await expect(calmService.createDomain('retail')).rejects.toThrowError('Domain already exists');
        });
    });

    describe('deleteDomain', () => {
        it('should delete the domain', async () => {
            server.use(http.delete('/api/calm/domains/retail', () => new HttpResponse(null, { status: 204 })));
            await expect(calmService.deleteDomain('retail')).resolves.toBeUndefined();
        });

        it('should surface the server-provided error message when the domain is not empty', async () => {
            server.use(http.delete('/api/calm/domains/retail', () => new HttpResponse('Domain retail contains controls and cannot be deleted', { status: 409 })));
            await expect(calmService.deleteDomain('retail'))
                .rejects.toThrowError('Domain retail contains controls and cannot be deleted');
        });
    });

    describe('fetchPatternSummaries', () => {
        it('should retrieve pattern summaries for a namespace', async () => {
            const expectedSummaries = [
                { id: '1', name: 'Pattern One', description: 'First' },
                { id: '2', name: 'Pattern Two', description: 'Second' },
            ];
            server.use(http.get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/patterns`, () => HttpResponse.json({
                values: expectedSummaries,
            })));
            const actual = await calmService.fetchPatternSummaries(namespace);
            expect(actual).toEqual(expectedSummaries);
        });

        it('should not send limit/offset params when none are supplied', async () => {
            server.use(http.get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/patterns`, () => HttpResponse.json({
                values: [],
            })));
            await calmService.fetchPatternSummaries(namespace);
            expect(pathOf(requests[0])).toBe(
                `/api/calm/namespaces/${encodeURIComponent(namespace)}/patterns`
            );
        });

        it('should send a limit param when a limit is supplied', async () => {
            server.use(http.get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/patterns?limit=3`, () => HttpResponse.json({
                values: [],
            })));
            await calmService.fetchPatternSummaries(namespace, 3);
            expect(pathOf(requests[0])).toBe(
                `/api/calm/namespaces/${encodeURIComponent(namespace)}/patterns?limit=3`
            );
        });

        it('should send both limit and offset params when supplied', async () => {
            server.use(http.get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/patterns?limit=3&offset=6`, () => HttpResponse.json({
                values: [],
            })));
            await calmService.fetchPatternSummaries(namespace, 3, 6);
            expect(pathOf(requests[0])).toBe(
                `/api/calm/namespaces/${encodeURIComponent(namespace)}/patterns?limit=3&offset=6`
            );
        });

        it('should not send params when only an offset is supplied (backend applies offset only with a limit)', async () => {
            server.use(http.get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/patterns`, () => HttpResponse.json({
                values: [],
            })));
            await calmService.fetchPatternSummaries(namespace, undefined, 6);
            expect(pathOf(requests[0])).toBe(
                `/api/calm/namespaces/${encodeURIComponent(namespace)}/patterns`
            );
        });

        it('should throw an error when backend returns error status', async () => {
            server.use(http.get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/patterns`, () => HttpResponse.json({
                message: 'Error',
            }, { status: 500 })));
            await expect(calmService.fetchPatternSummaries(namespace)).rejects.toThrowError();
        });
    });

    describe('fetchFlowSummaries', () => {
        it('should retrieve flow summaries for a namespace', async () => {
            const expectedSummaries = [
                { id: '10', name: 'Flow One', description: 'First' },
                { id: '20', name: 'Flow Two', description: 'Second' },
            ];
            server.use(http.get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/flows`, () => HttpResponse.json({
                values: expectedSummaries,
            })));
            const actual = await calmService.fetchFlowSummaries(namespace);
            expect(actual).toEqual(expectedSummaries);
        });

        it('should throw an error when backend returns error status', async () => {
            server.use(http.get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/flows`, () => HttpResponse.json({
                message: 'Error',
            }, { status: 500 })));
            await expect(calmService.fetchFlowSummaries(namespace)).rejects.toThrowError();
        });
    });

    describe('fetchArchitectureSummaries', () => {
        it('should retrieve architecture summaries for a namespace', async () => {
            const expectedSummaries = [
                { id: '5', name: 'Arch One', description: 'First' },
                { id: '6', name: 'Arch Two', description: 'Second' },
            ];
            server.use(http.get(`/api/calm/namespaces/${namespace}/architectures`, () => HttpResponse.json({
                values: expectedSummaries,
            })));
            const actual = await calmService.fetchArchitectureSummaries(namespace);
            expect(actual).toEqual(expectedSummaries);
        });

        it('should not send limit/offset params when none are supplied', async () => {
            server.use(http.get(`/api/calm/namespaces/${namespace}/architectures`, () => HttpResponse.json({
                values: [],
            })));
            await calmService.fetchArchitectureSummaries(namespace);
            expect(pathOf(requests[0])).toBe(
                `/api/calm/namespaces/${namespace}/architectures`
            );
        });

        it('should send a limit param when a limit is supplied', async () => {
            server.use(http.get(`/api/calm/namespaces/${namespace}/architectures?limit=3`, () => HttpResponse.json({
                values: [],
            })));
            await calmService.fetchArchitectureSummaries(namespace, 3);
            expect(pathOf(requests[0])).toBe(
                `/api/calm/namespaces/${namespace}/architectures?limit=3`
            );
        });

        it('should send both limit and offset params when supplied', async () => {
            server.use(http.get(`/api/calm/namespaces/${namespace}/architectures?limit=3&offset=6`, () => HttpResponse.json({
                values: [],
            })));
            await calmService.fetchArchitectureSummaries(namespace, 3, 6);
            expect(pathOf(requests[0])).toBe(
                `/api/calm/namespaces/${namespace}/architectures?limit=3&offset=6`
            );
        });

        it('should not send params when only an offset is supplied (backend applies offset only with a limit)', async () => {
            server.use(http.get(`/api/calm/namespaces/${namespace}/architectures`, () => HttpResponse.json({
                values: [],
            })));
            await calmService.fetchArchitectureSummaries(namespace, undefined, 6);
            expect(pathOf(requests[0])).toBe(
                `/api/calm/namespaces/${namespace}/architectures`
            );
        });

        it('should throw an error when backend returns error status', async () => {
            server.use(http.get(`/api/calm/namespaces/${namespace}/architectures`, () => HttpResponse.json({
                message: 'Error',
            }, { status: 500 })));
            await expect(
                calmService.fetchArchitectureSummaries(namespace)
            ).rejects.toThrowError();
        });
    });

    describe('fetchPatternVersions', () => {
        it('should retrieve versions for a pattern', async () => {
            const expectedVersions = ['1.0.0', '2.0.0'];
            server.use(http.get(`/api/calm/namespaces/${namespace}/patterns/${resourceId}/versions`, () => HttpResponse.json({
                values: expectedVersions,
            })));
            const actual = await calmService.fetchPatternVersions(namespace, resourceId);
            expect(actual).toEqual(expectedVersions);
        });

        it('should throw an error when backend returns error status', async () => {
            server.use(http.get(`/api/calm/namespaces/${namespace}/patterns/${resourceId}/versions`, () => HttpResponse.json({ message: 'Error' }, { status: 500 })));
            await expect(
                calmService.fetchPatternVersions(namespace, resourceId)
            ).rejects.toThrowError();
        });
    });

    describe('fetchFlowVersions', () => {
        it('should retrieve versions for a flow', async () => {
            const expectedVersions = ['1.0.0', '2.0.0'];
            server.use(http.get(`/api/calm/namespaces/${namespace}/flows/${resourceId}/versions`, () => HttpResponse.json({
                values: expectedVersions,
            })));
            const actual = await calmService.fetchFlowVersions(namespace, resourceId);
            expect(actual).toEqual(expectedVersions);
        });

        it('should throw an error when backend returns error status', async () => {
            server.use(http.get(`/api/calm/namespaces/${namespace}/flows/${resourceId}/versions`, () => HttpResponse.json({ message: 'Error' }, { status: 500 })));
            await expect(
                calmService.fetchFlowVersions(namespace, resourceId)
            ).rejects.toThrowError();
        });
    });

    describe('fetchArchitectureVersions', () => {
        it('should retrieve versions for an architecture', async () => {
            const expectedVersions = ['1.0.0', '2.0.0'];
            server.use(http.get(`/api/calm/namespaces/${namespace}/architectures/${resourceId}/versions`, () => HttpResponse.json({ values: expectedVersions })));
            const actual = await calmService.fetchArchitectureVersions(namespace, resourceId);
            expect(actual).toEqual(expectedVersions);
        });

        it('should throw an error when backend returns error status', async () => {
            server.use(http.get(`/api/calm/namespaces/${namespace}/architectures/${resourceId}/versions`, () => HttpResponse.json({ message: 'Error' }, { status: 500 })));
            await expect(
                calmService.fetchArchitectureVersions(namespace, resourceId)
            ).rejects.toThrowError();
        });
    });

    describe('fetchPattern', () => {
        it('should retrieve a specific pattern', async () => {
            const responseData = { nodes: [], relationships: [] };
            server.use(http.get(`/api/calm/namespaces/${namespace}/patterns/${resourceId}/versions/${version}`, () => HttpResponse.json(responseData)));
            const actual = await calmService.fetchPattern(namespace, resourceId, version);
            expect(actual).toEqual({
                id: resourceId,
                version: version,
                calmType: 'Patterns',
                name: namespace,
                data: responseData,
            });
        });

        it('should throw an error when backend returns error status', async () => {
            server.use(http.get(`/api/calm/namespaces/${namespace}/patterns/${resourceId}/versions/${version}`, () => HttpResponse.json({ message: 'Error' }, { status: 500 })));
            await expect(
                calmService.fetchPattern(namespace, resourceId, version)
            ).rejects.toThrowError();
        });
    });

    describe('fetchFlow', () => {
        it('should retrieve a specific flow', async () => {
            const responseData = { nodes: [], relationships: [] };
            server.use(http.get(`/api/calm/namespaces/${namespace}/flows/${resourceId}/versions/${version}`, () => HttpResponse.json(responseData)));
            const actual = await calmService.fetchFlow(namespace, resourceId, version);
            expect(actual).toEqual({
                id: resourceId,
                version: version,
                calmType: 'Flows',
                name: namespace,
                data: responseData,
            });
        });

        it('should throw an error when backend returns error status', async () => {
            server.use(http.get(`/api/calm/namespaces/${namespace}/flows/${resourceId}/versions/${version}`, () => HttpResponse.json({ message: 'Error' }, { status: 500 })));
            await expect(
                calmService.fetchFlow(namespace, resourceId, version)
            ).rejects.toThrowError();
        });
    });

    describe('fetchArchitecture', () => {
        it('should retrieve a specific architecture', async () => {
            const responseData = { nodes: [], relationships: [] };
            server.use(http.get(`/api/calm/namespaces/${namespace}/architectures/${resourceId}/versions/${version}`, () => HttpResponse.json(responseData)));
            const actual = await calmService.fetchArchitecture(namespace, resourceId, version);
            expect(actual).toEqual({
                id: resourceId,
                version: version,
                calmType: 'Architectures',
                name: namespace,
                data: responseData,
            });
        });

        it('should throw an error when backend returns error status', async () => {
            server.use(http.get(`/api/calm/namespaces/${namespace}/architectures/${resourceId}/versions/${version}`, () => HttpResponse.json({ message: 'Error' }, { status: 500 })));
            await expect(
                calmService.fetchArchitecture(namespace, resourceId, version)
            ).rejects.toThrowError();
        });
    });

    describe('fetchStandardSummaries', () => {
        it('should retrieve standard summaries for a namespace', async () => {
            const expectedSummaries = [
                { id: '10', name: 'Standard One', description: 'First' },
                { id: '20', name: 'Standard Two', description: 'Second' },
            ];
            server.use(http.get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/standards`, () => HttpResponse.json({
                values: expectedSummaries,
            })));
            const actual = await calmService.fetchStandardSummaries(namespace);
            expect(actual).toEqual(expectedSummaries);
        });

        it('should throw an error when backend returns error status', async () => {
            server.use(http.get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/standards`, () => HttpResponse.json({
                message: 'Error',
            }, { status: 500 })));
            await expect(calmService.fetchStandardSummaries(namespace)).rejects.toThrowError();
        });
    });

    describe('fetchStandardVersions', () => {
        it('should retrieve versions for a standard', async () => {
            const expectedVersions = ['1.0.0', '2.0.0'];
            server.use(http.get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/standards/${resourceId}/versions`, () => HttpResponse.json({
                values: expectedVersions,
            })));
            const actual = await calmService.fetchStandardVersions(namespace, resourceId);
            expect(actual).toEqual(expectedVersions);
        });

        it('should throw an error when backend returns error status', async () => {
            server.use(http.get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/standards/${resourceId}/versions`, () => HttpResponse.json({ message: 'Error' }, { status: 500 })));
            await expect(
                calmService.fetchStandardVersions(namespace, resourceId)
            ).rejects.toThrowError();
        });
    });

    describe('fetchStandard', () => {
        it('should retrieve a specific standard', async () => {
            const responseData = { nodes: [], relationships: [] };
            server.use(http.get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/standards/${resourceId}/versions/${version}`, () => HttpResponse.json(responseData)));
            const actual = await calmService.fetchStandard(namespace, resourceId, version);
            expect(actual).toEqual({
                id: resourceId,
                version: version,
                calmType: 'Standards',
                name: namespace,
                data: responseData,
            });
        });

        it('should throw an error when backend returns error status', async () => {
            server.use(http.get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/standards/${resourceId}/versions/${version}`, () => HttpResponse.json({ message: 'Error' }, { status: 500 })));
            await expect(
                calmService.fetchStandard(namespace, resourceId, version)
            ).rejects.toThrowError();
        });
    });

    describe('fetchArchitectureTimeline', () => {
        const timelineDoc = {
            'current-moment': '1.1.0',
            moments: [
                { 'unique-id': '1.0.0', 'node-type': 'moment', name: '1.0.0', description: 'first' },
            ],
        };

        it('should retrieve the implied timeline for an architecture', async () => {
            server.use(http.get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/architectures/${encodeURIComponent(resourceId)}/timeline`, () => HttpResponse.json(timelineDoc)));
            const actual = await calmService.fetchArchitectureTimeline(namespace, resourceId);
            expect(actual).toEqual(timelineDoc);
        });

        it('should throw an error when backend returns error status', async () => {
            server.use(http.get(`/api/calm/namespaces/${encodeURIComponent(namespace)}/architectures/${encodeURIComponent(resourceId)}/timeline`, () => HttpResponse.json({ message: 'Error' }, { status: 500 })));
            await expect(
                calmService.fetchArchitectureTimeline(namespace, resourceId)
            ).rejects.toThrowError();
        });
    });

    describe('fetchDecoratorValues', () => {
        it('should retrieve decorator values for a namespace', async () => {
            const decorators = [
                {
                    schema: 'https://calm.finos.org/standards/deployment/1.0/deployment.decorator.standard.json',
                    uniqueId: 'dec-1',
                    type: 'deployment',
                    target: ['/api/calm/namespaces/my-namespace/architectures/my-arch/versions/1-0-0'],
                    appliesTo: ['node-a'],
                    data: {
                        status: 'completed',
                        'start-time': '2024-01-01T10:00:00Z',
                        'end-time': '2024-01-01T10:05:00Z',
                    },
                },
                {
                    schema: 'https://calm.finos.org/standards/deployment/1.0/deployment.decorator.standard.json',
                    uniqueId: 'dec-2',
                    type: 'deployment',
                    target: ['/api/calm/namespaces/my-namespace/architectures/my-arch/versions/1-0-0'],
                    appliesTo: ['node-b'],
                    data: {
                        status: 'failed',
                        'start-time': '2024-01-01T11:00:00Z',
                        'end-time': '2024-01-01T11:02:00Z',
                    },
                },
            ];
            server.use(http.get(`/api/calm/namespaces/${namespace}/decorators/values`, () => HttpResponse.json({
                values: decorators,
            })));
            const actual = await calmService.fetchDecoratorValues(namespace);
            expect(actual).toEqual(decorators);
        });

        it('should pass target and type query params when provided', async () => {
            const decorators = [{
                schema: 'https://calm.finos.org/standards/deployment/1.0/deployment.decorator.standard.json',
                uniqueId: 'dec-1',
                type: 'deployment',
                target: ['/api/calm/namespaces/my-namespace/architectures/my-arch/versions/1-0-0'],
                appliesTo: ['node-a'],
                data: {
                    status: 'completed',
                    'start-time': '2024-01-01T10:00:00Z',
                    'end-time': '2024-01-01T10:05:00Z',
                },
            }];
            server.use(http.get(`/api/calm/namespaces/${namespace}/decorators/values?target=node-a&type=deployment`, () => HttpResponse.json({
                values: decorators,
            })));
            const actual = await calmService.fetchDecoratorValues(namespace, 'node-a', 'deployment');
            expect(actual).toEqual(decorators);
        });

        it('should return an empty array when backend returns error status', async () => {
            server.use(http.get(`/api/calm/namespaces/${namespace}/decorators/values`, () => HttpResponse.json({
                message: 'Error',
            }, { status: 500 })));
            const actual = await calmService.fetchDecoratorValues(namespace);
            expect(actual).toEqual([]);
        });
    });

    describe('fetchMappings', () => {
        it('should retrieve all named resources for a type in a namespace', async () => {
            const mappings = [
                { namespace: 'test-namespace', customId: 'api-gateway', resourceType: 'PATTERN', numericId: 1 },
                { namespace: 'test-namespace', customId: 'other-pattern', resourceType: 'PATTERN', numericId: 2 },
            ];
            server.use(http.get('/calm/namespaces/test-namespace/patterns', () => HttpResponse.json({ values: mappings })));
            const actual = await calmService.fetchMappings(namespace, 'PATTERN');
            expect(actual).toEqual(mappings);
        });

        it('should return empty array when no type provided', async () => {
            const actual = await calmService.fetchMappings(namespace);
            expect(actual).toEqual([]);
        });

        it('should return empty array on error', async () => {
            server.use(http.get('/calm/namespaces/test-namespace/patterns', () => HttpResponse.json({ message: 'Error' }, { status: 500 })));
            const actual = await calmService.fetchMappings(namespace, 'PATTERN');
            expect(actual).toEqual([]);
        });
    });

    describe('fetchVersionsByCustomId', () => {
        it('should retrieve versions for a custom ID', async () => {
            const versions = ['1.0.0', '1.1.0'];
            server.use(http.get('/calm/namespaces/test-namespace/patterns/api-gateway/versions', () => HttpResponse.json({ values: versions })));
            const actual = await calmService.fetchVersionsByCustomId(namespace, 'api-gateway', 'Patterns');
            expect(actual).toEqual(versions);
        });

        it('should throw an error when backend returns error status', async () => {
            server.use(http.get('/calm/namespaces/test-namespace/patterns/api-gateway/versions', () => HttpResponse.json({ message: 'Not found' }, { status: 404 })));
            await expect(calmService.fetchVersionsByCustomId(namespace, 'api-gateway', 'Patterns')).rejects.toThrowError();
        });
    });

    describe('fetchResourceByCustomId', () => {
        it('should retrieve a resource by custom ID and version', async () => {
            const resourceData = { name: 'API Gateway Pattern' };
            server.use(http.get('/calm/namespaces/test-namespace/patterns/api-gateway/versions/1.0.0', () => HttpResponse.json(resourceData)));
            const actual = await calmService.fetchResourceByCustomId(namespace, 'api-gateway', '1.0.0', 'Patterns');
            expect(actual).toEqual({
                id: 'api-gateway',
                version: '1.0.0',
                calmType: 'Patterns',
                name: namespace,
                data: resourceData,
            });
        });

        it('should throw an error when backend returns error status', async () => {
            server.use(http.get('/calm/namespaces/test-namespace/patterns/api-gateway/versions/1.0.0', () => HttpResponse.json({ message: 'Not found' }, { status: 404 })));
            await expect(calmService.fetchResourceByCustomId(namespace, 'api-gateway', '1.0.0', 'Patterns')).rejects.toThrowError();
        });
    });

    describe('resolveArchitectureTargets', () => {
        it('builds the architecture and version targets from a numeric id without calling mappings', async () => {
            expect(await calmService.resolveArchitectureTargets(namespace, '7', '1.1.0'))
                .toEqual({
                    architectureTarget: `/api/calm/namespaces/${namespace}/architectures/7`,
                    versionTarget: `/api/calm/namespaces/${namespace}/architectures/7/versions/1-1-0`,
                });
            expect(requests).toHaveLength(0);
        });

        it('resolves a slug to its numeric id through the mappings', async () => {
            server.use(http.get(`/calm/namespaces/${namespace}/architectures`, () => HttpResponse.json({ values: [{ namespace, customId: 'my-arch', resourceType: 'ARCHITECTURE', id: '42', numericId: 42 }] })));
            expect(await calmService.resolveArchitectureTargets(namespace, 'my-arch', '1.0.0'))
                .toEqual({
                    architectureTarget: `/api/calm/namespaces/${namespace}/architectures/42`,
                    versionTarget: `/api/calm/namespaces/${namespace}/architectures/42/versions/1-0-0`,
                });
        });

        it('resolves a slug in GitHub mode from the string id without a numeric id', async () => {
            server.use(http.get(`/calm/namespaces/${namespace}/architectures`, () => HttpResponse.json({ values: [{ namespace, customId: 'my-arch', resourceType: 'ARCHITECTURE', id: 'my-arch' }] })));
            expect(await calmService.resolveArchitectureTargets(namespace, 'my-arch', '1.0.0'))
                .toEqual({
                    architectureTarget: `/api/calm/namespaces/${namespace}/architectures/my-arch`,
                    versionTarget: `/api/calm/namespaces/${namespace}/architectures/my-arch/versions/1-0-0`,
                });
        });

        it('returns undefined when the slug cannot be resolved', async () => {
            server.use(http.get(`/calm/namespaces/${namespace}/architectures`, () => HttpResponse.json({ values: [] })));
            expect(await calmService.resolveArchitectureTargets(namespace, 'unknown-slug', '1.0.0')).toBeUndefined();
        });

        it.each([500, 401])('rejects when the mappings request fails with %i', async (status) => {
            server.use(http.get(`/calm/namespaces/${namespace}/architectures`, () => new HttpResponse(null, { status })));
            await expect(calmService.resolveArchitectureTargets(namespace, 'my-arch', '1.0.0')).rejects.toThrow();
        });
    });

    describe('fetchDecoratorsForTarget', () => {
        const target = `/api/calm/namespaces/${namespace}/architectures/7/versions/1-1-0`;
        const url = `/api/calm/namespaces/${namespace}/decorators/values?target=${encodeURIComponent(target)}`;

        it('drops entries that are not objects', async () => {
            const decorator = { uniqueId: 'dec-1', target: [target], appliesTo: ['node-a'], data: {} };
            server.use(http.get(url, () => HttpResponse.json({ values: [decorator, null, 'text', 3] })));

            expect(await calmService.fetchDecoratorsForTarget(namespace, target)).toEqual([decorator]);
        });

        it('returns an empty array when values is not an array', async () => {
            server.use(http.get(url, () => HttpResponse.json({ values: { uniqueId: 'dec-1' } })));

            expect(await calmService.fetchDecoratorsForTarget(namespace, target)).toEqual([]);
        });

        it('returns an empty array when the response has no values', async () => {
            server.use(http.get(url, () => HttpResponse.json({})));

            expect(await calmService.fetchDecoratorsForTarget(namespace, target)).toEqual([]);
        });


        it('fetches the decorators of one type for an exact version target', async () => {
            const values = [{ uniqueId: 'eval-1', type: 'control-evaluation', target: [target], appliesTo: ['trade-api'], data: { status: 'not-met' } }];
            server.use(http.get(`/api/calm/namespaces/${namespace}/decorators/values?target=${encodeURIComponent(target)}&type=control-evaluation`, () => HttpResponse.json({ values })));
            expect(await calmService.fetchDecoratorsForTarget(namespace, target, 'control-evaluation')).toEqual(values);
        });

        it('fetches the decorators of every type when no type is given', async () => {
            const values = [{ uniqueId: 'dep-1', type: 'deployment', target: [target], appliesTo: ['trade-api'], data: { status: 'failed' } }];
            server.use(http.get(`/api/calm/namespaces/${namespace}/decorators/values?target=${encodeURIComponent(target)}`, () => HttpResponse.json({ values })));
            expect(await calmService.fetchDecoratorsForTarget(namespace, target)).toEqual(values);
        });

        it('rejects without logging when the hub fails, so a failed refresh is not mistaken for none', async () => {
            const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
            server.use(http.get(new RegExp('/decorators/values'), () => new HttpResponse(null, { status: 500 })));
            await expect(calmService.fetchDecoratorsForTarget(namespace, target, 'deployment')).rejects.toThrow(/deployment/);
            await expect(calmService.fetchDecoratorsForTarget(namespace, target)).rejects.toThrow(/all decorators/);
            expect(consoleError).not.toHaveBeenCalled();
            consoleError.mockRestore();
        });
    });

    describe('path encoding', () => {
        const ns = 'ns/a';
        const id = 'id#1';
        const ver = '1.0?x';
        const base = '/api/calm/namespaces/ns%2Fa';

        it.each([
            ['fetchPatternVersions', () => calmService.fetchPatternVersions(ns, id), `${base}/patterns/id%231/versions`],
            ['fetchFlowVersions', () => calmService.fetchFlowVersions(ns, id), `${base}/flows/id%231/versions`],
            ['fetchArchitectureVersions', () => calmService.fetchArchitectureVersions(ns, id), `${base}/architectures/id%231/versions`],
            ['fetchStandardVersions', () => calmService.fetchStandardVersions(ns, id), `${base}/standards/id%231/versions`],
            ['fetchPattern', () => calmService.fetchPattern(ns, id, ver), `${base}/patterns/id%231/versions/1.0%3Fx`],
            ['fetchFlow', () => calmService.fetchFlow(ns, id, ver), `${base}/flows/id%231/versions/1.0%3Fx`],
            ['fetchArchitecture', () => calmService.fetchArchitecture(ns, id, ver), `${base}/architectures/id%231/versions/1.0%3Fx`],
            ['fetchStandard', () => calmService.fetchStandard(ns, id, ver), `${base}/standards/id%231/versions/1.0%3Fx`],
        ])('%s encodes each path segment', async (_name, call, url) => {
            server.use(http.get(url, () => HttpResponse.json({ values: [] })));
            await expect(call()).resolves.toBeDefined();
            expect(pathOf(requests[0])).toBe(url);
        });
    });
});
