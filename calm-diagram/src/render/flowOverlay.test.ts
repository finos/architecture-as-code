// SPDX-FileCopyrightText: 2024 CalmStudio contributors - see NOTICE file
//
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect } from 'vitest';
import { renderFlowOverlay, applyFlowDimming, getFlowNodeIds } from './flowOverlay.js';
import type { CalmFlow, CalmArchitecture } from '../types.js';

// ---------------------------------------------------------------------------
// Test fixtures
// ---------------------------------------------------------------------------

const twoEdgeLayouts = new Map([
  [
    'rel-1',
    [{
      id: 'rel-1',
      points: [
        { x: 10, y: 20 },
        { x: 100, y: 20 },
        { x: 200, y: 80 },
      ],
    }],
  ],
  [
    'rel-2',
    [{
      id: 'rel-2',
      points: [
        { x: 200, y: 80 },
        { x: 300, y: 80 },
      ],
    }],
  ],
  [
    'rel-3',
    [{
      id: 'rel-3',
      points: [
        { x: 300, y: 80 },
        { x: 350, y: 150 },
        { x: 400, y: 200 },
      ],
    }],
  ],
]);

const sampleFlow: CalmFlow = {
  'unique-id': 'order-flow',
  name: 'Order Flow',
  description: 'Data flow for order processing',
  transitions: [
    {
      'relationship-unique-id': 'rel-1',
      'sequence-number': 1,
      description: 'Client sends order request',
      direction: 'source-to-destination',
    },
    {
      'relationship-unique-id': 'rel-2',
      'sequence-number': 2,
      description: 'Service processes order',
      direction: 'source-to-destination',
    },
  ],
};

const reverseFlow: CalmFlow = {
  'unique-id': 'reverse-flow',
  name: 'Reverse Flow',
  description: 'Response flow going back',
  transitions: [
    {
      'relationship-unique-id': 'rel-1',
      'sequence-number': 1,
      description: 'Response sent back',
      direction: 'destination-to-source',
    },
  ],
};

const multiEdgeFlow: CalmFlow = {
  'unique-id': 'multi-flow',
  name: 'Multi Edge Flow',
  description: 'Flow across 3 edges',
  transitions: [
    {
      'relationship-unique-id': 'rel-1',
      'sequence-number': 1,
      description: 'Step one',
      direction: 'source-to-destination',
    },
    {
      'relationship-unique-id': 'rel-2',
      'sequence-number': 2,
      description: 'Step two',
      direction: 'source-to-destination',
    },
    {
      'relationship-unique-id': 'rel-3',
      'sequence-number': 3,
      description: 'Step three',
      direction: 'source-to-destination',
    },
  ],
};

// Legacy flat relationships, which the renderer still accepts.
const sampleArch = {
  nodes: [
    { 'unique-id': 'node-a', 'node-type': 'service', name: 'Service A', description: 'A' },
    { 'unique-id': 'node-b', 'node-type': 'service', name: 'Service B', description: 'B' },
    { 'unique-id': 'node-c', 'node-type': 'database', name: 'DB C', description: 'C' },
  ],
  relationships: [
    {
      'unique-id': 'rel-1',
      'relationship-type': 'connects',
      source: 'node-a',
      destination: 'node-b',
    },
    {
      'unique-id': 'rel-2',
      'relationship-type': 'connects',
      source: 'node-b',
      destination: 'node-c',
    },
    {
      'unique-id': 'rel-3',
      'relationship-type': 'connects',
      source: 'node-c',
      destination: 'node-a',
    },
  ],
} as unknown as CalmArchitecture;

// ---------------------------------------------------------------------------
// Tests for renderFlowOverlay
// ---------------------------------------------------------------------------

