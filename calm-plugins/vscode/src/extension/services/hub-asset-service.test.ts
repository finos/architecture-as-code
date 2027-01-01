import { describe, it, expect, beforeEach, vi } from 'vitest';
import { HubAssetService } from './hub-asset-service';
import { HubClient } from './hub-client';

function createMockClient(): HubClient {
    return {
        getNamespaces: vi.fn(),
        getResources: vi.fn(),
        getVersions: vi.fn(),
        getResourceAtVersion: vi.fn(),
        getAdrs: vi.fn().mockResolvedValue([]),
    } as unknown as HubClient;
}

describe('HubAssetService', () => {
    let service: HubAssetService;
    let mockClient: HubClient;

    beforeEach(() => {
        mockClient = createMockClient();
        service = new HubAssetService(mockClient);
    });

    describe('refresh', () => {
        it('fetches standard nodes for each namespace', async () => {
            (mockClient.getNamespaces as ReturnType<typeof vi.fn>).mockResolvedValue([
                { name: 'finos' },
                { name: 'acme' },
            ]);
            (mockClient.getResources as ReturnType<typeof vi.fn>).mockImplementation(
                (ns: string, type: string) => {
                    if (ns === 'finos' && type === 'standards') {
                        return Promise.resolve([
                            { uniqueId: 'microservice', name: 'Microservice', id: '1' },
                        ]);
                    }
                    if (ns === 'acme' && type === 'standards') {
                        return Promise.resolve([
                            { uniqueId: 'api-gateway', name: 'API Gateway', id: '3' },
                        ]);
                    }
                    return Promise.resolve([]);
                }
            );
            (mockClient.getVersions as ReturnType<typeof vi.fn>).mockImplementation(
                (_ns: string, _type: string, _name: string) => {
                    return Promise.resolve(['sha-1', 'sha-2', 'sha-latest']);
                }
            );

            const namespaces = await service.refresh();

            expect(namespaces).toHaveLength(2);
            expect(namespaces[0].name).toBe('finos');
            expect(namespaces[0].standardNodes).toHaveLength(1);
            expect(namespaces[0].standardNodes[0]).toEqual(
                expect.objectContaining({
                    id: 'microservice',
                    name: 'Microservice',
                    namespace: 'finos',
                    sha: 'sha-latest',
                    versions: ['sha-1', 'sha-2', 'sha-latest'],
                    nodeType: 'service',
                })
            );
            expect(namespaces[1].name).toBe('acme');
            expect(namespaces[1].standardNodes).toHaveLength(1);
        });

        it('carries string ids and tags into version and content reads', async () => {
            (mockClient.getNamespaces as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'finos' }]);
            (mockClient.getResources as ReturnType<typeof vi.fn>).mockImplementation(
                (_ns: string, type: string) => type === 'standards'
                    ? Promise.resolve([{ uniqueId: 'api-gateway', name: 'API Gateway', id: 'aws/prod/api-gateway', tags: { path: 'aws/prod', variant: 'markdown' } }])
                    : Promise.resolve([])
            );
            (mockClient.getVersions as ReturnType<typeof vi.fn>).mockResolvedValue(['v1']);
            (mockClient.getResourceAtVersion as ReturnType<typeof vi.fn>).mockResolvedValue({
                nodes: [{ 'node-type': 'service', name: 'API Gateway' }],
            });

            const namespaces = await service.refresh();
            const node = namespaces[0].standardNodes[0];

            expect(node.hubId).toBe('aws/prod/api-gateway');
            expect(node.tags).toEqual({ path: 'aws/prod', variant: 'markdown' });
            expect(mockClient.getVersions).toHaveBeenCalledWith(
                'finos', 'standards', 'aws/prod/api-gateway', { path: 'aws/prod', variant: 'markdown' }
            );
            expect(mockClient.getResourceAtVersion).toHaveBeenCalledWith(
                'finos', 'standards', 'aws/prod/api-gateway', 'v1', { path: 'aws/prod', variant: 'markdown' }
            );
        });

        it('handles namespace with no standard-nodes gracefully', async () => {
            (mockClient.getNamespaces as ReturnType<typeof vi.fn>).mockResolvedValue([
                { name: 'empty-ns' },
            ]);
            (mockClient.getResources as ReturnType<typeof vi.fn>).mockRejectedValue(
                new Error('Not found')
            );

            const namespaces = await service.refresh();

            expect(namespaces).toHaveLength(1);
            expect(namespaces[0].standardNodes).toHaveLength(0);
            expect(namespaces[0].patterns).toHaveLength(0);
        });

        it('uses latest version (last element) as SHA', async () => {
            (mockClient.getNamespaces as ReturnType<typeof vi.fn>).mockResolvedValue([
                { name: 'ns1' },
            ]);
            (mockClient.getResources as ReturnType<typeof vi.fn>).mockImplementation(
                (_ns: string, type: string) => {
                    if (type === 'standards') {
                        return Promise.resolve([
                            { uniqueId: 'svc', name: 'Service', id: '1' },
                        ]);
                    }
                    return Promise.resolve([]);
                }
            );
            (mockClient.getVersions as ReturnType<typeof vi.fn>).mockResolvedValue([
                'v1',
                'v2',
                'v3-latest',
            ]);

            const namespaces = await service.refresh();

            expect(namespaces[0].standardNodes[0].sha).toBe('v3-latest');
        });

        it('sets sha to undefined when no versions exist', async () => {
            (mockClient.getNamespaces as ReturnType<typeof vi.fn>).mockResolvedValue([
                { name: 'ns1' },
            ]);
            (mockClient.getResources as ReturnType<typeof vi.fn>).mockImplementation(
                (_ns: string, type: string) => {
                    if (type === 'standards') {
                        return Promise.resolve([
                            { uniqueId: 'svc', name: 'Service', id: '1' },
                        ]);
                    }
                    return Promise.resolve([]);
                }
            );
            (mockClient.getVersions as ReturnType<typeof vi.fn>).mockResolvedValue([]);

            const namespaces = await service.refresh();

            expect(namespaces[0].standardNodes[0].sha).toBeUndefined();
        });
    });

    describe('getNamespaces', () => {
        it('returns empty array before refresh', () => {
            expect(service.getNamespaces()).toEqual([]);
        });

        it('returns cached namespaces after refresh', async () => {
            (mockClient.getNamespaces as ReturnType<typeof vi.fn>).mockResolvedValue([
                { name: 'ns1' },
            ]);
            (mockClient.getResources as ReturnType<typeof vi.fn>).mockResolvedValue([]);

            await service.refresh();

            expect(service.getNamespaces()).toHaveLength(1);
            expect(service.getNamespaces()[0].name).toBe('ns1');
        });
    });

    describe('getAllStandardNodes', () => {
        const one = () => {
            (mockClient.getNamespaces as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'ns1' }]);
            (mockClient.getResources as ReturnType<typeof vi.fn>).mockImplementation(async (_ns: string, type: string) =>
                type === 'standards' ? [{ uniqueId: 'a', name: 'A', id: '1' }] : []);
            (mockClient.getVersions as ReturnType<typeof vi.fn>).mockResolvedValue(['v1']);
        };

        it('does not list a Standard that it cannot read', async () => {
            one();
            (mockClient.getResourceAtVersion as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('offline'));

            await service.refresh();

            expect(service.getAllStandardNodes(['ns1'])).toEqual([]);
        });

        it('reads a cache that other rules made again', async () => {
            one();
            (mockClient.getResourceAtVersion as ReturnType<typeof vi.fn>).mockResolvedValue({ properties: {} });
            service.loadFromCache([{
                name: 'ns1',
                patterns: [],
                standardNodes: [{ id: 'a', name: 'A', controls: {}, sha: 'v1', namespace: 'ns1', template: { 'node-type': 'service' } }],
            }]);

            await service.deltaRefresh();

            expect(service.getAllStandardNodes(['ns1'])).toEqual([]);
        });

        it.each([
            ['a node Standard', { default: { 'node-type': 'service' } }, 1],
            ['a one-node architecture', { nodes: [{ 'node-type': 'database' }] }, 1],
            ['a schema without a default', { properties: {} }, 0],
            ['a one-node architecture without a node-type', { nodes: [{ name: 'x' }] }, 0],
            ['a default without a node-type', { default: { decorators: [] } }, 0],
            ['an architecture of two nodes', { nodes: [{ 'node-type': 'a' }, { 'node-type': 'b' }] }, 0],
        ])('lists %s %#', async (_name, content, count) => {
            (mockClient.getNamespaces as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'ns1' }]);
            (mockClient.getResources as ReturnType<typeof vi.fn>).mockImplementation(async (_ns: string, type: string) =>
                type === 'standards' ? [{ uniqueId: 'a', name: 'A', id: '1' }] : []);
            (mockClient.getVersions as ReturnType<typeof vi.fn>).mockResolvedValue(['v1']);
            (mockClient.getResourceAtVersion as ReturnType<typeof vi.fn>).mockResolvedValue(content);

            await service.refresh();

            expect(service.getAllStandardNodes(['ns1'])).toHaveLength(count);
            expect(service.getNamespaces()[0].standardNodes).toHaveLength(1);
        });

        it('returns flattened blocks from all namespaces', async () => {
            (mockClient.getNamespaces as ReturnType<typeof vi.fn>).mockResolvedValue([
                { name: 'ns1' },
                { name: 'ns2' },
            ]);
            (mockClient.getResources as ReturnType<typeof vi.fn>).mockImplementation(
                (ns: string, type: string) => {
                    if (type === 'standards') {
                        return Promise.resolve([
                            { uniqueId: `${ns}-block`, name: `${ns} Block`, id: '1' },
                        ]);
                    }
                    return Promise.resolve([]);
                }
            );
            (mockClient.getVersions as ReturnType<typeof vi.fn>).mockResolvedValue(['v1']);
            (mockClient.getResourceAtVersion as ReturnType<typeof vi.fn>).mockResolvedValue({ default: { 'node-type': 'service' } });

            await service.refresh();

            const blocks = service.getAllStandardNodes(["ns1", "ns2"]);
            expect(blocks).toHaveLength(2);
            expect(blocks[0].namespace).toBe('ns1');
            expect(blocks[1].namespace).toBe('ns2');
        });

        it('filters to selected namespaces only', async () => {
            (mockClient.getNamespaces as ReturnType<typeof vi.fn>).mockResolvedValue([
                { name: 'ns1' },
                { name: 'ns2' },
            ]);
            (mockClient.getResources as ReturnType<typeof vi.fn>).mockImplementation(
                (ns: string, type: string) => {
                    if (type === 'standards') {
                        return Promise.resolve([
                            { uniqueId: `${ns}-block`, name: `${ns} Block`, id: '1' },
                        ]);
                    }
                    return Promise.resolve([]);
                }
            );
            (mockClient.getVersions as ReturnType<typeof vi.fn>).mockResolvedValue(['v1']);
            (mockClient.getResourceAtVersion as ReturnType<typeof vi.fn>).mockResolvedValue({ default: { 'node-type': 'service' } });

            await service.refresh();

            const filtered = service.getAllStandardNodes(["ns1"]);
            expect(filtered).toHaveLength(1);
            expect(filtered[0].namespace).toBe('ns1');
        });
    });

    describe('getAllPatterns', () => {
        it('returns flattened patterns from selected namespaces', async () => {
            (mockClient.getNamespaces as ReturnType<typeof vi.fn>).mockResolvedValue([
                { name: 'ns1' },
            ]);
            (mockClient.getResources as ReturnType<typeof vi.fn>).mockImplementation(
                (_ns: string, type: string) => {
                    if (type === 'patterns') {
                        return Promise.resolve([
                            { uniqueId: 'api-pattern', name: 'API Pattern', id: '1' },
                        ]);
                    }
                    return Promise.resolve([]);
                }
            );
            (mockClient.getVersions as ReturnType<typeof vi.fn>).mockResolvedValue(['sha-1']);
            (mockClient.getResourceAtVersion as ReturnType<typeof vi.fn>).mockResolvedValue({
                title: 'API Gateway Pattern',
                description: 'A standard API gateway topology',
                category: 'networking',
                properties: { nodes: { prefixItems: [] }, relationships: { prefixItems: [] } },
            });

            await service.refresh();

            const patterns = service.getAllPatterns(['ns1']);
            expect(patterns).toHaveLength(1);
            expect(patterns[0]).toEqual(expect.objectContaining({
                id: 'api-pattern',
                name: 'API Gateway Pattern',
                description: 'A standard API gateway topology',
                category: 'networking',
            }));
            expect(patterns[0].schema).toBeDefined();
        });

        it('skips patterns with no versions', async () => {
            (mockClient.getNamespaces as ReturnType<typeof vi.fn>).mockResolvedValue([
                { name: 'ns1' },
            ]);
            (mockClient.getResources as ReturnType<typeof vi.fn>).mockImplementation(
                (_ns: string, type: string) => {
                    if (type === 'patterns') {
                        return Promise.resolve([
                            { uniqueId: 'no-version', name: 'No Version', id: '1' },
                        ]);
                    }
                    return Promise.resolve([]);
                }
            );
            (mockClient.getVersions as ReturnType<typeof vi.fn>).mockResolvedValue([]);

            await service.refresh();

            expect(service.getAllPatterns(['ns1'])).toHaveLength(0);
        });

        it('handles namespace with no patterns gracefully', async () => {
            (mockClient.getNamespaces as ReturnType<typeof vi.fn>).mockResolvedValue([
                { name: 'ns1' },
            ]);
            (mockClient.getResources as ReturnType<typeof vi.fn>).mockRejectedValue(
                new Error('Not found')
            );

            const namespaces = await service.refresh();

            expect(namespaces[0].patterns).toHaveLength(0);
        });

        it('uses namespace name as category fallback', async () => {
            (mockClient.getNamespaces as ReturnType<typeof vi.fn>).mockResolvedValue([
                { name: 'finos' },
            ]);
            (mockClient.getResources as ReturnType<typeof vi.fn>).mockImplementation(
                (_ns: string, type: string) => {
                    if (type === 'patterns') {
                        return Promise.resolve([
                            { uniqueId: 'minimal', name: 'Minimal', id: '1' },
                        ]);
                    }
                    return Promise.resolve([]);
                }
            );
            (mockClient.getVersions as ReturnType<typeof vi.fn>).mockResolvedValue(['v1']);
            (mockClient.getResourceAtVersion as ReturnType<typeof vi.fn>).mockResolvedValue({
                title: 'Minimal Pattern',
                properties: {},
            });

            await service.refresh();

            const patterns = service.getAllPatterns(['finos']);
            expect(patterns[0].category).toBe('finos');
        });
    });

    describe('controls extraction and version pinning', () => {
        it('extracts controls from the fetched standard content', async () => {
            (mockClient.getNamespaces as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'ns1' }]);
            (mockClient.getResources as ReturnType<typeof vi.fn>).mockImplementation(
                (_ns: string, type: string) => {
                    if (type === 'standards') return Promise.resolve([{ uniqueId: 'svc', name: 'Service', id: '1' }]);
                    return Promise.resolve([]);
                }
            );
            (mockClient.getVersions as ReturnType<typeof vi.fn>).mockResolvedValue(['sha1']);
            (mockClient.getResourceAtVersion as ReturnType<typeof vi.fn>).mockResolvedValue({
                nodes: [{
                    'node-type': 'service',
                    name: 'My Service',
                    controls: {
                        'encryption': {
                            description: 'Encryption',
                            requirements: [{ 'requirement-url': 'domain:controls:encrypt' }],
                        },
                    },
                }],
            });
            // resolveControlId and getRequirementVersions for version pinning
            (mockClient as any).resolveControlId = vi.fn().mockResolvedValue({ id: '10', domain: 'domain' });
            (mockClient as any).getRequirementVersions = vi.fn().mockResolvedValue(['v1', 'v2']);

            const namespaces = await service.refresh();
            const controls = namespaces[0].standardNodes[0].controls as Record<string, any>;

            expect(controls.encryption).toBeDefined();
            expect(controls.encryption.requirements[0]['requirement-url']).toBe('domain:controls:encrypt@v2');
        });

        it('uses hubIdentity tags when pinning a Hub control version', async () => {
            const tags = { path: 'aws/prod', variant: 'markdown' };
            (mockClient.getNamespaces as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'ns1' }]);
            (mockClient.getResources as ReturnType<typeof vi.fn>).mockImplementation(
                (_ns: string, type: string) =>
                    Promise.resolve(type === 'standards' ? [{ uniqueId: 'svc', name: 'Svc', id: '1' }] : [])
            );
            (mockClient.getVersions as ReturnType<typeof vi.fn>).mockResolvedValue(['sha1']);
            (mockClient.getResourceAtVersion as ReturnType<typeof vi.fn>).mockResolvedValue({
                nodes: [{
                    'node-type': 'service',
                    controls: {
                        'encrypt': {
                            requirements: [{ 'requirement-url': 'domain:controls:encrypt' }],
                            hubIdentity: { domain: 'domain', controlName: 'encrypt', hubId: 'aws/prod/encrypt', ...tags },
                        },
                    },
                }],
            });
            (mockClient as any).resolveControlId = vi.fn();
            (mockClient as any).getRequirementVersions = vi.fn().mockResolvedValue(['v1']);

            await service.refresh();

            expect((mockClient as any).getRequirementVersions)
                .toHaveBeenCalledWith('domain', 'aws/prod/encrypt', tags);
            expect((mockClient as any).resolveControlId).not.toHaveBeenCalled();
        });

        it('keeps unversioned CURIE when version lookup fails', async () => {
            (mockClient.getNamespaces as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'ns1' }]);
            (mockClient.getResources as ReturnType<typeof vi.fn>).mockImplementation(
                (_ns: string, type: string) => {
                    if (type === 'standards') return Promise.resolve([{ uniqueId: 'svc', name: 'Svc', id: '1' }]);
                    return Promise.resolve([]);
                }
            );
            (mockClient.getVersions as ReturnType<typeof vi.fn>).mockResolvedValue(['sha1']);
            (mockClient.getResourceAtVersion as ReturnType<typeof vi.fn>).mockResolvedValue({
                nodes: [{
                    'node-type': 'service',
                    controls: {
                        'ctrl': { requirements: [{ 'requirement-url': 'domain:controls:x' }] },
                    },
                }],
            });
            (mockClient as any).resolveControlId = vi.fn().mockRejectedValue(new Error('not found'));

            const namespaces = await service.refresh();
            const controls = namespaces[0].standardNodes[0].controls as Record<string, any>;
            expect(controls.ctrl.requirements[0]['requirement-url']).toBe('domain:controls:x');
        });

        it('skips already-versioned CURIEs', async () => {
            (mockClient.getNamespaces as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'ns1' }]);
            (mockClient.getResources as ReturnType<typeof vi.fn>).mockImplementation(
                (_ns: string, type: string) => {
                    if (type === 'standards') return Promise.resolve([{ uniqueId: 'svc', name: 'Svc', id: '1' }]);
                    return Promise.resolve([]);
                }
            );
            (mockClient.getVersions as ReturnType<typeof vi.fn>).mockResolvedValue(['sha1']);
            (mockClient.getResourceAtVersion as ReturnType<typeof vi.fn>).mockResolvedValue({
                nodes: [{
                    'node-type': 'service',
                    controls: {
                        'ctrl': { requirements: [{ 'requirement-url': 'domain:controls:x@v1' }] },
                    },
                }],
            });
            (mockClient as any).resolveControlId = vi.fn();

            const namespaces = await service.refresh();
            const controls = namespaces[0].standardNodes[0].controls as Record<string, any>;
            expect(controls.ctrl.requirements[0]['requirement-url']).toBe('domain:controls:x@v1');
            expect((mockClient as any).resolveControlId).not.toHaveBeenCalled();
        });
    });

    describe('deltaRefresh', () => {
        it('returns changed: false when cached SHAs match live versions', async () => {
            service.loadFromCache([{
                name: 'ns1',
                standardNodes: [{ id: 'svc', name: 'Svc', controls: {}, nodeType: 'service', namespace: 'ns1', template: null, sha: 'sha1', hubId: '1' }],
                rules: 2,
                patterns: [],
            }]);

            (mockClient.getNamespaces as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'ns1' }]);
            (mockClient.getResources as ReturnType<typeof vi.fn>).mockImplementation(
                (_ns: string, type: string) => {
                    if (type === 'standards') return Promise.resolve([{ uniqueId: 'svc', name: 'Svc', id: '1' }]);
                    return Promise.resolve([]);
                }
            );
            (mockClient.getVersions as ReturnType<typeof vi.fn>).mockResolvedValue(['sha1']);

            const { changed } = await service.deltaRefresh();
            expect(changed).toBe(false);
        });

        it('reads the whole node again for a cache that has none', async () => {
            service.loadFromCache([{
                name: 'ns1',
                standardNodes: [{ id: 'svc', name: 'Svc', controls: {}, nodeType: 'service', namespace: 'ns1', sha: 'sha1', hubId: '1' }],
                patterns: [],
            }]);
            const node = { 'node-type': 'service', name: 'Svc', owner: 'payments' };
            (mockClient.getNamespaces as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'ns1' }]);
            (mockClient.getResources as ReturnType<typeof vi.fn>).mockImplementation(
                (_ns: string, type: string) =>
                    Promise.resolve(type === 'standards' ? [{ uniqueId: 'svc', name: 'Svc', id: '1' }] : [])
            );
            (mockClient.getVersions as ReturnType<typeof vi.fn>).mockResolvedValue(['sha1']);
            (mockClient.getResourceAtVersion as ReturnType<typeof vi.fn>).mockResolvedValue({ nodes: [node] });

            const { changed } = await service.deltaRefresh();

            expect(changed).toBe(true);
            expect(service.getNamespaces()[0].standardNodes[0].template).toEqual(node);
        });

        it('reads the node from the `default` of a node Standard', async () => {
            const node = { 'node-type': 'database', name: 'Ledger', owner: 'payments' };
            (mockClient.getNamespaces as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'ns1' }]);
            (mockClient.getResources as ReturnType<typeof vi.fn>).mockImplementation(
                (_ns: string, type: string) =>
                    Promise.resolve(type === 'standards' ? [{ uniqueId: 'svc', name: 'Svc', id: '1' }] : [])
            );
            (mockClient.getVersions as ReturnType<typeof vi.fn>).mockResolvedValue(['sha1']);
            (mockClient.getResourceAtVersion as ReturnType<typeof vi.fn>).mockResolvedValue({ title: 'T', default: node });

            const [namespace] = await service.refresh();

            expect(namespace!.standardNodes[0]).toMatchObject({ name: 'Ledger', nodeType: 'database', template: node });
        });

        it.each([
            [{ title: 'Title', default: { 'node-type': 'service', name: 7 } }, 'Title', 'service'],
            [{ title: 7, nodes: [{ 'node-type': 7, name: ['x'] }] }, 'Svc', 'service'],
        ])('takes only strings for the palette from %j', async (content, name, nodeType) => {
            (mockClient.getNamespaces as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'ns1' }]);
            (mockClient.getResources as ReturnType<typeof vi.fn>).mockImplementation(
                (_ns: string, type: string) =>
                    Promise.resolve(type === 'standards' ? [{ uniqueId: 'svc', name: 'Svc', id: '1' }] : [])
            );
            (mockClient.getVersions as ReturnType<typeof vi.fn>).mockResolvedValue(['sha1']);
            (mockClient.getResourceAtVersion as ReturnType<typeof vi.fn>).mockResolvedValue(content);

            const [namespace] = await service.refresh();

            expect(namespace!.standardNodes[0]).toMatchObject({ name, nodeType });
        });

        it('returns changed: true when a standard has a new version', async () => {
            service.loadFromCache([{
                name: 'ns1',
                standardNodes: [{ id: 'svc', name: 'Svc', controls: {}, nodeType: 'service', namespace: 'ns1', template: null, sha: 'sha1', hubId: '1' }],
                patterns: [],
            }]);

            (mockClient.getNamespaces as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'ns1' }]);
            (mockClient.getResources as ReturnType<typeof vi.fn>).mockImplementation(
                (_ns: string, type: string) => {
                    if (type === 'standards') return Promise.resolve([{ uniqueId: 'svc', name: 'Svc', id: '1' }]);
                    return Promise.resolve([]);
                }
            );
            (mockClient.getVersions as ReturnType<typeof vi.fn>).mockResolvedValue(['sha1', 'sha2']);
            (mockClient.getResourceAtVersion as ReturnType<typeof vi.fn>).mockResolvedValue({
                nodes: [{ 'node-type': 'service', name: 'Svc Updated' }],
            });

            const { changed } = await service.deltaRefresh();
            expect(changed).toBe(true);
            expect(service.getNamespaces()[0].standardNodes[0].sha).toBe('sha2');
        });

        it('keeps SHAs separate for same-stem resources in different folders', async () => {
            service.loadFromCache([{
                name: 'ns1',
                standardNodes: [
                    { id: 'api-gateway', name: 'Gateway', controls: {}, nodeType: 'service', namespace: 'ns1', template: null, sha: 'prod-sha', hubId: 'aws/prod/gw', tags: { path: 'aws/prod' } },
                    { id: 'api-gateway', name: 'Gateway', controls: {}, nodeType: 'service', namespace: 'ns1', template: null, sha: 'dev-sha', hubId: 'aws/dev/gw', tags: { path: 'aws/dev' } },
                ],
                rules: 2,
                patterns: [],
            }]);

            (mockClient.getNamespaces as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'ns1' }]);
            (mockClient.getResources as ReturnType<typeof vi.fn>).mockImplementation(
                (_ns: string, type: string) => type === 'standards'
                    ? Promise.resolve([
                        { uniqueId: 'api-gateway', id: 'aws/prod/gw', name: 'Gateway', tags: { path: 'aws/prod' } },
                        { uniqueId: 'api-gateway', id: 'aws/dev/gw', name: 'Gateway', tags: { path: 'aws/dev' } },
                    ])
                    : Promise.resolve([])
            );
            (mockClient.getVersions as ReturnType<typeof vi.fn>).mockImplementation(
                (_ns: string, _type: string, id: string) => Promise.resolve([id === 'aws/dev/gw' ? 'dev-sha' : 'prod-sha'])
            );

            const { changed } = await service.deltaRefresh();
            expect(changed).toBe(false);
            expect(mockClient.getVersions).toHaveBeenCalledWith('ns1', 'standards', 'aws/prod/gw', { path: 'aws/prod' });
            expect(mockClient.getVersions).toHaveBeenCalledWith('ns1', 'standards', 'aws/dev/gw', { path: 'aws/dev' });
        });
    });
});

describe('pinControlVersions with requirements that are not objects', () => {
    it.each([[[null]], [['text']], [{}], ['text']])('leaves %j as it is', async (requirements) => {
        const controls = { c: { requirements } };

        await new HubAssetService(createMockClient()).pinControlVersions(controls);

        expect(controls.c.requirements).toEqual(requirements);
    });
});
