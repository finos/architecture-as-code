import { describe, it, expect } from 'vitest';
import { buildCalmJson } from './calm-builder';
import { parseDrawioSvg } from './drawio-parser';
import { parseGenericSvg } from './generic-svg-parser';
import type { ParsedSvgGraph } from './types';
import { CALM_META_SCHEMA_BASE_URL } from '../../../core/calm-schema-release';

describe('buildCalmJson', () => {
    it('produces valid CALM JSON for a simple graph', () => {
        const graph: ParsedSvgGraph = {
            sourceFormat: 'drawio',
            nodes: [
                { id: 'v1', label: 'API Gateway', shapeHint: 'rounded-rectangle', geometry: { x: 100, y: 50, width: 200, height: 60 }, styleProps: {} },
                { id: 'v2', label: 'User DB', shapeHint: 'cylinder', geometry: { x: 400, y: 50, width: 120, height: 80 }, styleProps: {} },
            ],
            edges: [
                { id: 'e1', sourceId: 'v1', targetId: 'v2', label: 'JDBC' },
            ],
        };

        const result = buildCalmJson(graph);
        const doc = JSON.parse(result.json);

        expect(doc.$schema).toBe(`${CALM_META_SCHEMA_BASE_URL}/calm.json`);
        expect(doc.nodes).toHaveLength(2);
        expect(doc.relationships).toHaveLength(1);
        expect(result.nodeCount).toBe(2);
        expect(result.relationshipCount).toBe(1);
        expect(result.warnings).toHaveLength(0);
    });

    it('generates correct node types from shape hints', () => {
        const graph: ParsedSvgGraph = {
            sourceFormat: 'drawio',
            nodes: [
                { id: 'v1', label: 'Admin', shapeHint: 'person', geometry: { x: 0, y: 0, width: 40, height: 60 }, styleProps: {} },
                { id: 'v2', label: 'Orders', shapeHint: 'cylinder', geometry: { x: 200, y: 0, width: 80, height: 80 }, styleProps: {} },
            ],
            edges: [],
        };

        const result = buildCalmJson(graph);
        const doc = JSON.parse(result.json);

        expect(doc.nodes[0]['node-type']).toBe('actor');
        expect(doc.nodes[1]['node-type']).toBe('database');
    });

    it('generates connects relationships from edges', () => {
        const graph: ParsedSvgGraph = {
            sourceFormat: 'drawio',
            nodes: [
                { id: 'a', label: 'Source', shapeHint: 'rectangle', geometry: { x: 0, y: 0, width: 100, height: 50 }, styleProps: {} },
                { id: 'b', label: 'Target', shapeHint: 'rectangle', geometry: { x: 200, y: 0, width: 100, height: 50 }, styleProps: {} },
            ],
            edges: [
                { id: 'e1', sourceId: 'a', targetId: 'b', label: 'HTTP' },
            ],
        };

        const result = buildCalmJson(graph);
        const doc = JSON.parse(result.json);
        const rel = doc.relationships[0];

        expect(rel['relationship-type'].connects.source.node).toBe('system-source');
        expect(rel['relationship-type'].connects.destination.node).toBe('system-target');
        expect(rel.description).toBe('HTTP');
    });

    it('generates deployed-in relationships from containment', () => {
        const graph: ParsedSvgGraph = {
            sourceFormat: 'drawio',
            nodes: [
                { id: 'container', label: 'VPC', shapeHint: 'rectangle', geometry: { x: 0, y: 0, width: 500, height: 400 }, styleProps: {} },
                { id: 'child1', label: 'Service A', shapeHint: 'rounded-rectangle', geometry: { x: 50, y: 50, width: 150, height: 60 }, parentId: 'container', styleProps: {} },
                { id: 'child2', label: 'Service B', shapeHint: 'rounded-rectangle', geometry: { x: 250, y: 50, width: 150, height: 60 }, parentId: 'container', styleProps: {} },
            ],
            edges: [],
        };

        const result = buildCalmJson(graph);
        const doc = JSON.parse(result.json);
        const deployedIn = doc.relationships.find((r: any) => r['relationship-type']['deployed-in']);

        expect(deployedIn).toBeDefined();
        expect(deployedIn['relationship-type']['deployed-in'].container).toBe('network-vpc');
        expect(deployedIn['relationship-type']['deployed-in'].nodes).toHaveLength(2);
    });

    it('preserves layout in metadata._layout', () => {
        const graph: ParsedSvgGraph = {
            sourceFormat: 'drawio',
            nodes: [
                { id: 'v1', label: 'Node', shapeHint: 'rectangle', geometry: { x: 123.5, y: 456.7, width: 200, height: 60 }, styleProps: {} },
            ],
            edges: [],
        };

        const result = buildCalmJson(graph);
        const doc = JSON.parse(result.json);

        expect(doc.metadata._layout['system-node']).toEqual({ x: 124, y: 457, w: 200, h: 60 });
    });

    it('warns about unresolved edges', () => {
        const graph: ParsedSvgGraph = {
            sourceFormat: 'drawio',
            nodes: [
                { id: 'v1', label: 'Only Node', shapeHint: 'rectangle', geometry: { x: 0, y: 0, width: 100, height: 50 }, styleProps: {} },
            ],
            edges: [
                { id: 'e1', sourceId: 'v1', targetId: 'missing' },
            ],
        };

        const result = buildCalmJson(graph);
        expect(result.warnings).toHaveLength(1);
        expect(result.warnings[0]).toContain('could not resolve');
    });

    it('generates unique IDs from labels', () => {
        const graph: ParsedSvgGraph = {
            sourceFormat: 'drawio',
            nodes: [
                { id: 'v1', label: 'My Great Service!', shapeHint: 'rounded-rectangle', geometry: { x: 0, y: 0, width: 100, height: 50 }, styleProps: {} },
            ],
            edges: [],
        };

        const result = buildCalmJson(graph);
        const doc = JSON.parse(result.json);
        expect(doc.nodes[0]['unique-id']).toBe('service-my-great-service');
    });

    it('handles nodes with empty labels', () => {
        const graph: ParsedSvgGraph = {
            sourceFormat: 'drawio',
            nodes: [
                { id: 'v1', label: '', shapeHint: 'rectangle', geometry: { x: 0, y: 0, width: 100, height: 50 }, styleProps: {} },
            ],
            edges: [],
        };

        const result = buildCalmJson(graph);
        const doc = JSON.parse(result.json);
        expect(doc.nodes[0]['unique-id']).toBe('system-1');
        expect(doc.nodes[0].name).toBe('Unnamed system 1');
    });

    it('preserves fill and font colors under _style', () => {
        const graph: ParsedSvgGraph = {
            sourceFormat: 'drawio',
            nodes: [
                { id: 'v1', label: 'Styled', shapeHint: 'rounded-rectangle', geometry: { x: 0, y: 0, width: 100, height: 50 }, styleProps: { fillColor: '#1c4587', fontColor: '#ffffff' } },
            ],
            edges: [],
        };

        const result = buildCalmJson(graph);
        const doc = JSON.parse(result.json);
        expect(doc.nodes[0].metadata).toEqual({
            _style: { background: '#1c4587', text: '#ffffff' },
        });
    });

    it('omits _style when no colors are set', () => {
        const graph: ParsedSvgGraph = {
            sourceFormat: 'drawio',
            nodes: [
                { id: 'v1', label: 'Plain', shapeHint: 'rectangle', geometry: { x: 0, y: 0, width: 100, height: 50 }, styleProps: {} },
            ],
            edges: [],
        };

        const result = buildCalmJson(graph);
        const doc = JSON.parse(result.json);
        expect(doc.nodes[0].metadata).toBeUndefined();
    });

    it('detects containers by geometry when no explicit parentId', () => {
        const graph: ParsedSvgGraph = {
            sourceFormat: 'drawio',
            nodes: [
                { id: 'c1', label: 'ECTA Zone', shapeHint: 'rounded-rectangle', geometry: { x: 0, y: 0, width: 600, height: 400 }, styleProps: { dashed: '1', fillColor: 'none' } },
                { id: 'n1', label: 'API', shapeHint: 'rounded-rectangle', geometry: { x: 50, y: 50, width: 150, height: 60 }, styleProps: { fillColor: '#38761d' } },
                { id: 'n2', label: 'DB', shapeHint: 'cylinder', geometry: { x: 300, y: 50, width: 100, height: 80 }, styleProps: { fillColor: '#1c4587' } },
            ],
            edges: [],
        };

        const result = buildCalmJson(graph);
        const doc = JSON.parse(result.json);
        const deployedIn = doc.relationships.find((r: any) => r['relationship-type']['deployed-in']);

        expect(deployedIn).toBeDefined();
        expect(deployedIn['relationship-type']['deployed-in'].container).toBe('network-ecta-zone');
        expect(deployedIn['relationship-type']['deployed-in'].nodes).toContain('service-api');
        expect(deployedIn['relationship-type']['deployed-in'].nodes).toContain('database-db');
    });

    it('deduplicates IDs for nodes with the same label', () => {
        const graph: ParsedSvgGraph = {
            sourceFormat: 'drawio',
            nodes: [
                { id: 'v1', label: 'Service', shapeHint: 'rounded-rectangle', geometry: { x: 0, y: 0, width: 100, height: 50 }, styleProps: {} },
                { id: 'v2', label: 'Service', shapeHint: 'rounded-rectangle', geometry: { x: 200, y: 0, width: 100, height: 50 }, styleProps: {} },
            ],
            edges: [],
        };

        const result = buildCalmJson(graph);
        const doc = JSON.parse(result.json);
        expect(doc.nodes[0]['unique-id']).toBe('service-service');
        expect(doc.nodes[1]['unique-id']).toBe('service-service-2');
    });

    it('deduplicates IDs for multiple collisions', () => {
        const graph: ParsedSvgGraph = {
            sourceFormat: 'drawio',
            nodes: [
                { id: 'v1', label: 'Service', shapeHint: 'rounded-rectangle', geometry: { x: 0, y: 0, width: 100, height: 50 }, styleProps: {} },
                { id: 'v2', label: 'Service', shapeHint: 'rounded-rectangle', geometry: { x: 200, y: 0, width: 100, height: 50 }, styleProps: {} },
                { id: 'v3', label: 'Service', shapeHint: 'rounded-rectangle', geometry: { x: 400, y: 0, width: 100, height: 50 }, styleProps: {} },
            ],
            edges: [],
        };

        const result = buildCalmJson(graph);
        const doc = JSON.parse(result.json);
        expect(doc.nodes[0]['unique-id']).toBe('service-service');
        expect(doc.nodes[1]['unique-id']).toBe('service-service-2');
        expect(doc.nodes[2]['unique-id']).toBe('service-service-3');
    });

    it('types nodes with children as network even without style props', () => {
        const graph: ParsedSvgGraph = {
            sourceFormat: 'generic',
            nodes: [
                { id: 'c1', label: 'Container', shapeHint: 'rectangle', geometry: { x: 0, y: 0, width: 500, height: 400 }, styleProps: {} },
                { id: 'n1', label: 'Inner Service', shapeHint: 'rounded-rectangle', geometry: { x: 50, y: 50, width: 150, height: 60 }, parentId: 'c1', styleProps: {} },
            ],
            edges: [],
        };

        const result = buildCalmJson(graph);
        const doc = JSON.parse(result.json);
        expect(doc.nodes[0]['node-type']).toBe('network');
    });

    it('splits multi-line labels into name and description', () => {
        const graph: ParsedSvgGraph = {
            sourceFormat: 'drawio',
            nodes: [
                { id: 'v1', label: 'ECTA\nEnterprise Click to Agree', shapeHint: 'rounded-rectangle', geometry: { x: 0, y: 0, width: 100, height: 50 }, styleProps: {} },
            ],
            edges: [],
        };

        const result = buildCalmJson(graph);
        const doc = JSON.parse(result.json);
        expect(doc.nodes[0].name).toBe('ECTA');
          expect(doc.nodes[0].description).toBe('Enterprise Click to Agree');
        expect(doc.nodes[0]['unique-id']).toBe('service-ecta');
    });

    it('uses parent-relative coordinates in _layout for contained nodes', () => {
        const graph: ParsedSvgGraph = {
            sourceFormat: 'drawio',
            nodes: [
                { id: 'zone', label: 'Zone', shapeHint: 'rectangle', geometry: { x: 500, y: 500, width: 400, height: 300 }, styleProps: {} },
                { id: 'svc', label: 'Service', shapeHint: 'rounded-rectangle', geometry: { x: 550, y: 550, width: 100, height: 60 }, parentId: 'zone', styleProps: {} },
            ],
            edges: [],
        };

        const result = buildCalmJson(graph);
        const doc = JSON.parse(result.json);
        const svcLayout = doc.metadata._layout['service-service'];

        expect(svcLayout.x).toBe(50);
        expect(svcLayout.y).toBe(50);
    });
});