describe('renderFlowOverlay', () => {
  it('Test 1: returns SVG string containing animateMotion element for each transition', () => {
    const svg = renderFlowOverlay(sampleFlow, twoEdgeLayouts);
    expect(svg).toContain('animateMotion');
    // Two transitions => two animateMotion elements
    const count = (svg.match(/animateMotion/g) ?? []).length;
    expect(count).toBeGreaterThanOrEqual(2);
  });

  it('Test 2: sets keyPoints="1;0" when direction is "destination-to-source"', () => {
    const svg = renderFlowOverlay(reverseFlow, twoEdgeLayouts);
    expect(svg).toContain('keyPoints="1;0"');
  });

  it('Test 3: sets keyPoints="0;1" when direction is "source-to-destination" (default)', () => {
    const svg = renderFlowOverlay(sampleFlow, twoEdgeLayouts);
    expect(svg).toContain('keyPoints="0;1"');
  });

  it('Test 4: renders sequence badge with correct number for each transition', () => {
    const svg = renderFlowOverlay(sampleFlow, twoEdgeLayouts);
    // Sequence numbers 1 and 2 should appear in badge text elements
    expect(svg).toContain('>1<');
    expect(svg).toContain('>2<');
  });

  it('animates along every fan-out edge of a multi-node relationship and renders one badge', () => {
    const fanOutLayouts = new Map([
      [
        'rel-fan',
        [
          {
            id: 'rel-fan__0',
            points: [
              { x: 0, y: 0 },
              { x: 50, y: 50 },
            ],
          },
          {
            id: 'rel-fan__1',
            points: [
              { x: 0, y: 0 },
              { x: 50, y: 100 },
            ],
          },
        ],
      ],
    ]);
    const fanFlow: CalmFlow = {
      'unique-id': 'fan-flow',
      name: 'Fan Flow',
      description: 'Flow over a fan-out relationship',
      transitions: [
        {
          'relationship-unique-id': 'rel-fan',
          'sequence-number': 1,
          description: 'Actor interacts with both services',
          direction: 'source-to-destination',
        },
      ],
    };
    const svg = renderFlowOverlay(fanFlow, fanOutLayouts);
    const animCount = (svg.match(/<animateMotion/g) ?? []).length;
    expect(animCount).toBe(2);
    expect(svg).toContain('<mpath href="#calm-flow-path-0"/>');
    expect(svg).toContain('<mpath href="#calm-flow-path-1"/>');
    const badgeCount = (svg.match(/class="flow-badge"/g) ?? []).length;
    expect(badgeCount).toBe(1);
  });

  const badgeCentres = (svg: string): string[] =>
    [...svg.matchAll(/<circle cx="([^"]+)" cy="([^"]+)" r="10"/g)].map((m) => `${m[1]},${m[2]}`);
  const step = (id: string, n: number, direction: 'source-to-destination' | 'destination-to-source') => ({
    'relationship-unique-id': id,
    'sequence-number': n,
    description: `step ${n}`,
    direction,
  });

  it('puts the badge of a straight line half way along it, not on the node at its end', () => {
    const flow: CalmFlow = { 'unique-id': 'f', name: 'F', description: 'F', transitions: [step('rel-2', 1, 'source-to-destination')] };
    expect(badgeCentres(renderFlowOverlay(flow, twoEdgeLayouts))).toEqual(['250,80']);
  });

  it('puts each direction of a two-way relationship on its own line, with its own badge, the two badges apart along their lines', () => {
    const layouts = new Map([
      ['rel', [
        { id: 'rel', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] },
        { id: 'rel__backward', points: [{ x: 0, y: 20 }, { x: 100, y: 20 }], backward: true },
      ]],
    ]);
    const flow: CalmFlow = {
      'unique-id': 'f', name: 'F', description: 'F',
      transitions: [step('rel', 1, 'source-to-destination'), step('rel', 2, 'destination-to-source')],
    };
    const svg = renderFlowOverlay(flow, layouts);
    // The lines can run closer together than a badge, so the request's badge moves towards the source and the
    // response's towards the destination.
    expect(badgeCentres(svg)).toEqual(['39,0', '61,20']);
    expect(svg).toContain('<path id="calm-flow-path-0" d="M 0,0 L 100,0"');
    expect(svg).toContain('<path id="calm-flow-path-1" d="M 0,20 L 100,20"');
    expect((svg.match(/<animateMotion/g) ?? []).length).toBe(2);
  });

  it('spaces out the badges of several steps on one line, in sequence order', () => {
    const layouts = new Map([['rel', [{ id: 'rel', points: [{ x: 0, y: 0 }, { x: 90, y: 0 }] }]]]);
    const flow: CalmFlow = {
      'unique-id': 'f', name: 'F', description: 'F',
      transitions: [step('rel', 4, 'source-to-destination'), step('rel', 1, 'source-to-destination')],
    };
    // Badges are drawn in transition order: step 4, then step 1
    expect(badgeCentres(renderFlowOverlay(flow, layouts))).toEqual(['60,0', '30,0']);
  });

  it('keeps the badges of a crowded line a badge width apart', () => {
    const layouts = new Map([['rel', [{ id: 'rel', points: [{ x: 0, y: 0 }, { x: 80, y: 0 }] }]]]);
    const flow: CalmFlow = {
      'unique-id': 'f', name: 'F', description: 'F',
      transitions: [1, 2, 3, 4].map((n) => step('rel', n, 'source-to-destination')),
    };
    expect(badgeCentres(renderFlowOverlay(flow, layouts))).toEqual(['7,0', '29,0', '51,0', '73,0']);
  });

  it('orders the badges of destination-to-source steps from the destination end', () => {
    const layouts = new Map([['rel', [{ id: 'rel', points: [{ x: 0, y: 0 }, { x: 90, y: 0 }] }]]]);
    const flow: CalmFlow = {
      'unique-id': 'f', name: 'F', description: 'F',
      transitions: [step('rel', 2, 'destination-to-source'), step('rel', 4, 'destination-to-source')],
    };
    expect(badgeCentres(renderFlowOverlay(flow, layouts))).toEqual(['60,0', '30,0']);
  });

  it('draws every badge above every moving dot', () => {
    const svg = renderFlowOverlay(multiEdgeFlow, twoEdgeLayouts);
    expect(svg.lastIndexOf('<animateMotion')).toBeLessThan(svg.indexOf('class="flow-badge"'));
  });

  it('uses the id prefix for every path id and href', () => {
    const svg = renderFlowOverlay(sampleFlow, twoEdgeLayouts, 'diagram-2');
    expect(svg).toContain('<path id="diagram-2-flow-path-0"');
    expect(svg).toContain('<mpath href="#diagram-2-flow-path-0"/>');
    expect(svg).not.toContain('"calm-flow-path');
  });

  it('keeps relationship unique-ids out of path ids and hrefs', () => {
    const hostile = 'x"/><img src=x onerror=alert(1)>';
    const layouts = new Map([[hostile, [{ id: hostile, points: [{ x: 0, y: 0 }, { x: 10, y: 10 }] }]]]);
    const flow = {
      'unique-id': 'f',
      name: 'F',
      description: 'F',
      transitions: [{ 'relationship-unique-id': hostile, 'sequence-number': 1, description: 'step' }],
    } as CalmFlow;
    const svg = renderFlowOverlay(flow, layouts);
    expect(svg).not.toContain('<img');
    expect(svg).not.toContain('onerror');
  });

  it('escapes the id prefix', () => {
    const svg = renderFlowOverlay(sampleFlow, twoEdgeLayouts, 'a"b');
    expect(svg).toContain('id="a&quot;b-flow-path-0"');
  });

  it('Test 7: handles flow with 3+ transitions (multi-edge flow)', () => {
    const svg = renderFlowOverlay(multiEdgeFlow, twoEdgeLayouts);
    // Three transitions, rel-3 exists in layout
    const animCount = (svg.match(/animateMotion/g) ?? []).length;
    expect(animCount).toBeGreaterThanOrEqual(3);
    expect(svg).toContain('>3<');
  });

  it('labels the badge with the transition description of a CALM 1.2 flow', () => {
    const flow: CalmFlow = {
      'unique-id': 'f',
      name: 'F',
      description: 'F',
      transitions: [{ 'relationship-unique-id': 'rel-1', 'sequence-number': 1, description: 'A calls B' }],
    };
    const svg = renderFlowOverlay(flow, twoEdgeLayouts);
    expect(svg).toContain('data-description="A calls B"');
    expect(svg).toContain('<title>A calls B</title>');
  });

  it('escapes a non-numeric sequence-number from a parsed document', () => {
    const flow: CalmFlow = {
      'unique-id': 'f',
      name: 'F',
      description: 'F',
      transitions: [{
        'relationship-unique-id': 'rel-1',
        'sequence-number': '<script>' as unknown as number,
        description: 'd',
      }],
    };
    const svg = renderFlowOverlay(flow, twoEdgeLayouts);
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;');
  });
});

