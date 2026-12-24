import { describe, it, expect, beforeEach } from 'vitest';
import type { Node, Edge } from 'reactflow';
import { applyLayoutFromMetadata, flowToCalm, setLastParsedArch, type CalmArchitecture } from './calm-editor-transformer';
import { relayoutByPath } from './calm-editor-transformer';
import { parseCALMData } from './calm-parser';

describe('flowToCalm - definition-id handling', () => {
    beforeEach(() => {
        setLastParsedArch(null);
    });

    it('writes definition-id and omits controls/metadata for Hub-sourced nodes', () => {
        const nodes: Node[] = [
            {
                id: 'svc-1',
                type: 'service',
                position: { x: 0, y: 0 },
                data: {
                    calmId: 'svc-1',
                    calmType: 'service',
                    label: 'Payment Service',
                    description: 'Handles payments',
                    interfaces: [{ id: 'iface-1', protocol: 'https' }],
                    'definition-id': 'finos:standard-nodes:microservice@abc123',
                },
            },
        ];
        const edges: Edge[] = [];

        const arch = flowToCalm(nodes, edges);

        expect(arch.nodes).toHaveLength(1);
        const calmNode = arch.nodes![0];
        expect(calmNode['definition-id']).toBe(
            'finos:standard-nodes:microservice@abc123'
        );
        expect(calmNode['unique-id']).toBe('svc-1');
        expect(calmNode.name).toBe('Payment Service');
        expect(calmNode.interfaces).toEqual([
            { id: 'iface-1', protocol: 'https' },
        ]);
        // Controls and metadata should NOT be present
        expect(calmNode.controls).toBeUndefined();
        expect(calmNode.metadata).toBeUndefined();
    });

    it('writes controls and metadata for local nodes (no definition-id)', () => {
        const nodes: Node[] = [
            {
                id: 'svc-2',
                type: 'service',
                position: { x: 100, y: 100 },
                data: {
                    calmId: 'svc-2',
                    calmType: 'service',
                    label: 'Local Service',
                    description: 'A locally defined service',
                    interfaces: [],
                    controls: { 'app-id': { description: 'App ID' } },
                    metadata: { 'source-standard-node': 'microservice' },
                },
            },
        ];
        const edges: Edge[] = [];

        const arch = flowToCalm(nodes, edges);

        expect(arch.nodes).toHaveLength(1);
        const calmNode = arch.nodes![0];
        expect(calmNode['definition-id']).toBeUndefined();
        expect(calmNode.controls).toEqual({
            'app-id': { description: 'App ID' },
        });
        expect(calmNode.metadata).toEqual({
            'source-standard-node': 'microservice',
        });
    });

    it('handles a mix of Hub-sourced and local nodes', () => {
        const nodes: Node[] = [
            {
                id: 'hub-node',
                type: 'service',
                position: { x: 0, y: 0 },
                data: {
                    calmId: 'hub-node',
                    calmType: 'service',
                    label: 'Hub Node',
                    description: '',
                    'definition-id': 'acme:standard-nodes:api-gateway@sha256',
                },
            },
            {
                id: 'local-node',
                type: 'database',
                position: { x: 200, y: 0 },
                data: {
                    calmId: 'local-node',
                    calmType: 'database',
                    label: 'Local DB',
                    description: '',
                    controls: { encryption: { description: 'AES256' } },
                    metadata: { 'source-standard-node': 'rds' },
                },
            },
        ];
        const edges: Edge[] = [];

        const arch = flowToCalm(nodes, edges);

        expect(arch.nodes).toHaveLength(2);

        const hubCalm = arch.nodes!.find(
            (n) => n['unique-id'] === 'hub-node'
        )!;
        expect(hubCalm['definition-id']).toBe(
            'acme:standard-nodes:api-gateway@sha256'
        );
        expect(hubCalm.controls).toBeUndefined();
        expect(hubCalm.metadata).toBeUndefined();

        const localCalm = arch.nodes!.find(
            (n) => n['unique-id'] === 'local-node'
        )!;
        expect(localCalm['definition-id']).toBeUndefined();
        expect(localCalm.controls).toEqual({
            encryption: { description: 'AES256' },
        });
        expect(localCalm.metadata).toEqual({
            'source-standard-node': 'rds',
        });
    });

    it('preserves details on Hub-sourced nodes', () => {
        const nodes: Node[] = [
            {
                id: 'n1',
                type: 'system',
                position: { x: 0, y: 0 },
                data: {
                    calmId: 'n1',
                    calmType: 'system',
                    label: 'System',
                    description: '',
                    'definition-id': 'org:standard-nodes:platform@v1',
                    details: { 'detailed-architecture': 'sub-arch.calm.json' },
                },
            },
        ];

        const arch = flowToCalm(nodes, []);
        const calmNode = arch.nodes![0];
        expect(calmNode['definition-id']).toBe(
            'org:standard-nodes:platform@v1'
        );
        expect(calmNode.details).toEqual({
            'detailed-architecture': 'sub-arch.calm.json',
        });
    });

    it('stripResolvedNoise preserves description and config-url on controls', () => {
        const nodes: Node[] = [{
            id: 'svc-hub',
            type: 'service',
            position: { x: 0, y: 0 },
            data: {
                calmId: 'svc-hub',
                calmType: 'service',
                label: 'Hub Service',
                description: 'From Hub',
                'definition-id': 'finos:standard-nodes:svc@abc',
                controls: {
                    'platform--encryption': {
                        description: 'Data at rest encryption',
                        requirements: [{
                            'requirement-url': 'platform:controls:encryption@1.0.0',
                            'config-url': 'https://hub/config.json',
                        }],
                        metadata: { validation: { identity: { controlId: 'encryption' }, properties: {} } },
                    },
                },
            },
        }];

        const arch = flowToCalm(nodes, []);
        const ctrl = arch.nodes![0].controls as Record<string, any>;
        expect(ctrl['platform--encryption'].description).toBe('Data at rest encryption');
        expect(ctrl['platform--encryption'].requirements[0]['config-url']).toBe('https://hub/config.json');
        expect(ctrl['platform--encryption'].requirements[0]['requirement-url']).toBe('platform:controls:encryption@1.0.0');
        expect(ctrl['platform--encryption'].metadata).toBeUndefined();
    });

    it('preserves metadata on definition-id nodes', () => {
        const nodes: Node[] = [{
            id: 'svc-meta',
            type: 'service',
            position: { x: 0, y: 0 },
            data: {
                calmId: 'svc-meta',
                calmType: 'service',
                label: 'Styled Hub Node',
                description: '',
                'definition-id': 'finos:standard-nodes:svc@abc',
                metadata: { 'standard-node-style': { background: '#1c4587' } },
            },
        }];

        const arch = flowToCalm(nodes, []);
        expect(arch.nodes![0].metadata).toEqual({ 'standard-node-style': { background: '#1c4587' } });
    });

    it('drops metadata.validation from local node and architecture controls, keeping other metadata', () => {
        const withCopy = (extra?: Record<string, unknown>) => ({
            requirements: [{ 'requirement-url': './controls/tls.json', config: { 'control-id': 'tls' } }],
            metadata: { validation: { identity: { controlId: 'tls' }, properties: {} }, ...extra },
        });
        const nodes: Node[] = [{
            id: 'svc-local',
            type: 'service',
            position: { x: 0, y: 0 },
            data: {
                calmId: 'svc-local',
                calmType: 'service',
                label: 'Local Service',
                description: '',
                controls: { tls: withCopy(), audit: withCopy({ owner: 'payments' }) },
            },
        }];

        const arch = flowToCalm(nodes, [], { 'doc-tls': withCopy({ owner: 'platform' }) });
        const ctrl = arch.nodes![0].controls as Record<string, any>;
        expect(ctrl.tls.metadata).toBeUndefined();
        expect(ctrl.tls.requirements[0].config).toEqual({ 'control-id': 'tls' });
        expect(ctrl.audit.metadata).toEqual({ owner: 'payments' });
        expect((arch.controls as Record<string, any>)['doc-tls'].metadata).toEqual({ owner: 'platform' });
    });
});

