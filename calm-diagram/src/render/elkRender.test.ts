// SPDX-FileCopyrightText: 2024 CalmStudio contributors - see NOTICE file
//
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, beforeAll } from 'vitest';
import { initAllPacks } from '../packs/index.js';
import { renderELKDiagram } from './elkRender.js';
import { readFileSync } from 'node:fs';
import type { CalmArchitecture } from '../types.js';

beforeAll(() => {
  initAllPacks();
});

// Legacy flat relationships, which the renderer still accepts.
const minimalArch = {
  nodes: [
    {
      'unique-id': 'svc-a',
      'node-type': 'service',
      name: 'Service A',
      description: 'First service',
    },
    {
      'unique-id': 'svc-b',
      'node-type': 'database',
      name: 'Service B',
      description: 'Second service',
    },
  ],
  relationships: [
    {
      'unique-id': 'rel-1',
      'relationship-type': 'connects',
      source: 'svc-a',
      destination: 'svc-b',
      protocol: 'HTTPS',
    },
  ],
} as unknown as CalmArchitecture;

// Legacy flat relationships, which the renderer still accepts.
const awsArch = {
  nodes: [
    {
      'unique-id': 'lambda-1',
      'node-type': 'aws:lambda',
      name: 'My Lambda',
      description: 'AWS Lambda function',
    },
    {
      'unique-id': 's3-1',
      'node-type': 'aws:s3',
      name: 'My Bucket',
      description: 'S3 storage bucket',
    },
  ],
  relationships: [
    {
      'unique-id': 'rel-aws-1',
      'relationship-type': 'connects',
      source: 'lambda-1',
      destination: 's3-1',
    },
  ],
} as unknown as CalmArchitecture;

// Legacy flat relationships, which the renderer still accepts.
const coreTypesArch = {
  nodes: [
    { 'unique-id': 'n-actor', 'node-type': 'actor', name: 'User', description: 'Human actor' },
    { 'unique-id': 'n-system', 'node-type': 'system', name: 'System', description: 'Sys' },
    { 'unique-id': 'n-service', 'node-type': 'service', name: 'Svc', description: 'Service' },
    { 'unique-id': 'n-db', 'node-type': 'database', name: 'DB', description: 'Database' },
  ],
  relationships: [
    {
      'unique-id': 'r-1',
      'relationship-type': 'connects',
      source: 'n-actor',
      destination: 'n-system',
    },
  ],
} as unknown as CalmArchitecture;

const emptyArch: CalmArchitecture = {
  nodes: [],
  relationships: [],
};