describe('a nested shape lands inside its container (#4298)', () => {
    const layoutOf = (graph: ParsedSvgGraph) => Object.values(JSON.parse(buildCalmJson(graph).json).metadata._layout);
    const at = (x: number, y: number) => expect.objectContaining({ x, y });
    const cell = (id: string, style: string, parent: string, x: number, y: number, w: number, h: number) =>
        `<mxCell id="${id}" value="${id}" style="${style}" vertex="1" parent="${parent}"><mxGeometry x="${x}" y="${y}" width="${w}" height="${h}"/></mxCell>`;
    const drawio = (cells: string) =>
        parseDrawioSvg(`<svg><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel></svg>`);

    it('from a plain SVG, at each depth', () => {
        const graph = parseGenericSvg(`<svg>
            <rect x="500" y="200" width="500" height="400"/>
            <rect x="550" y="280" width="300" height="200"/>
            <rect x="570" y="310" width="100" height="60"/>
        </svg>`);

        expect(layoutOf(graph)).toEqual([at(500, 200), at(50, 80), at(20, 30)]);
    });

    it('from a draw.io cell in a cell, at each depth', async () => {
        const graph = await drawio(cell('K', 'swimlane;', '1', 500, 200, 500, 400)
            + cell('M', 'swimlane;', 'K', 50, 80, 300, 200) + cell('n', 'rounded=0;', 'M', 20, 30, 100, 60));

        expect(layoutOf(graph)).toEqual([at(500, 200), at(50, 80), at(20, 30)]);
    });

    it('from a draw.io group inside a container', async () => {
        const graph = await drawio(cell('K', 'swimlane;', '1', 500, 200, 500, 400)
            + cell('G', 'group;', 'K', 40, 60, 200, 200) + cell('n', 'rounded=0;', 'G', 10, 20, 100, 60));

        expect(layoutOf(graph)).toEqual([at(500, 200), at(50, 80)]);
    });

    it('does not put a shape in a dashed boundary that it is not in', async () => {
        // The boundary M is 10 across and down in K, and `n` is near the corner of the page
        const graph = await drawio(cell('K', 'swimlane;', '1', 500, 200, 500, 400)
            + cell('M', 'dashed=1;fillColor=none;', 'K', 10, 10, 250, 180) + cell('n', 'rounded=0;', '1', 30, 30, 100, 60));

        const relationships = JSON.parse(buildCalmJson(graph).json).relationships;

        expect(relationships).toHaveLength(1);
    });

    it('does not put two boundaries of one size in each other', async () => {
        const graph = await drawio(cell('A', 'dashed=1;fillColor=none;', '1', 0, 0, 300, 200)
            + cell('B', 'dashed=1;fillColor=none;', '1', 0, 0, 300, 200));

        expect(JSON.parse(buildCalmJson(graph).json).relationships).toEqual([]);
    });
});