// ---------------------------------------------------------------------------
// Tests for applyFlowDimming
// ---------------------------------------------------------------------------

describe('applyFlowDimming', () => {
  const activeEdgeIds = new Set(['rel-1', 'rel-2']);

  it('Test 5: returns opacity "0.3" for edges not in the active flow', () => {
    const opacity = applyFlowDimming('rel-3', activeEdgeIds, true);
    expect(opacity).toBe('0.3');
  });

  it('Test 6: returns opacity "1" for edges in the active flow', () => {
    const opacity = applyFlowDimming('rel-1', activeEdgeIds, true);
    expect(opacity).toBe('1');
  });

  it('returns "1" when activeFlowEdgeIds is empty (no flow active)', () => {
    const opacity = applyFlowDimming('rel-anything', new Set(), true);
    expect(opacity).toBe('1');
  });

  it('returns "1" for nodes even when a flow is active', () => {
    const opacity = applyFlowDimming('node-x', activeEdgeIds, false);
    expect(opacity).toBe('1');
  });
});

// ---------------------------------------------------------------------------
// Tests for getFlowNodeIds
// ---------------------------------------------------------------------------

describe('getFlowNodeIds', () => {
  it('returns correct source/destination node IDs for flow transitions', () => {
    const nodeIds = getFlowNodeIds(sampleArch, sampleFlow);
    // rel-1: node-a -> node-b, rel-2: node-b -> node-c
    expect(nodeIds.has('node-a')).toBe(true);
    expect(nodeIds.has('node-b')).toBe(true);
    expect(nodeIds.has('node-c')).toBe(true);
    // node-c is only in rel-2 which IS in flow
    expect(nodeIds.size).toBe(3);
  });

  it('returns empty set when flow has no transitions', () => {
    const emptyFlow: CalmFlow = {
      'unique-id': 'empty-flow',
      name: 'Empty',
      description: 'No transitions',
      transitions: [],
    };
    const nodeIds = getFlowNodeIds(sampleArch, emptyFlow);
    expect(nodeIds.size).toBe(0);
  });
});