describe('renderELKDiagram', () => {
  it('Test 1: returns SVG string containing rect elements with pack colors for extension nodes', async () => {
    const svg = await renderELKDiagram(awsArch, { theme: 'light' });
    expect(svg).toContain('<svg');
    expect(svg).toContain('<rect');
    // The card's border and icon take the AWS pack's colour.
    expect(svg).toContain('stroke="#ec7211"');
    expect(svg).toContain('style="color:#ec7211"');
    expect(svg).toContain('</svg>');
  });

  it('draws the node type under the name, and a taller card for a name on two lines', async () => {
    const arch = {
      nodes: [
        { 'unique-id': 'short', 'node-type': 'service', name: 'Orders', description: '' },
        { 'unique-id': 'long', 'node-type': 'service', name: 'Payments Gateway Service', description: '' },
      ],
      relationships: [],
    } as unknown as CalmArchitecture;
    const svg = await renderELKDiagram(arch);
    const card = (id: string) => svg.slice(svg.indexOf(`data-node-id="${id}"`)).split('</g>')[0]!;
    const height = (id: string) => Number(card(id).match(/<rect[^>]*height="([\d.]+)"/)![1]);
    expect(card('short')).toMatch(/fill="#64748b"><title>service<\/title>service<\/text>/);
    expect(card('long').match(/font-weight="600"/g)).toHaveLength(2);
    expect(height('long') - height('short')).toBe(21);
  });

  it('keeps a long node type and a long container name inside their boxes, in full in the title', async () => {
    const arch = {
      nodes: [
        { 'unique-id': 'sys', 'node-type': 'system', name: 'Non-CALM Hub Repo with Authentication', description: '' },
        { 'unique-id': 'n', 'node-type': 'messaging:notification-service', name: 'API', description: '' },
      ],
      relationships: [{ 'unique-id': 'c', 'relationship-type': { 'composed-of': { container: 'sys', nodes: ['n'] } } }],
    } as unknown as CalmArchitecture;
    const svg = await renderELKDiagram(arch);
    expect(svg).toContain('<title>messaging:notification-service</title>messaging:notif');
    expect(svg).toMatch(/<title>messaging:notification-service<\/title>[^<]*…<\/text>/);
    expect(svg).toMatch(/<title>Non-CALM Hub Repo with Authentication<\/title>[^<]*…<\/text>/);
  });

  it('draws the cards in CALM Hub\'s dark colours with the dark theme', async () => {
    const svg = await renderELKDiagram(coreTypesArch as unknown as CalmArchitecture, { theme: 'dark' });
    expect(svg).toContain('style="background:#0f172a"');
    expect(svg).toContain('fill="#1e293b" stroke="#8b5cf6"');
    expect(svg).not.toContain('fill="#ffffff"');
  });

  it('Test 2: returns SVG with edge polylines/paths connecting source to destination', async () => {
    const svg = await renderELKDiagram(minimalArch);
    expect(svg).toContain('<svg');
    // Should have either polyline or path for edges
    const hasPolyline = svg.includes('<polyline');
    const hasPath = svg.includes('<path');
    expect(hasPolyline || hasPath).toBe(true);
  });

  it('Test 3: returns SVG containing icon SVG content or indicator for pack nodes', async () => {
    const svg = await renderELKDiagram(awsArch);
    expect(svg).toContain('<svg');
    // Should have text elements at minimum (icon or badge)
    expect(svg).toContain('<text');
  });

  it('Test 4: returns SVG with correct node labels (name text element)', async () => {
    const svg = await renderELKDiagram(minimalArch);
    expect(svg).toContain('Service A');
    expect(svg).toContain('Service B');
  });

  it('Test 5: handles empty architecture gracefully with placeholder SVG', async () => {
    const svg = await renderELKDiagram(emptyArch);
    expect(svg).toContain('<svg');
    expect(svg).toContain('No nodes');
    expect(svg).toContain('</svg>');
  });

  describe('a relationship that a flow uses in both directions', () => {
    const connects = (id: string, source: string, destination: string) => ({
      'unique-id': id,
      'relationship-type': { connects: { source: { node: source }, destination: { node: destination } } },
    });
    const twoWayArch = {
      nodes: [
        { 'unique-id': 'shop', 'node-type': 'service', name: 'Shop', description: 'd' },
        { 'unique-id': 'stock', 'node-type': 'service', name: 'Stock', description: 'd' },
        { 'unique-id': 'db', 'node-type': 'database', name: 'DB', description: 'd' },
      ],
      relationships: [connects('shop-stock', 'shop', 'stock'), connects('stock-db', 'stock', 'db')],
      flows: [{
        'unique-id': 'check',
        name: 'Check',
        description: 'd',
        transitions: [
          { 'relationship-unique-id': 'shop-stock', 'sequence-number': 1, description: 'ask', direction: 'source-to-destination' },
          { 'relationship-unique-id': 'stock-db', 'sequence-number': 2, description: 'read', direction: 'source-to-destination' },
          { 'relationship-unique-id': 'stock-db', 'sequence-number': 3, description: 'rows', direction: 'destination-to-source' },
          { 'relationship-unique-id': 'shop-stock', 'sequence-number': 4, description: 'answer', direction: 'destination-to-source' },
        ],
      }],
    } as unknown as CalmArchitecture;

    it('draws a second, backward line with its arrow at the source', async () => {
      const svg = await renderELKDiagram(twoWayArch);
      expect((svg.match(/<polyline/g) ?? []).length).toBe(4);
      expect((svg.match(/marker-start="url\(#calm-arrow-backward\)"/g) ?? []).length).toBe(2);
    });

    const closestBadges = (svg: string): number => {
      const centres = [...svg.matchAll(/<circle cx="([^"]+)" cy="([^"]+)" r="10"/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
      return Math.min(...centres.flatMap(([x, y], i) => centres.slice(i + 1).map(([u, v]) => Math.hypot(x - u, y - v))));
    };
    const flowOf = (...transitions: Array<[string, number, string]>) => ({
      'unique-id': 'check',
      name: 'Check',
      description: 'd',
      transitions: transitions.map(([id, n, direction]) => ({ 'relationship-unique-id': id, 'sequence-number': n, description: 'd', direction })),
    });

    it('draws a loop with its flow badges', async () => {
      const arch = {
        nodes: twoWayArch.nodes,
        relationships: [connects('shop-stock', 'shop', 'stock'), connects('retry', 'stock', 'stock')],
        flows: [flowOf(['retry', 1, 'source-to-destination'], ['retry', 2, 'destination-to-source'])],
      } as unknown as CalmArchitecture;
      const svg = await renderELKDiagram(arch, { flow: 'check' });
      expect((svg.match(/<polyline/g) ?? []).length).toBe(3);
      expect((svg.match(/class="flow-badge"/g) ?? []).length).toBe(2);
      expect(closestBadges(svg)).toBeGreaterThanOrEqual(20);
    });

    it('routes the two lines between a container and a node in it apart, and around the other nodes', async () => {
      const arch = {
        nodes: [...twoWayArch.nodes, { 'unique-id': 'sys', 'node-type': 'system', name: 'System', description: 'd' }],
        relationships: [
          { 'unique-id': 'parts', 'relationship-type': { 'composed-of': { container: 'sys', nodes: ['shop', 'stock', 'db'] } } },
          connects('shop-stock', 'shop', 'stock'), connects('stock-db', 'stock', 'db'), connects('sys-db', 'sys', 'db'),
        ],
        flows: [flowOf(['sys-db', 1, 'source-to-destination'], ['sys-db', 2, 'destination-to-source'])],
      } as unknown as CalmArchitecture;
      const svg = await renderELKDiagram(arch, { flow: 'check' });
      expect((svg.match(/class="flow-badge"/g) ?? []).length).toBe(2);
      expect(closestBadges(svg)).toBeGreaterThanOrEqual(20);
      const lines = [...svg.matchAll(/<polyline points="([^"]+)"/g)].map((m) => m[1]!.split(' ').map((p) => p.split(',').map(Number) as [number, number]));
      const rectOf = (id: string) => svg.match(new RegExp(`data-node-id="${id}"[^>]*>\\s*<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"`))!.slice(1).map(Number);
      // Shop and Stock stand above DB, so a line from the top of the container to DB must go round them.
      for (const id of ['shop', 'stock']) {
        const [x, y, w, h] = rectOf(id) as [number, number, number, number];
        for (const line of lines) {
          for (let i = 1; i < line.length; i++) {
            const [[ax, ay], [bx, by]] = [line[i - 1]!, line[i]!];
            const crosses = Math.max(ax, bx) > x && Math.min(ax, bx) < x + w && Math.max(ay, by) > y && Math.min(ay, by) < y + h;
            expect(crosses, `a line crosses ${id}`).toBe(false);
          }
        }
      }
    });

    it('fails on a relationship to a node that is not in the architecture', async () => {
      const arch = { nodes: twoWayArch.nodes, relationships: [connects('lost', 'shop', 'nowhere')] } as unknown as CalmArchitecture;
      await expect(renderELKDiagram(arch)).rejects.toThrow('"nowhere"');
    });

    it('shows each step of the flow without one badge covering another', async () => {
      const svg = await renderELKDiagram(twoWayArch, { flow: 'check' });
      expect((svg.match(/class="flow-badge"/g) ?? []).length).toBe(4);
      expect(closestBadges(svg)).toBeGreaterThanOrEqual(20);
    });

    it('keeps the two lines far enough apart for their badges among many edges', async () => {
      const ids = ['a', 'b', 'c', 'd'];
      const pairs = ids.flatMap((s, i) => ids.slice(i + 1).map((t) => [s, t] as const));
      const dense = {
        nodes: ids.map((id) => ({ 'unique-id': id, 'node-type': 'service', name: id, description: 'd' })),
        relationships: pairs.map(([s, t]) => connects(`${s}${t}`, s, t)),
        flows: [flowOf(['ad', 1, 'source-to-destination'], ['ad', 2, 'destination-to-source'])],
      } as unknown as CalmArchitecture;
      expect(closestBadges(await renderELKDiagram(dense, { flow: 'check' }))).toBeGreaterThanOrEqual(20);
    });

    it('dims the line of a direction that only another flow uses', async () => {
      const arch = {
        ...twoWayArch,
        flows: [...twoWayArch.flows!, { ...flowOf(['shop-stock', 1, 'source-to-destination']), 'unique-id': 'ask-only' }],
      } as unknown as CalmArchitecture;
      const svg = await renderELKDiagram(arch, { flow: 'ask-only' });
      expect(svg).toMatch(/<g opacity="0\.3"><polyline[^>]*marker-start="url\(#calm-arrow-backward\)"/);
      expect(svg).toMatch(/<g opacity="1"><polyline[^>]*stroke="#555"/);
    });

    it('draws one line for a relationship that flows use in one direction only', async () => {
      const oneWay = { ...twoWayArch, flows: [{ ...twoWayArch.flows![0]!, transitions: twoWayArch.flows![0]!.transitions.slice(0, 2) }] };
      const svg = await renderELKDiagram(oneWay as CalmArchitecture);
      expect((svg.match(/<polyline/g) ?? []).length).toBe(2);
      expect(svg).not.toContain('marker-start');
    });
  });

  it('fits the canvas to every routed line, with room for its arrowhead, also one that runs at the left edge', async () => {
    // CALM's own architecture, packed, with a route that runs at the left edge of the leftmost box.
    const arch = JSON.parse(readFileSync(new URL('./fixtures/routes-left-of-the-boxes.calm.json', import.meta.url), 'utf8')) as CalmArchitecture;
    const svg = await renderELKDiagram(arch);
    const [x, y, width, height] = svg.match(/viewBox="([^"]+)"/)![1]!.split(' ').map(Number) as [number, number, number, number];
    const points = [...svg.matchAll(/<polyline points="([^"]+)"/g)].flatMap((m) => m[1]!.split(' ').map((p) => p.split(',').map(Number)));
    expect(Math.min(...points.map(([px]) => px!))).toBeLessThan(12);
    for (const [px, py] of points) {
      expect(px! - 12 >= x && px! + 12 <= x + width && py! - 12 >= y && py! + 12 <= y + height, `${px},${py}`).toBe(true);
    }
  });

  it('Test 6: draws each core node type in its colour from the core pack', async () => {
    const svg = await renderELKDiagram(coreTypesArch);
    expect(svg).toContain('stroke="#8b5cf6"'); // actor
    expect(svg).toContain('stroke="#10b981"'); // database
    expect(svg).toContain('</svg>');
  });
});