describe('node layout dimensions', () => {
    beforeEach(() => setLastParsedArch(null));

    it('persists and restores resized regular node dimensions', () => {
        const resizedNode: Node = {
            id: 'service-1',
            type: 'service',
            position: { x: 25, y: 40 },
            width: 40,
            height: 40,
            style: { width: 40, height: 40 },
            data: { calmId: 'service-1', calmType: 'service', label: 'API' },
        };

        const architecture = flowToCalm([resizedNode], []);
        const metadata = architecture.metadata as Record<string, unknown>;
        expect((metadata._layout as Record<string, unknown>)['service-1']).toEqual({ x: 25, y: 40, w: 40, h: 40 });

        const restored = applyLayoutFromMetadata([{
            ...resizedNode,
            width: 200,
            height: 80,
            style: { width: 200, height: 80 },
        }], metadata);
        expect(restored[0]).toMatchObject({
            position: { x: 25, y: 40 },
            width: 40,
            height: 40,
            style: { width: 40, height: 40 },
        });
    });

    it('does not save the measured size of a node that the user did not resize, so its label shows after a reload', () => {
        const measured: Node = {
            id: 'service-1',
            type: 'service',
            position: { x: 25, y: 40 },
            width: 40,
            height: 40,
            data: { calmId: 'service-1', calmType: 'service', label: 'API' },
        };

        const metadata = flowToCalm([measured], []).metadata as Record<string, unknown>;
        const restored = applyLayoutFromMetadata([{ ...measured, width: undefined, height: undefined }], metadata);

        expect((metadata._layout as Record<string, unknown>)['service-1']).toEqual({ x: 25, y: 40 });
        expect(restored[0].style).toBeUndefined();
    });

    it('saves the size of a resized node that has a size in pixels', () => {
        const node: Node = {
            id: 'service-1', type: 'service', position: { x: 0, y: 0 }, width: 150, height: 90,
            style: { width: '150px', height: '90px' }, data: { calmId: 'service-1', calmType: 'service', label: 'API' },
        };

        expect((flowToCalm([node], []).metadata as any)._layout['service-1']).toMatchObject({ w: 150, h: 90 });
    });

    it('saves the size of a container that has no style', () => {
        const container: Node = {
            id: 'c-1', type: 'container', position: { x: 0, y: 0 }, width: 400, height: 300,
            data: { calmId: 'c-1', calmType: 'system', label: 'C', containerRole: 'default', containmentType: 'deployed-in' },
        };

        expect((flowToCalm([container], []).metadata as any)._layout['c-1']).toMatchObject({ w: 400, h: 300 });
    });

    it('keeps parser defaults for older layout entries without dimensions', () => {
        const restored = applyLayoutFromMetadata([{
            id: 'service-1',
            type: 'service',
            position: { x: 0, y: 0 },
            width: 200,
            height: 80,
        }], { _layout: { 'service-1': { x: 10, y: 20 } } });

        expect(restored[0]).toMatchObject({ position: { x: 10, y: 20 }, width: 200, height: 80 });
    });
});