describe('input that cannot be drawn', () => {
    it.each(['x="abc"', 'width="abc"', 'width="1e999"'])('leaves out a shape with %s, and says so', (attribute) => {
        const rect = `<rect x="0" y="0" width="100" height="60"/>`.replace(new RegExp(`${attribute.split('=')[0]}="\\d+"`), attribute);
        const result = buildCalmJson(parseGenericSvg(`<svg>${rect}<rect x="300" y="0" width="100" height="60"/></svg>`));

        expect(result.nodeCount).toBe(1);
        expect(result.warnings).toEqual([expect.stringContaining('is not a number')]);
        expect(result.json).not.toContain('null');
    });

    it('does not put a boundary and the shape that holds it in each other', async () => {
        const graph = await parseDrawioSvg('<svg><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>'
            + '<mxCell id="p" value="p" style="rounded=0;" vertex="1" parent="1"><mxGeometry x="50" y="50" width="200" height="150"/></mxCell>'
            + '<mxCell id="c" value="c" style="dashed=1;fillColor=none;" vertex="1" parent="p"><mxGeometry x="-10" y="-10" width="300" height="250"/></mxCell>'
            + '</root></mxGraphModel></svg>');

        expect(JSON.parse(buildCalmJson(graph).json).relationships).toHaveLength(1);
    });
});