describe('flowToCalm - round trip', () => {
    const fullArchitecture = (): CalmArchitecture => ({
        $schema: 'https://calm.finos.org/release/1.2/meta/calm.json',
        'unique-id': 'round-trip',
        name: 'Round trip',
        description: 'Uses each optional field',
        adrs: ['https://example.com/adr/1'],
        nodes: [
            {
                'unique-id': 'cluster',
                'node-type': 'system',
                name: 'Cluster',
                description: 'Holds the services',
                'run-as': 'k8s',
                metadata: { region: 'eu' },
            },
            {
                'unique-id': 'user',
                'node-type': 'actor',
                name: 'User',
                description: 'A person',
            },
            {
                'unique-id': 'api',
                'node-type': 'service',
                name: 'API',
                description: 'Serves requests',
                'development-language': 'TypeScript',
                'data-classification': 'Confidential',
                instance: 'api-1',
                interfaces: [{ 'unique-id': 'api-http', port: 443 }],
                controls: { security: { description: 'TLS', requirements: [{ 'requirement-url': 'https://example.com/tls' }] } },
                details: { 'detailed-architecture': 'https://example.com/api.json' },
                metadata: { owner: 'team-a' },
            },
            {
                'unique-id': 'db',
                'node-type': 'database',
                name: 'DB',
                description: 'Stores data',
                interfaces: [{ 'unique-id': 'db-sql', port: 5432 }],
            },
            {
                'unique-id': 'platform',
                'node-type': 'system',
                name: 'Platform',
                description: 'Groups the services',
            },
            {
                'unique-id': 'worker',
                'node-type': 'service',
                name: 'Worker',
                description: 'Runs jobs',
            },
        ],
        relationships: [
            {
                'unique-id': 'api-db',
                description: 'Reads data',
                protocol: 'JDBC',
                authentication: 'OAuth2',
                'relationship-type': {
                    connects: {
                        source: { node: 'api', interfaces: ['api-http'] },
                        destination: { node: 'db', interfaces: ['db-sql'] },
                    },
                },
                controls: { audit: { description: 'Logged', requirements: [{ 'requirement-url': 'https://example.com/audit' }] } },
                metadata: { 'line-style': 'dashed', criticality: 'high' },
            },
            {
                'unique-id': 'user-api',
                description: 'Calls the API',
                protocol: 'HTTPS',
                'relationship-type': { interacts: { actor: 'user', nodes: ['api', 'db'] } },
                controls: { access: { description: 'SSO', requirements: [{ 'requirement-url': 'https://example.com/sso' }] } },
                metadata: [{ channel: 'web' }],
            },
            {
                'unique-id': 'platform-api',
                description: 'Contains the API',
                'relationship-type': { 'composed-of': { container: 'platform', nodes: ['api'] } },
            },
            {
                'unique-id': 'cluster-contents',
                description: 'Services run in the cluster',
                'relationship-type': { 'deployed-in': { container: 'cluster', nodes: ['db', 'api'] } },
                metadata: { zone: 'a' },
            },
            {
                'unique-id': 'platform-worker',
                description: 'Contains the worker',
                'relationship-type': { 'composed-of': { container: 'platform', nodes: ['worker'] } },
            },
            {
                'unique-id': 'worker-db',
                'relationship-type': { connects: { source: { node: 'worker' }, destination: { node: 'db' } } },
                metadata: { 'line-style': 'solid', routing: 'bezier' },
            },
            {
                'unique-id': 'worker-api',
                'relationship-type': { connects: { source: { node: 'worker' }, destination: { node: 'api' } } },
                metadata: {},
            },
            {
                'unique-id': 'api-pending',
                description: 'Destination not chosen yet',
                'relationship-type': { connects: { source: { node: 'api' }, destination: { interfaces: ['db-sql'] } } },
            },
            {
                'unique-id': 'api-observes-db',
                description: 'Custom type',
                'relationship-type': { observes: { source: { node: 'api', interfaces: ['api-http'] }, destination: { node: 'db' } } },
            },
        ],
        flows: [{
            'unique-id': 'read-data',
            name: 'Read data',
            description: 'Read data from the database',
            transitions: [{ 'relationship-unique-id': 'api-db', 'sequence-number': 1, description: 'API reads from DB' }],
        }],
        controls: { governance: { description: 'Doc control', requirements: [{ 'requirement-url': 'https://example.com/gov' }] } },
        metadata: { version: '1.0.0' },
    });

    function openCanvas(arch: CalmArchitecture) {
        setLastParsedArch(arch);
        return parseCALMData(arch);
    }

    function withoutLayout(arch: CalmArchitecture): CalmArchitecture {
        const { _layout, ...metadata } = arch.metadata as Record<string, unknown>;
        return { ...arch, metadata };
    }

    const relationship = (arch: CalmArchitecture, id: string) =>
        arch.relationships?.find((r) => r['unique-id'] === id) as Record<string, any>;

    const containedNodes = (arch: CalmArchitecture, id: string) => {
        const rt = relationship(arch, id)['relationship-type'];
        return (rt['deployed-in'] ?? rt['composed-of']).nodes;
    };

    beforeEach(() => {
        setLastParsedArch(null);
    });

    it('writes the same document when the canvas changes nothing', () => {
        const original = fullArchitecture();
        const { nodes, edges } = openCanvas(fullArchitecture());

        const result = flowToCalm(nodes, edges, original.controls as Record<string, unknown>);

        expect(JSON.stringify(withoutLayout(result), null, 2)).toBe(JSON.stringify(original, null, 2));
    });

    it('writes a document that has no relationships', () => {
        const { relationships: _, ...withoutRelationships } = fullArchitecture();
        const { nodes, edges } = openCanvas(withoutRelationships as CalmArchitecture);

        expect(flowToCalm(nodes, edges).nodes).toHaveLength(nodes.length);
    });

    it('writes edited line style and routing into metadata that held their defaults', () => {
        const { nodes, edges } = openCanvas(fullArchitecture());
        const workerDb = edges.find((e) => e.id === 'worker-db')!;
        workerDb.data = { ...workerDb.data, lineStyle: 'dotted' };

        expect(relationship(flowToCalm(nodes, edges), 'worker-db').metadata).toEqual({ _style: { 'line-style': 'dotted' } });
    });

    it('keeps array metadata an array when the line style changes', () => {
        const { nodes, edges } = openCanvas(fullArchitecture());
        for (const edge of edges.filter((e) => e.data.calmRelId === 'user-api')) edge.data = { ...edge.data, lineStyle: 'dotted' };

        const result = flowToCalm(nodes, edges);

        expect(relationship(result, 'user-api').metadata).toEqual([{ channel: 'web', _style: { 'line-style': 'dotted' } }]);
        expect(openCanvas(result).edges.find((e) => e.data.calmRelId === 'user-api')!.data.lineStyle).toBe('dotted');
    });

    describe('a document with no relationships key', () => {
        const nodesOnly = (): CalmArchitecture => {
            const { relationships: _relationships, ...arch } = fullArchitecture();
            return arch;
        };

        it('saves a moved node and does not add the key', () => {
            const { nodes, edges } = openCanvas(nodesOnly());
            nodes[0].position = { x: 500, y: 500 };

            const result = flowToCalm(nodes, edges);

            expect(result).not.toHaveProperty('relationships');
            expect(result.nodes).toHaveLength(nodesOnly().nodes!.length);
            expect((result.metadata as Record<string, any>)._layout[nodes[0].id]).toMatchObject({ x: 500, y: 500 });
        });

        it('adds the key when the canvas draws a relationship', () => {
            const { nodes, edges } = openCanvas(nodesOnly());
            const drawn: Edge = { id: 'api-db', source: 'api', target: 'db' };

            const result = flowToCalm(nodes, [...edges, drawn]);

            expect(relationship(result, 'api-db')['relationship-type'].connects).toMatchObject({
                source: { node: 'api' },
                destination: { node: 'db' },
            });
        });
    });

    describe('a document with no nodes', () => {
        const node = (id: string): Node => ({ id, position: { x: 0, y: 0 }, data: { calmId: id, nodeType: 'service', label: id } });
        const header = { $schema: 'https://calm.finos.org/release/1.3/meta/calm.json', 'unique-id': 'new', name: 'New', adrs: ['https://example.com/adr/1'] };

        it.each([
            ['no nodes key', { ...header }],
            ['an empty nodes array', { ...header, nodes: [] }],
        ])('keeps the other fields when the first node is added to %s', (_name, doc) => {
            setLastParsedArch(doc as CalmArchitecture);

            const result = flowToCalm([node('a')], []);

            expect(result).toMatchObject(header);
            expect(result.nodes!.map((n) => n['unique-id'])).toEqual(['a']);
            expect(result).not.toHaveProperty('relationships');
        });

        it('does not add a nodes key when the canvas stays empty', () => {
            setLastParsedArch({ ...header } as CalmArchitecture);

            expect(flowToCalm([], [])).not.toHaveProperty('nodes');
        });

        it.each([['an array', []], ['a string', 'text'], ['null', null]])('does not keep %s as the document', (_name, value) => {
            setLastParsedArch(value as unknown as CalmArchitecture);

            expect(Object.keys(flowToCalm([node('a')], [])).sort()).toEqual(['metadata', 'nodes', 'relationships']);
        });
    });

    it('applies canvas edits and keeps the other fields', () => {
        const { nodes, edges } = openCanvas(fullArchitecture());
        const api = nodes.find((n) => n.id === 'api')!;
        api.data = { ...api.data, description: 'Edited', details: undefined };
        const apiDb = edges.find((e) => e.id === 'api-db')!;
        apiDb.data = { ...apiDb.data, protocol: 'TLS' };

        const result = flowToCalm(nodes, edges);

        const apiNode = result.nodes!.find((n) => n['unique-id'] === 'api')!;
        expect(apiNode.description).toBe('Edited');
        expect(apiNode.details).toBeUndefined();
        expect(apiNode['development-language']).toBe('TypeScript');
        const rel = relationship(result, 'api-db');
        expect(rel.protocol).toBe('TLS');
        expect(rel.authentication).toBe('OAuth2');
        expect(rel['relationship-type'].connects.source.interfaces).toEqual(['api-http']);
    });

    it('removes the interfaces of an end that is connected to a different node', () => {
        const { nodes, edges } = openCanvas(fullArchitecture());
        const apiDb = edges.find((e) => e.id === 'api-db')!;
        apiDb.target = 'cluster';

        const ends = relationship(flowToCalm(nodes, edges), 'api-db')['relationship-type'].connects;

        expect(ends.source).toEqual({ node: 'api', interfaces: ['api-http'] });
        expect(ends.destination).toEqual({ node: 'cluster' });
    });

    it('keeps relationships that the canvas does not draw, and removes deleted edges', () => {
        const { nodes, edges } = openCanvas(fullArchitecture());

        const result = flowToCalm(nodes, edges.filter((e) => e.id !== 'api-db'));

        expect(relationship(result, 'api-pending')).toEqual(relationship(fullArchitecture(), 'api-pending'));
        expect(relationship(result, 'api-db')).toBeUndefined();
    });

    it('keeps the fields of the reverse relationship of a bidirectional edge', () => {
        const arch = fullArchitecture();
        const { 'unique-id': _id, 'relationship-type': _type, authentication: _auth, ...editedFields } = arch.relationships![0];
        arch.relationships!.push({
            'unique-id': 'db-api',
            authentication: 'mTLS',
            'relationship-type': {
                connects: { source: { node: 'db', interfaces: ['db-sql'] }, destination: { node: 'api' } },
            },
            ...editedFields,
        });
        const { nodes, edges } = openCanvas(arch);
        expect(edges.find((e) => e.id === 'api-db')!.data.calmReverseRelId).toBe('db-api');

        const reverse = relationship(flowToCalm(nodes, edges), 'db-api');

        expect(reverse.authentication).toBe('mTLS');
        expect(reverse['relationship-type'].connects.source).toEqual({ node: 'db', interfaces: ['db-sql'] });
    });

    it('keeps the metadata of each relationship of a bidirectional edge', () => {
        const arch = fullArchitecture();
        arch.relationships!.push({
            'unique-id': 'db-worker',
            'relationship-type': { connects: { source: { node: 'db' }, destination: { node: 'worker' } } },
        });
        const original = JSON.parse(JSON.stringify(arch));
        const { nodes, edges } = openCanvas(arch);
        expect(edges.find((e) => e.id === 'worker-db')!.data.calmReverseRelId).toBe('db-worker');

        const result = flowToCalm(nodes, edges, original.controls);

        expect(JSON.stringify(withoutLayout(result), null, 2)).toBe(JSON.stringify(original, null, 2));
    });

    it('keeps the data of each relationship of an A→B and B→A pair that differ', () => {
        const arch = fullArchitecture();
        arch.relationships!.push({
            'unique-id': 'db-api',
            description: 'Notifies the API',
            protocol: 'JDBC',
            'relationship-type': { connects: { source: { node: 'db' }, destination: { node: 'api' } } },
            controls: { retention: { description: 'Kept 7 days', requirements: [{ 'requirement-url': 'https://example.com/ret' }] } },
        });
        const original = JSON.parse(JSON.stringify(arch));
        const { nodes, edges } = openCanvas(arch);

        const result = flowToCalm(nodes, edges, original.controls);

        expect(JSON.stringify(withoutLayout(result), null, 2)).toBe(JSON.stringify(original, null, 2));
    });

    it('keeps array metadata an array in a new reverse relationship', () => {
        const arch = fullArchitecture();
        relationship(arch, 'worker-api').metadata = [{ owner: 'team' }];
        const { nodes, edges } = openCanvas(arch);
        const workerApi = edges.find((e) => e.id === 'worker-api')!;
        workerApi.data = { ...workerApi.data, direction: 'bidirectional' };

        expect(relationship(flowToCalm(nodes, edges), 'worker-api-reverse').metadata).toEqual([{ owner: 'team' }]);
    });

    it('writes an edit of a bidirectional edge to both relationships', () => {
        const arch = fullArchitecture();
        const { 'unique-id': _id, 'relationship-type': _type, authentication: _auth, ...editedFields } = arch.relationships![0];
        arch.relationships!.push({
            'unique-id': 'db-api',
            'relationship-type': { connects: { source: { node: 'db' }, destination: { node: 'api' } } },
            ...editedFields,
        });
        const { nodes, edges } = openCanvas(arch);
        const controls = { audit: { description: 'Edited', requirements: [{ 'requirement-url': 'https://example.com/audit' }] } };
        const apiDb = edges.find((e) => e.id === 'api-db')!;
        apiDb.data = { ...apiDb.data, controls };

        const result = flowToCalm(nodes, edges);

        expect(relationship(result, 'api-db').controls).toEqual(controls);
        expect(relationship(result, 'db-api').controls).toEqual(controls);
    });

    it('keeps the containment fields when a child moves out', () => {
        const { nodes, edges } = openCanvas(fullArchitecture());
        const db = nodes.find((n) => n.id === 'db')!;
        delete db.parentId;

        const rel = relationship(flowToCalm(nodes, edges), 'cluster-contents');

        expect(rel.description).toBe('Services run in the cluster');
        expect(rel.metadata).toEqual({ zone: 'a' });
        expect(rel['relationship-type']).toEqual({ 'deployed-in': { container: 'cluster', nodes: ['api'] } });
    });

    it('removes a moved child only from the containment relationship of the container it was drawn in', () => {
        const { nodes, edges } = openCanvas(fullArchitecture());
        delete nodes.find((n) => n.id === 'api')!.parentId;

        const result = flowToCalm(nodes, edges);

        expect(containedNodes(result, 'cluster-contents')).toEqual(['db']);
        expect(containedNodes(result, 'platform-api')).toEqual(['api']);
    });

    it('adds a new child to the first containment relationship of the container', () => {
        const { nodes, edges } = openCanvas(fullArchitecture());
        nodes.find((n) => n.id === 'db')!.parentId = 'platform';

        const result = flowToCalm(nodes, edges);

        expect(containedNodes(result, 'cluster-contents')).toEqual(['api']);
        expect(containedNodes(result, 'platform-api')).toEqual(['api', 'db']);
        expect(containedNodes(result, 'platform-worker')).toEqual(['worker']);
    });

    it('removes a deleted node from each containment relationship', () => {
        const { nodes, edges } = openCanvas(fullArchitecture());

        // api is drawn in platform and in cluster: delete both drawings
        const result = flowToCalm(nodes.filter((n) => n.data.calmId !== 'api'), edges);

        expect(containedNodes(result, 'cluster-contents')).toEqual(['db']);
        expect(relationship(result, 'platform-api')).toBeUndefined();
    });

    it('creates a containment relationship for a new container', () => {
        const { nodes, edges } = openCanvas(fullArchitecture());
        nodes.push({ id: 'zone', type: 'container', position: { x: 0, y: 0 }, data: { calmId: 'zone', containmentType: 'deployed-in' } });
        nodes.find((n) => n.id === 'worker')!.parentId = 'zone';

        const result = flowToCalm(nodes, edges);

        expect(relationship(result, 'platform-worker')).toBeUndefined();
        expect(relationship(result, 'containment-zone')['relationship-type']).toEqual({ 'deployed-in': { container: 'zone', nodes: ['worker'] } });
    });
});