describe('the size of a node', () => {
    const shape = (id: string, x: number, width: number, height: number) =>
        ({ id, label: id, shapeHint: 'unknown' as const, geometry: { x, y: 0, width, height }, styleProps: {} });

    it('is not so small that the canvas hides its name', () => {
        const result = buildCalmJson({ nodes: [shape('a', 0, 152, 43), shape('b', 300, 30, 200)], edges: [] });
        const sizes = Object.values<{ w: number; h: number }>(JSON.parse(result.json).metadata._layout).map(({ w, h }) => [w, h]);

        expect(sizes).toEqual([[152, 60], [60, 200]]);
    });
});

describe('a container of a member that grows to show its name', () => {
    it('grows to hold it, and so does each container above', () => {
        const box = (id: string, x: number, y: number, width: number, height: number, dashed = false) =>
            ({ id, label: id, shapeHint: dashed ? 'network' as const : 'unknown' as const, geometry: { x, y, width, height }, styleProps: dashed ? { dashed: '1' } : {} });
        const result = buildCalmJson({ nodes: [box('outer', 0, 0, 320, 220, true), box('inner', 10, 10, 300, 200, true), box('a', 260, 160, 40, 40)], edges: [] });
        const sizes = Object.values<{ x: number; y: number; w: number; h: number }>(JSON.parse(result.json).metadata._layout);
        const [outer, inner, a] = sizes;

        expect(a!.x + a!.w).toBeLessThanOrEqual(inner!.w);
        expect(a!.y + a!.h).toBeLessThanOrEqual(inner!.h);
        expect(inner!.x + inner!.w).toBeLessThanOrEqual(outer!.w);
        expect(inner!.y + inner!.h).toBeLessThanOrEqual(outer!.h);
    });
});