describe('flowToCalm - nodes with several parents', () => {
    const node = (id: string) => ({ 'unique-id': id, 'node-type': 'system', name: id, description: id });
    const deployedIn = (id: string, container: string, nodes: string[]) =>
        ({ 'unique-id': id, 'relationship-type': { 'deployed-in': { container, nodes } } });
    const sharedNamespace = (): CalmArchitecture => ({
        nodes: [node('cluster-a'), node('cluster-b'), node('ns'), node('svc'), node('client')],
        relationships: [
            deployedIn('r1', 'cluster-a', ['ns']),
            deployedIn('r2', 'cluster-b', ['ns']),
            deployedIn('r3', 'ns', ['svc']),
            { 'unique-id': 'c1', 'relationship-type': { connects: { source: { node: 'client' }, destination: { node: 'svc' } } } },
        ],
    });
    const roundTrip = (arch: CalmArchitecture) => {
        setLastParsedArch(arch);
        const parsed = parseCALMData(arch);
        return { parsed, out: flowToCalm(parsed.nodes, parsed.edges) };
    };
    const containment = (out: CalmArchitecture) =>
        out.relationships!
            .filter((r) => (r['relationship-type'] as Record<string, unknown>)['deployed-in'])
            .map((r) => [r['unique-id'], (r['relationship-type'] as any)['deployed-in']]);

    beforeEach(() => {
        setLastParsedArch(null);
    });

    it('keeps every container membership of a node', () => {
        const { out } = roundTrip(sharedNamespace());
        expect(containment(out)).toEqual([
            ['r1', { container: 'cluster-a', nodes: ['ns'] }],
            ['r2', { container: 'cluster-b', nodes: ['ns'] }],
            ['r3', { container: 'ns', nodes: ['svc'] }],
        ]);
    });

    it('writes each node once', () => {
        const { out } = roundTrip(sharedNamespace());
        expect(out.nodes!.map((n) => n['unique-id'])).toEqual(['cluster-a', 'cluster-b', 'ns', 'svc', 'client']);
    });

    it('writes the original ids for an edge drawn to a copy', () => {
        const { parsed } = roundTrip(sharedNamespace());
        const edges: Edge[] = [{
            id: 'c2', source: 'client', target: 'svc__in__ns__in__cluster-a',
            data: { calmRelId: 'c2', calmVariant: 'connects' },
        }];
        const out = flowToCalm(parsed.nodes, edges);
        expect(out.relationships!.find((r) => r['unique-id'] === 'c2')?.['relationship-type']).toEqual({
            connects: { source: { node: 'client' }, destination: { node: 'svc' } },
        });
    });

    it('keeps the order of containment relationships, so the same drawing stays the original', () => {
        const arch = sharedNamespace();
        arch.relationships! = [arch.relationships![1], arch.relationships![0], ...arch.relationships!.slice(2)];
        const { out } = roundTrip(arch);
        expect(containment(out).map(([id]) => id)).toEqual(['r2', 'r1', 'r3']);
    });

    it('draws each node once past the copy limit and still keeps every membership', () => {
        // Each level has two containers that are both in both containers of the level above
        const levels = 12;
        const ids = Array.from({ length: levels }, (_, k) => [`l${k}a`, `l${k}b`]);
        const arch: CalmArchitecture = {
            nodes: ids.flat().map(node),
            relationships: ids.slice(1).flatMap(([a, b], k) => [
                deployedIn(`r${k}a`, ids[k][0], [a, b]),
                deployedIn(`r${k}b`, ids[k][1], [a, b]),
            ]),
        };
        const { parsed, out } = roundTrip(arch);
        expect(parsed.nodes).toHaveLength(levels * 2);
        expect(parsed.nodes.find((n) => n.id === 'l11a')?.parentId).toBe('l10b');
        expect(containment(out)).toEqual(arch.relationships!.map((r) => [r['unique-id'], (r['relationship-type'] as any)['deployed-in']]));
    });

    it.each([
        ['a container that is not a node', [node('x')], [deployedIn('r1', 'ghost', ['x'])]],
        ['a containment cycle', [node('a'), node('b')], [deployedIn('r1', 'a', ['b']), deployedIn('r2', 'b', ['a'])]],
        ['a node listed as its own container', [node('c'), node('x')], [deployedIn('r1', 'c', ['c', 'x'])]],
        ['a node in a container and in a container inside it', [node('cluster'), node('ns'), node('svc')],
            [deployedIn('r1', 'cluster', ['ns', 'svc']), deployedIn('r2', 'ns', ['svc'])]],
    ])('writes back %s unchanged', (_name, nodes, relationships) => {
        const arch: CalmArchitecture = { nodes, relationships };
        const { out } = roundTrip(arch);
        expect(out.relationships).toEqual(relationships);
    });

    it('keeps each containment relationship, so the same drawing keeps the CALM id after a reload', () => {
        const arch: CalmArchitecture = {
            nodes: [node('c1'), node('c2'), node('a'), node('x')],
            relationships: [
                { ...deployedIn('r1', 'c1', ['a']), description: 'kept' },
                deployedIn('r2', 'c2', ['x']),
                deployedIn('r3', 'c1', ['x']),
            ],
        };
        const { out } = roundTrip(arch);
        expect(out.relationships).toEqual(arch.relationships);
        expect(parseCALMData(out).nodes.find((n) => n.id === 'x')?.parentId).toBe('c1');
    });

    it('writes the layout in file order', () => {
        const arch: CalmArchitecture = {
            nodes: [node('web'), node('k8s'), node('api'), node('db'), node('user')],
            relationships: [deployedIn('r1', 'k8s', ['api', 'db'])],
        };
        const { out } = roundTrip(arch);
        expect(Object.keys((out.metadata as any)._layout)).toEqual(['web', 'k8s', 'api', 'db', 'user']);
    });

    it('keeps the position of a drawing that takes the CALM id when another drawing of it goes', () => {
        const { parsed } = roundTrip(sharedNamespace());
        const moved = parsed.nodes.map((n) => (n.id === 'ns__in__cluster-a' ? { ...n, position: { x: 11, y: 22 } } : n));
        const remaining = moved.filter((n) => n.id !== 'ns' && n.parentId !== 'ns');
        const out = flowToCalm(remaining, []);
        expect(relayoutByPath(out, remaining).ns).toMatchObject({ x: 11, y: 22 });
    });

    it('keeps the position of a nested drawing apart from a node whose id has the same path in it', () => {
        const { parsed } = roundTrip({ nodes: [node('a'), node('a/b'), node('b')], relationships: [deployedIn('r1', 'a', ['b'])] });
        const moved = parsed.nodes.map((n) => (n.id === 'b' ? { ...n, position: { x: 11, y: 22 } } : n.id === 'a/b' ? { ...n, position: { x: 33, y: 44 } } : n));
        const layout = relayoutByPath(flowToCalm(moved, []), moved);
        expect([layout.b, layout['a/b']]).toMatchObject([{ x: 11, y: 22 }, { x: 33, y: 44 }]);
    });

    it('drops a hidden membership when its container is deleted', () => {
        setLastParsedArch({
            nodes: [node('a'), node('x'), node('gone')],
            relationships: [deployedIn('r1', 'a', ['x']), deployedIn('r2', 'gone', ['x'])],
        });
        const nodes: Node[] = [
            { id: 'a', type: 'container', position: { x: 0, y: 0 }, data: { calmId: 'a' } },
            { id: 'x', position: { x: 0, y: 0 }, parentId: 'a', data: { calmId: 'x', otherParents: ['gone'] } },
        ];
        const out = flowToCalm(nodes, []);
        expect(containment(out)).toEqual([['r1', { container: 'a', nodes: ['x'] }]]);
    });

    it('drops a relationship that an edit leaves empty when its container has another one', () => {
        const arch: CalmArchitecture = {
            nodes: [node('c1'), node('a'), node('x')],
            relationships: [deployedIn('r1', 'c1', ['a']), deployedIn('r3', 'c1', ['x'])],
        };
        const { parsed } = roundTrip(arch);
        const out = flowToCalm(parsed.nodes.filter((n) => n.id !== 'x'), parsed.edges);
        expect(containment(out)).toEqual([['r1', { container: 'c1', nodes: ['a'] }]]);
    });

    it('drops a relationship that an edit leaves empty when its container is not a node', () => {
        const arch: CalmArchitecture = { nodes: [node('x'), node('y')], relationships: [deployedIn('r1', 'ghost', ['x'])] };
        const { parsed } = roundTrip(arch);
        const out = flowToCalm(parsed.nodes.filter((n) => n.id !== 'x'), parsed.edges);
        expect(containment(out)).toEqual([]);
    });

    it('writes an unchanged containment relationship back as it was, also without a unique-id', () => {
        const { 'unique-id': _, ...noId } = deployedIn('r1', 'c1', ['a']);
        const relationships = [
            noId,
            { description: 'd', 'unique-id': 'r2', 'relationship-type': { 'deployed-in': { container: 'c2', nodes: ['b'] } } },
            { 'unique-id': 'x', 'relationship-type': { connects: { source: { node: 'a' }, destination: { node: 'b' } } } },
        ];
        const { out } = roundTrip({ nodes: [node('c1'), node('a'), node('c2'), node('b')], relationships });
        expect(JSON.stringify(out.relationships)).toBe(JSON.stringify(relationships));
    });

    it('keeps every membership of a cycle of three, in either relationship order', () => {
        const rels = [deployedIn('r1', 'a', ['b']), deployedIn('r2', 'b', ['c']), deployedIn('r3', 'c', ['a'])];
        for (const relationships of [rels, [...rels].reverse()]) {
            const { out } = roundTrip({ nodes: [node('a'), node('b'), node('c')], relationships });
            expect(containment(out).sort()).toEqual([
                ['r1', { container: 'a', nodes: ['b'] }],
                ['r2', { container: 'b', nodes: ['c'] }],
                ['r3', { container: 'c', nodes: ['a'] }],
            ]);
        }
    });

    it('writes a node once when two nodes share a unique-id', () => {
        const { out } = roundTrip({ nodes: [node('a'), { ...node('a'), name: 'second' }], relationships: [] });
        expect(out.nodes!.map((n) => [n['unique-id'], n.name])).toEqual([['a', 'a']]);
    });

    it('writes the CALM ids for an interacts edge drawn to a copy', () => {
        const interacts = { 'unique-id': 'i1', 'relationship-type': { interacts: { actor: 'client', nodes: ['svc'] } } };
        const { parsed } = roundTrip({ ...sharedNamespace(), relationships: [...sharedNamespace().relationships!, interacts] });
        const copy = parsed.nodes.find((n) => n.id !== 'svc' && n.data.calmId === 'svc')!;
        const edges = parsed.edges.map((e) => (e.data?.calmRelId === 'i1' ? { ...e, target: copy.id } : e));
        const out = flowToCalm(parsed.nodes, edges);
        expect(out.relationships!.find((r) => r['unique-id'] === 'i1')!['relationship-type']).toEqual({ interacts: { actor: 'client', nodes: ['svc'] } });
    });

    it('writes the CALM ids for both directions of a two-way edge drawn to a copy', () => {
        const back = { 'unique-id': 'c2', 'relationship-type': { connects: { source: { node: 'svc' }, destination: { node: 'client' } } } };
        const { parsed } = roundTrip({ ...sharedNamespace(), relationships: [...sharedNamespace().relationships!, back] });
        const copy = parsed.nodes.find((n) => n.id !== 'svc' && n.data.calmId === 'svc')!;
        const edges = parsed.edges.map((e) => (e.data?.calmRelId === 'c1' ? { ...e, target: copy.id } : e));
        const out = flowToCalm(parsed.nodes, edges);
        const ends = (id: string) => (out.relationships!.find((r) => r['unique-id'] === id)!['relationship-type'] as any).connects;
        expect([ends('c1').source.node, ends('c1').destination.node]).toEqual(['client', 'svc']);
        expect([ends('c2').source.node, ends('c2').destination.node]).toEqual(['svc', 'client']);
    });

    it('adds a new member to the first relationship of its container', () => {
        const { parsed } = roundTrip({ nodes: [node('c1'), node('a'), node('x')], relationships: [deployedIn('r1', 'c1', ['a'])] });
        const nodes = parsed.nodes.map((n) => (n.id === 'x' ? { ...n, parentId: 'c1' } : n));
        expect(containment(flowToCalm(nodes, parsed.edges))).toEqual([['r1', { container: 'c1', nodes: ['a', 'x'] }]]);
    });

    it('writes no relationship when an edit empties every relationship of a container', () => {
        const { parsed } = roundTrip({
            nodes: [node('c1'), node('a'), node('b')],
            relationships: [deployedIn('r1', 'c1', ['a']), deployedIn('r2', 'c1', ['b'])],
        });
        const out = flowToCalm(parsed.nodes.filter((n) => n.id === 'c1'), parsed.edges);
        expect(containment(out)).toEqual([]);
    });

    it('records a new empty container and its variant in the layout', () => {
        const { parsed } = roundTrip({ nodes: [node('a')], relationships: [] });
        const box: Node = { id: 'box', type: 'container', position: { x: 0, y: 0 }, data: { calmId: 'box', containmentType: 'composed-of' } };
        const out = flowToCalm([...parsed.nodes, box], parsed.edges);
        expect(out.relationships).toEqual([]);
        expect((out.metadata as { _layout: Record<string, object> })._layout.box).toMatchObject({ container: 'composed-of' });
    });

    it('keeps the place in the file of a node with no unique-id', () => {
        const nameless = { 'node-type': 'system', name: 'x', description: '' };
        const { out } = roundTrip({ nodes: [nameless, node('c')], relationships: [deployedIn('r1', 'c', ['node-0'])] });
        expect(out.nodes!.map((n) => n['unique-id'])).toEqual(['node-0', 'c']);
    });

    it('carries positions over for a reload in the order of the file', () => {
        const arch: CalmArchitecture = { nodes: [node('b'), node('a')], relationships: [] };
        const layout = relayoutByPath(arch, parseCALMData({ nodes: [node('a'), node('b')], relationships: [] }).nodes);
        expect(Object.keys(layout)).toEqual(['b', 'a']);
    });

    it('drops a membership when its copy is removed', () => {
        const { parsed } = roundTrip(sharedNamespace());
        const nodes = parsed.nodes.filter((n) => !n.id.endsWith('__in__cluster-a'));
        const out = flowToCalm(nodes, parsed.edges);
        expect(containment(out)).toEqual([
            ['r2', { container: 'cluster-b', nodes: ['ns'] }],
            ['r3', { container: 'ns', nodes: ['svc'] }],
        ]);
    });
});

describe('applyLayoutFromMetadata: an entry without two coordinates', () => {
    const drawn = [{ id: 'a', position: { x: 1, y: 2 }, data: {} }] as Node[];

    it.each([null, { x: 5 }, { y: 5 }, { x: '5', y: 5 }])('leaves the node where it is for %j', (entry) => {
        for (const metadata of [{ _layout: { a: entry } }, [{ _layout: { a: entry } }]]) {
            expect(applyLayoutFromMetadata(drawn, metadata)).toEqual(drawn);
        }
    });
});
