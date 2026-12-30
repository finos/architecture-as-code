import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseGenericSvg } from './generic-svg-parser';

const fixture = (name: string) => readFileSync(join(__dirname, '__fixtures__', name), 'utf-8');

describe('parseGenericSvg', () => {
    it('extracts nodes from grouped shapes with text', () => {
        const svg = fixture('generic-simple.svg');
        const result = parseGenericSvg(svg);

        expect(result.sourceFormat).toBe('generic');
        expect(result.nodes.length).toBeGreaterThanOrEqual(3);
    });

    it('extracts labels from text elements', () => {
        const svg = fixture('generic-simple.svg');
        const result = parseGenericSvg(svg);

        const labels = result.nodes.map(n => n.label);
        expect(labels).toContain('API Service');
        expect(labels).toContain('Payment System');
        expect(labels).toContain('User');
    });

    it('classifies shapes correctly', () => {
        const svg = fixture('generic-simple.svg');
        const result = parseGenericSvg(svg);

        const apiService = result.nodes.find(n => n.label === 'API Service');
        const user = result.nodes.find(n => n.label === 'User');

        expect(apiService?.shapeHint).toBe('rounded-rectangle');
        expect(user?.shapeHint).toBe('ellipse');
    });

    it('extracts geometry from shape attributes', () => {
        const svg = fixture('generic-simple.svg');
        const result = parseGenericSvg(svg);

        const apiService = result.nodes.find(n => n.label === 'API Service');
        expect(apiService?.geometry).toEqual({ x: 50, y: 50, width: 180, height: 70 });
    });

    it('detects edges from line elements', () => {
        const svg = fixture('generic-simple.svg');
        const result = parseGenericSvg(svg);

        expect(result.edges.length).toBeGreaterThanOrEqual(1);
    });

    it('returns empty for SVG with no shapes', () => {
        const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text x="10" y="20">Hello</text></svg>';
        const result = parseGenericSvg(svg);
        expect(result.nodes).toHaveLength(0);
    });

    it('detects containment, and keeps absolute coordinates', () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg">
            <g id="outer"><rect x="10" y="10" width="400" height="300"/><text x="30" y="30">Container</text></g>
            <g id="inner"><rect x="50" y="50" width="100" height="60"/><text x="100" y="80">Child</text></g>
        </svg>`;
        const result = parseGenericSvg(svg);

        const child = result.nodes.find(n => n.label === 'Child');
        const container = result.nodes.find(n => n.label === 'Container');
        expect(child?.parentId).toBe(container?.id);
        expect(child?.geometry).toEqual({ x: 50, y: 50, width: 100, height: 60 });
    });

    it('handles tspan text elements', () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg">
            <g id="n1">
                <rect x="10" y="10" width="150" height="60"/>
                <text x="85" y="45"><tspan>Multi</tspan><tspan>Line</tspan></text>
            </g>
        </svg>`;
        const result = parseGenericSvg(svg);

        expect(result.nodes).toHaveLength(1);
        expect(result.nodes[0]?.label).toBe('Multi Line');
    });

    it('assigns IDs from group id attribute', () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg">
            <g id="my-custom-id">
                <rect x="10" y="10" width="150" height="60"/>
                <text x="85" y="45">Named</text>
            </g>
        </svg>`;
        const result = parseGenericSvg(svg);

        expect(result.nodes[0]?.id).toBe('my-custom-id');
    });

    it('generates fallback IDs when no id attribute', () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg">
            <g>
                <rect x="10" y="10" width="150" height="60"/>
                <text x="85" y="45">NoId</text>
            </g>
        </svg>`;
        const result = parseGenericSvg(svg);

        expect(result.nodes[0]?.id).toMatch(/^node-\d+$/);
    });

    it('handles circle shapes', () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg">
            <g id="c1">
                <circle cx="100" cy="100" r="40"/>
                <text x="100" y="105">Hub</text>
            </g>
        </svg>`;
        const result = parseGenericSvg(svg);

        expect(result.nodes).toHaveLength(1);
        expect(result.nodes[0]?.shapeHint).toBe('ellipse');
        expect(result.nodes[0]?.geometry).toEqual({ x: 60, y: 60, width: 80, height: 80 });
    });

    it('ignores shapes smaller than minimum size', () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg">
            <g id="tiny"><rect x="0" y="0" width="10" height="10"/><text x="5" y="5">Tiny</text></g>
            <g id="big"><rect x="100" y="100" width="150" height="60"/><text x="175" y="130">Big</text></g>
        </svg>`;
        const result = parseGenericSvg(svg);

        expect(result.nodes).toHaveLength(1);
        expect(result.nodes[0]?.label).toBe('Big');
    });

    it('detects polyline edges between nodes', () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg">
            <g id="a"><rect x="10" y="10" width="100" height="50"/><text x="60" y="35">A</text></g>
            <g id="b"><rect x="300" y="10" width="100" height="50"/><text x="350" y="35">B</text></g>
            <polyline points="110,35 300,35" stroke="#000"/>
        </svg>`;
        const result = parseGenericSvg(svg);

        expect(result.edges).toHaveLength(1);
        expect(result.edges[0]?.sourceId).toBe('a');
        expect(result.edges[0]?.targetId).toBe('b');
    });

    it('does not create edge when endpoints are too far from nodes', () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg">
            <g id="a"><rect x="10" y="10" width="100" height="50"/><text x="60" y="35">A</text></g>
            <line x1="500" y1="500" x2="600" y2="600" stroke="#000"/>
        </svg>`;
        const result = parseGenericSvg(svg);

        expect(result.edges).toHaveLength(0);
    });

    it('handles standalone shapes not in groups with nearby text', () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg">
            <rect x="50" y="50" width="120" height="60"/>
            <text x="110" y="80">Standalone</text>
        </svg>`;
        const result = parseGenericSvg(svg);

        expect(result.nodes).toHaveLength(1);
        expect(result.nodes[0]?.label).toBe('Standalone');
    });

    it('extracts nodes from nested groups', () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg">
            <g id="outer">
                <rect x="0" y="0" width="500" height="400"/>
                <text x="250" y="30">Outer</text>
                <g id="inner">
                    <rect x="50" y="50" width="150" height="60"/>
                    <text x="125" y="80">Inner</text>
                </g>
            </g>
        </svg>`;
        const result = parseGenericSvg(svg);

        const labels = result.nodes.map(n => n.label);
        expect(labels).toContain('Outer');
        expect(labels).toContain('Inner');
    });

    it('assigns child to nearest container, not outermost', () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg">
            <g id="grand"><rect x="0" y="0" width="600" height="400"/><text x="10" y="20">Grand</text></g>
            <g id="mid"><rect x="50" y="50" width="400" height="300"/><text x="60" y="70">Mid</text></g>
            <g id="leaf"><rect x="100" y="100" width="100" height="60"/><text x="150" y="130">Leaf</text></g>
        </svg>`;
        const result = parseGenericSvg(svg);

        const leaf = result.nodes.find(n => n.label === 'Leaf');
        const mid = result.nodes.find(n => n.label === 'Mid');
        expect(leaf?.parentId).toBe(mid?.id);
    });

    it('applies translate transform on group to child geometry', () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg">
            <g id="shifted" transform="translate(100, 200)">
                <rect x="10" y="10" width="150" height="60"/>
                <text x="85" y="45">Shifted</text>
            </g>
        </svg>`;
        const result = parseGenericSvg(svg);

        expect(result.nodes).toHaveLength(1);
        expect(result.nodes[0]?.geometry).toEqual({ x: 110, y: 210, width: 150, height: 60 });
    });

    it('accumulates nested translate transforms', () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg">
            <g transform="translate(50, 0)">
                <g id="n1" transform="translate(0, 100)">
                    <rect x="10" y="10" width="150" height="60"/>
                    <text x="85" y="45">Deep</text>
                </g>
            </g>
        </svg>`;
        const result = parseGenericSvg(svg);

        expect(result.nodes).toHaveLength(1);
        expect(result.nodes[0]?.geometry).toEqual({ x: 60, y: 110, width: 150, height: 60 });
    });

    it('ignores non-translate transforms gracefully', () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg">
            <g id="rotated" transform="rotate(45)">
                <rect x="10" y="10" width="150" height="60"/>
                <text x="85" y="45">Rotated</text>
            </g>
        </svg>`;
        const result = parseGenericSvg(svg);

        expect(result.nodes).toHaveLength(1);
        expect(result.nodes[0]?.geometry).toEqual({ x: 10, y: 10, width: 150, height: 60 });
    });

    it('applies scale() transform to geometry', () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg">
            <g id="scaled" transform="scale(2)">
                <rect x="10" y="10" width="100" height="50"/>
                <text x="60" y="35">Scaled</text>
            </g>
        </svg>`;
        const result = parseGenericSvg(svg);

        expect(result.nodes).toHaveLength(1);
        expect(result.nodes[0]?.geometry).toEqual({ x: 20, y: 20, width: 200, height: 100 });
    });

    it('applies scale(sx, sy) with different axes', () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg">
            <g id="asym" transform="scale(2, 3)">
                <rect x="10" y="10" width="100" height="50"/>
                <text x="60" y="35">Asym</text>
            </g>
        </svg>`;
        const result = parseGenericSvg(svg);

        expect(result.nodes).toHaveLength(1);
        expect(result.nodes[0]?.geometry).toEqual({ x: 20, y: 30, width: 200, height: 150 });
    });

    it('extracts scale from matrix() transform', () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg">
            <g id="mat" transform="matrix(2, 0, 0, 3, 50, 100)">
                <rect x="10" y="10" width="100" height="50"/>
                <text x="60" y="35">Matrix</text>
            </g>
        </svg>`;
        const result = parseGenericSvg(svg);

        expect(result.nodes).toHaveLength(1);
        expect(result.nodes[0]?.geometry).toEqual({ x: 70, y: 130, width: 200, height: 150 });
    });

    it('detects edges from line inside a translated group', () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg">
            <g id="a"><rect x="10" y="10" width="100" height="50"/><text x="60" y="35">A</text></g>
            <g id="b"><rect x="310" y="210" width="100" height="50"/><text x="360" y="235">B</text></g>
            <g transform="translate(300, 200)">
                <line x1="-190" y1="-165" x2="60" y2="35" stroke="#000"/>
            </g>
        </svg>`;
        const result = parseGenericSvg(svg);

        expect(result.edges).toHaveLength(1);
        expect(result.edges[0]?.sourceId).toBe('a');
        expect(result.edges[0]?.targetId).toBe('b');
    });

    it('detects polyline edges inside a translated group', () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg">
            <g id="a"><rect x="10" y="10" width="100" height="50"/><text x="60" y="35">A</text></g>
            <g id="b"><rect x="310" y="10" width="100" height="50"/><text x="360" y="35">B</text></g>
            <g transform="translate(200, 0)">
                <polyline points="-90,35 110,35" stroke="#000"/>
            </g>
        </svg>`;
        const result = parseGenericSvg(svg);

        expect(result.edges).toHaveLength(1);
        expect(result.edges[0]?.sourceId).toBe('a');
        expect(result.edges[0]?.targetId).toBe('b');
    });

    it('matches line edge endpoints to inner nodes, not enclosing container', () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg">
            <g id="box"><rect x="0" y="0" width="600" height="400"/><text x="10" y="20">Container</text></g>
            <g id="a"><rect x="50" y="150" width="100" height="60"/><text x="100" y="180">A</text></g>
            <g id="b"><rect x="400" y="150" width="100" height="60"/><text x="450" y="180">B</text></g>
            <line x1="150" y1="180" x2="400" y2="180" stroke="#000"/>
        </svg>`;
        const result = parseGenericSvg(svg);

        expect(result.edges).toHaveLength(1);
        expect(result.edges[0]?.sourceId).toBe('a');
        expect(result.edges[0]?.targetId).toBe('b');
    });

    it('matches polyline edge endpoints to inner nodes, not enclosing container', () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg">
            <g id="box"><rect x="0" y="0" width="600" height="400"/><text x="10" y="20">Container</text></g>
            <g id="a"><rect x="50" y="150" width="100" height="60"/><text x="100" y="180">A</text></g>
            <g id="b"><rect x="400" y="150" width="100" height="60"/><text x="450" y="180">B</text></g>
            <polyline points="150,180 275,180 400,180" stroke="#000"/>
        </svg>`;
        const result = parseGenericSvg(svg);

        expect(result.edges).toHaveLength(1);
        expect(result.edges[0]?.sourceId).toBe('a');
        expect(result.edges[0]?.targetId).toBe('b');
    });

    it('composes scale then translate in correct SVG order', () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg">
            <g id="st" transform="scale(2) translate(10,10)">
                <rect x="0" y="0" width="50" height="30"/>
                <text x="25" y="15">ST</text>
            </g>
        </svg>`;
        const result = parseGenericSvg(svg);

        expect(result.nodes).toHaveLength(1);
        // scale(2) translate(10,10): translate first → (0+10, 0+10), then scale → (20, 20)
        expect(result.nodes[0]?.geometry).toEqual({ x: 20, y: 20, width: 100, height: 60 });
    });

    it('composes translate then scale in correct SVG order', () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg">
            <g id="ts" transform="translate(10,10) scale(2)">
                <rect x="0" y="0" width="50" height="30"/>
                <text x="25" y="15">TS</text>
            </g>
        </svg>`;
        const result = parseGenericSvg(svg);

        expect(result.nodes).toHaveLength(1);
        // translate(10,10) scale(2): scale first → (0*2, 0*2)=(0,0), then translate → (10, 10)
        expect(result.nodes[0]?.geometry).toEqual({ x: 10, y: 10, width: 100, height: 60 });
    });

    it('composes multiple translate transforms', () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg">
            <g id="tt" transform="translate(10,10) translate(20,30)">
                <rect x="0" y="0" width="100" height="50"/>
                <text x="50" y="25">TT</text>
            </g>
        </svg>`;
        const result = parseGenericSvg(svg);

        expect(result.nodes).toHaveLength(1);
        expect(result.nodes[0]?.geometry).toEqual({ x: 30, y: 40, width: 100, height: 50 });
    });

    it('assigns nearest text to standalone shape, not first within radius', () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg">
            <rect x="50" y="50" width="100" height="60"/>
            <text x="200" y="80">Far Label</text>
            <text x="100" y="80">Near Label</text>
        </svg>`;
        const result = parseGenericSvg(svg);

        expect(result.nodes).toHaveLength(1);
        expect(result.nodes[0]?.label).toBe('Near Label');
    });

    it('line endpoint inside container resolves to nearby child, not the container', () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg">
            <g id="zone"><rect x="0" y="0" width="600" height="400"/><text x="10" y="20">Zone</text></g>
            <g id="boxA"><rect x="50" y="50" width="100" height="60"/><text x="100" y="80">A</text></g>
            <g id="boxB"><rect x="400" y="50" width="100" height="60"/><text x="450" y="80">B</text></g>
            <line x1="150" y1="80" x2="400" y2="80" stroke="#000"/>
        </svg>`;
        const result = parseGenericSvg(svg);

        expect(result.edges).toHaveLength(1);
        expect(result.edges[0]?.sourceId).toBe('boxA');
        expect(result.edges[0]?.targetId).toBe('boxB');
    });

    it('applies parent transform to text coordinates for label matching', () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg">
            <g transform="translate(1000, 0)">
                <rect x="10" y="10" width="150" height="60"/>
                <text x="85" y="45">Translated Label</text>
            </g>
        </svg>`;
        const result = parseGenericSvg(svg);

        expect(result.nodes).toHaveLength(1);
        expect(result.nodes[0]?.label).toBe('Translated Label');
    });
});

describe('the shape that a line end joins (#4296)', () => {
    const rect = (id: string, x: number, y: number, w = 100, h = 60) => `<g id="${id}"><rect x="${x}" y="${y}" width="${w}" height="${h}"/></g>`;
    const joins = (body: string) => parseGenericSvg(`<svg>${body}</svg>`).edges.map((e) => `${e.sourceId}>${e.targetId}`);

    it.each([1, 5, 10, 14, 15, 40])('is the one that the end touches, with %i pixels between the shapes', (gap) => {
        expect(joins(rect('A', 0, 0) + rect('B', 100 + gap, 0) + `<line x1="100" y1="30" x2="${100 + gap}" y2="30"/>`)).toEqual(['A>B']);
    });

    it('is the closer shape when the end touches neither', () => {
        expect(joins(rect('A', 0, 0) + rect('B', 112, 0) + rect('C', 300, 0) + '<line x1="108" y1="30" x2="300" y2="30"/>')).toEqual(['B>C']);
    });

    it('is the inner shape when the end is in its container and near it', () => {
        expect(joins(rect('K', 0, 0, 400, 300) + rect('a', 20, 20) + rect('B', 600, 0) + '<line x1="128" y1="50" x2="600" y2="30"/>')).toEqual(['a>B']);
    });
});

const twoShapes = (connector: string) => parseGenericSvg(`<svg>
    <g id="A"><rect x="0" y="0" width="100" height="60"/></g>
    <g id="B"><rect x="300" y="0" width="100" height="60"/></g>
    ${connector}</svg>`).edges.map((e) => `${e.sourceId}>${e.targetId}`);

describe('the points of a polyline (#4297)', () => {
    it.each(['100,30 300,30', '100 30 300 30', '100, 30 300, 30', ' 100,30 300,30 ', '100,30,200,90,300,30', '1e2,3e1 3e2,+30.0'])(
        'are numbers in pairs: "%s"', (points) => {
            expect(twoShapes(`<polyline points="${points}"/>`)).toEqual(['A>B']);
        });

    it.each(['', '100,30', 'a,b c,d', '100,30 1e999,30'])('give no relationship from "%s"', (points) => {
        expect(twoShapes(`<polyline points="${points}"/>`)).toEqual([]);
    });
});

describe('a connector drawn as a path (#4359)', () => {
    it.each([
        'M 100 30 L 300 30',
        'M100,30H300',
        'M 100 30 C 160 30, 240 30, 300 30',
        'm 100 30 h 100 v 40 h 100 v -40',
        'M100 30 150 30 300 30',
        'M100 30 S 200 90 300 30',
        'M100 30 Q 200 90 250 30 T 300 30',
        'M100 30 a100 50 0 01200 0',
        'M100 30l1e2 0l100 0',
        'M100 30 L 200 30 M 200 30 L 300 30',
    ])('joins its first and last points: "%s"', (d) => {
        expect(twoShapes(`<path d="${d}" fill="none"/>`)).toEqual(['A>B']);
    });

    it.each([
        ['is closed', 'd="M 100 30 L 300 30 L 200 90 Z"'],
        ['is filled', 'd="M 100 30 L 300 30" fill="black"'],
        ['is filled by its style', 'd="M 100 30 L 300 30" style="stroke: red; fill: #000"'],
        ['jumps to another line', 'd="M 100 30 L 150 30 M 250 30 L 300 30"'],
        ['has no line', 'd="M 100 30"'],
        ['has no start', 'd="L 100 30 L 300 30"'],
        ['has a command that SVG does not have', 'd="M 100 30 X 300 30"'],
        ['has too few numbers', 'd="M 100 30 L 300"'],
        ['has no data', ''],
    ])('gives no relationship when it %s', (_why, attributes) => {
        expect(twoShapes(`<path ${attributes}/>`)).toEqual([]);
    });

    it('is read with no fill, in a group with a transform, and not in a marker', () => {
        expect(twoShapes('<g transform="translate(0, 10)"><path style="fill: none" d="M100 20H300"/></g>')).toEqual(['A>B']);
        expect(twoShapes('<defs><path d="M100 30H300"/></defs><marker><path d="M100 30H300"/></marker>')).toEqual([]);
    });
});

describe('two shapes with one id', () => {
    it.each([
        ['the file gives it twice', 'x', 'x'],
        ['the file gives one that the parser makes up', 'node-0', undefined],
    ])('stay two shapes when %s', (_how, first, second) => {
        const shape = (id: string | undefined, x: number) => `<g${id ? ` id="${id}"` : ''}><rect x="${x}" y="0" width="100" height="60"/></g>`;
        const order = second === undefined ? shape(second, 300) + shape(first, 0) : shape(first, 0) + shape(second, 300);
        const { nodes, edges } = parseGenericSvg(`<svg>${order}<line x1="100" y1="30" x2="300" y2="30"/></svg>`);

        expect(new Set(nodes.map((n) => n.id)).size).toBe(2);
        expect(edges).toHaveLength(1);
    });
});

describe('the label of a shape', () => {
    const labelled = (label: string) => parseGenericSvg(`<svg><g class="node" id="n"><rect x="0" y="0" width="150" height="60"/>${label}</g></svg>`);
    const html = (body: string) => `<g class="label"><rect></rect><foreignObject><div xmlns="http://www.w3.org/1999/xhtml"><span><p>${body}</p></span></div></foreignObject></g>`;

    it.each([
        ['HTML, as Mermaid writes it', html('Web <b>shop</b>'), 'Web shop'],
        ['HTML with a line break', html('Order API<br>handles orders'), 'Order API\nhandles orders'],
        ['HTML with a closed line break', html('Order API<br />handles orders'), 'Order API\nhandles orders'],
        ['text in nested groups', '<g class="label"><g><rect class="background" x="-5" y="-5" width="90" height="23"/><text><tspan><tspan>Payments</tspan><tspan> &amp;</tspan><tspan> Billing</tspan></tspan></text></g></g>', 'Payments & Billing'],
        ['entities', '<text>a &lt; b &gt; c &quot;d&quot; &#35; &#x41; &amp;lt;</text>', 'a < b > c "d" # A &lt;'],
        ['a number that is no character', '<text>a &#99999999; b &#0; c</text>', 'a b c'],
        ['tags, which are not kept', html('<img src="x" onerror="alert(1)"><script>s</script>Name'), 'Name'],
    ])('is read from %s', (_from, label, expected) => {
        expect(labelled(label).nodes.map((n) => n.label)).toEqual([expected]);
    });

    it('makes no node of the backdrop of an edge label', () => {
        const edgeLabel = '<g class="edgeLabel"><g class="label"><g><rect class="background" x="-23" y="-3" width="46" height="23"/><text>HTTPS</text></g></g></g>';

        expect(parseGenericSvg(`<svg>${edgeLabel}</svg>`).nodes).toEqual([]);
    });

    it('is not taken from a shape that is inside the group', () => {
        const { nodes } = parseGenericSvg('<svg><g id="K"><rect x="0" y="0" width="400" height="300"/>'
            + '<g id="a"><rect x="20" y="20" width="100" height="60"/><text>Inner</text></g></g></svg>');

        expect(nodes.map((n) => [n.id, n.label])).toEqual([['K', ''], ['a', 'Inner']]);
    });
});

describe('a shape drawn as a path or a polygon (#4360)', () => {
    const shapes = (body: string) => parseGenericSvg(`<svg>${body}</svg>`).nodes.map((n) => {
        const { x, y, width, height } = n.geometry;
        return [n.label, ...[x, y, width, height].map(Math.round)];
    });
    const group = (body: string) => `<g id="n">${body}<g class="label"><text>N</text></g></g>`;

    it.each([
        ['a polygon', '<polygon points="50,0 100,40 50,80 0,40"/>', [0, 0, 100, 80]],
        ['a polygon with a transform', '<polygon points="0,0 100,0 100,80 0,80" transform="translate(10, 20)"/>', [10, 20, 100, 80]],
        ['a path that is closed', '<path d="M0 0H100V80H0Z"/>', [0, 0, 100, 80]],
        ['a path that ends where it starts', '<path d="M0 0 h100 v80 h-100 v-80"/>', [0, 0, 100, 80]],
        ['a cylinder, with its curved ends', '<path d="M0,13 a72,13 0,0,0 144,0 a72,13 0,0,0 -144,0 l0,58 a72,13 0,0,0 144,0 l0,-58"/>', [0, 0, 144, 84]],
        ['two paths in a group, as Mermaid draws rounded ends', '<g class="basic label-container"><path d="M0 0H100V80H0Z" stroke="none" fill="#fff"/><path d="M0 0H100V80H0Z" stroke="#333" fill="none"/></g>', [0, 0, 100, 80]],
    ])('is read from %s', (_what, body, [x, y, width, height]) => {
        expect(shapes(group(body))).toEqual([['N', x, y, width, height]]);
        expect(shapes(body)).toHaveLength(1);
    });

    it.each([
        ['an open path', '<path d="M0 0H100V80"/>'],
        ['a small arrowhead', '<polygon points="0,0 10,5 0,10"/>'],
        ['a backdrop with no line round it, as Graphviz draws', '<g><polygon fill="white" stroke="none" points="0,0 500,0 500,400 0,400"/></g>'],
        ['a backdrop that says so in its style', '<g><polygon style="fill: white; stroke: none" points="0,0 500,0 500,400 0,400"/></g>'],
        ['a path in a marker', '<marker><path d="M0 0H100V80H0Z"/></marker>'],
        ['a path that cannot be read', '<path d="M0 0H100V80Q"/>'],
    ])('is not read from %s', (_what, body) => {
        expect(shapes(body)).toEqual([]);
    });

    it('is not a node of its own when it decorates a shape, and the largest one of a group is its shape', () => {
        const icon = '<path d="M5 5H35V35H5Z"/>';

        expect(shapes(group(`<rect x="0" y="0" width="100" height="80"/>${icon}`))).toEqual([['N', 0, 0, 100, 80]]);
        expect(shapes(group(`${icon}<polygon points="0,0 100,0 100,80 0,80"/>`))).toEqual([['N', 0, 0, 100, 80]]);
    });

    it('reads a large path without a stack fault', () => {
        expect(shapes(`<path d="M0 0${'l1 0'.repeat(200_000)}l0 100Z"/>`)).toHaveLength(1);
    });
});

describe('several named shapes in one group, as on a layer', () => {
    const rect = (x: number, label: string) => `<rect x="${x}" y="0" width="120" height="60"/><text x="${x + 10}" y="30">${label}</text>`;
    // Larger than each box, so that it is not taken for the decoration of one
    const cylinder = '<path d="M600 10 a60,10 0,0,0 120,0 a60,10 0,0,0 -120,0 l0,80 a60,10 0,0,0 120,0 l0,-80"/>'
        + '<text x="630" y="60">Stock</text>';
    const names = (svg: string) => parseGenericSvg(svg).nodes.map((n) => [n.label, Math.round(n.geometry.x)]);

    it('gives each shape the name that starts in it', () => {
        const { nodes, edges } = parseGenericSvg(`<svg><g id="layer1">${rect(0, 'Web')}${rect(300, 'Orders')}${cylinder}`
            + '<path fill="none" d="M120 30H300"/><path fill="none" d="M420 30H600"/></g></svg>');

        expect(nodes.map((n) => [n.label, Math.round(n.geometry.x)])).toEqual([['Web', 0], ['Orders', 300], ['Stock', 600]]);
        expect(edges).toHaveLength(2);
    });

    it('names the smallest shape that a text starts in, where the text has its place on a `tspan`', () => {
        const svg = '<svg><g><rect x="0" y="0" width="500" height="300"/><text><tspan x="10" y="20">Zone</tspan></text>'
            + '<rect x="50" y="50" width="120" height="60"/><text><tspan x="60" y="80">API</tspan></text>'
            + '<rect x="50" y="150" width="120" height="60"/></g></svg>';

        expect(names(svg)).toEqual([['Zone', 0], ['API', 50], ['', 50]]);
    });

    it('leaves a group with one named shape as one node', () => {
        expect(names(`<svg><g>${rect(0, 'Web')}<rect x="80" y="5" width="30" height="30"/></g></svg>`)[0]).toEqual(['Web', 0]);
    });
});

describe('an icon in its own group inside a node', () => {
    const node = (name: string, x: number) => `<g transform="translate(${x},0)"><rect width="120" height="60"/><text>${name}</text>`
        + '<g><g><path d="M5 5H37V37H5Z"/></g></g></g>';

    it('is not a node', () => {
        const { nodes, edges } = parseGenericSvg(`<svg>${node('Orders', 0)}${node('Stock', 300)}<line x1="120" y1="30" x2="300" y2="30"/></svg>`);

        expect(nodes.map((n) => n.label)).toEqual(['Orders', 'Stock']);
        expect(edges).toMatchObject([{ sourceId: nodes[0]!.id, targetId: nodes[1]!.id }]);
    });

    it('but a named path there is', () => {
        const svg = '<svg><g><rect width="300" height="200"/><text>Zone</text><g><path d="M20 20H140V80H20Z"/><text>DB</text></g></g></svg>';

        expect(parseGenericSvg(svg).nodes.map((n) => n.label)).toEqual(['Zone', 'DB']);
    });
});

describe('a connector with no stroke, drawn to be easier to click', () => {
    it.each([
        ['<path fill="none" stroke="transparent" d="M120 30H300"/>'],
        ['<line stroke="none" x1="120" y1="30" x2="300" y2="30"/>'],
        ['<polyline fill="none" style="stroke: transparent" points="120,30 300,30"/>'],
    ])('is not a relationship: %s', (hidden) => {
        const shape = (id: string, x: number) => `<g id="${id}"><rect x="${x}" width="120" height="60"/></g>`;
        const { edges } = parseGenericSvg(`<svg>${shape('a', 0)}${shape('b', 300)}${hidden}<path fill="none" stroke="#000" d="M120 30H300"/></svg>`);

        expect(edges).toHaveLength(1);
    });
});

describe('a group that its tool marks as a node', () => {
    const polygon = (x: number, y: number, w: number, h: number) =>
        `<polygon fill="none" stroke="black" points="${x},${y} ${x + w},${y} ${x + w},${y + h} ${x},${y + h} ${x},${y}"/>`;
    const rect = (x: number, y: number, w: number, h: number) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="black"/>`;
    const text = (x: number, y: number, value: string) => `<text x="${x}" y="${y}">${value}</text>`;
    const rounded = '<path fill="none" stroke="black" d="M12,68C6,68 0,62 0,56C0,56 0,12 0,12C0,6 6,0 12,0C12,0 154,0 154,0C160,0 166,6 166,12'
        + 'C166,12 166,56 166,56C166,62 160,68 154,68C154,68 12,68 12,68"/>';

    // Tables as Graphviz draws them: the border has more space inside it than there is between two cells
    const plain = (cell: typeof polygon) => cell(3, 3, 160, 30) + text(40, 22, 'Orders') + cell(3, 35, 78, 30) + text(12, 55, 'id')
        + cell(83, 35, 80, 30) + text(90, 55, 'int') + cell(0, 0, 166, 68);
    it.each([
        ['polygons', plain(polygon)],
        ['rectangles', plain(rect)],
        ['a column too narrow to be a node', polygon(3, 3, 160, 30) + text(40, 22, 'Orders') + polygon(3, 35, 14, 30) + text(6, 55, '1')
            + polygon(19, 35, 144, 30) + text(30, 55, 'id') + polygon(0, 0, 166, 68)],
        ['round corners', polygon(3, 3, 160, 30) + text(40, 22, 'Orders') + polygon(3, 35, 160, 30) + text(12, 55, 'id') + rounded],
    ])('is one node, as a table with %s is', (_with, cells) => {
        const table = (x: number) => `<g class="node" transform="translate(${x},0)">${cells}</g>`;

        const { nodes, edges } = parseGenericSvg(`<svg><g class="graph">${table(0)}${table(300)}<path fill="none" stroke="black" d="M166 50H300"/></g></svg>`);

        expect(nodes.map((n) => [n.label, n.geometry.width, n.geometry.height])).toEqual([['Orders', 166, 68], ['Orders', 166, 68]]);
        expect(edges).toHaveLength(1);
    });

    it('is as large as all its shapes together', () => {
        const { nodes } = parseGenericSvg(`<svg><g class="node">${polygon(0, 0, 160, 30)}${text(40, 20, 'Orders')}${polygon(0, 30, 80, 30)}${text(10, 50, 'id')}</g></svg>`);

        expect(nodes.map((n) => [n.label, n.geometry.width, n.geometry.height])).toEqual([['Orders', 160, 60]]);
    });
});

describe('the label of a line inside a container, on a layer', () => {
    it('does not go to the container', () => {
        const svg = '<svg><g><rect width="600" height="300"/><text x="20" y="20">VPC</text>'
            + '<rect x="30" y="50" width="120" height="60"/><text x="60" y="80">Orders</text>'
            + '<rect x="400" y="50" width="120" height="60"/><text x="430" y="80">Stock</text>'
            + '<path fill="none" d="M150 80H400"/><text x="230" y="70">reserves</text></g></svg>';

        expect(parseGenericSvg(svg).nodes.map((n) => n.label)).toEqual(['VPC', 'Orders', 'Stock']);
    });
});

describe('shapes on a layer that touch but are not the cells of a table', () => {
    const rect = (x: number, y: number, w: number, h: number, name = '') =>
        `<rect x="${x}" y="${y}" width="${w}" height="${h}"/>${name && `<text x="${x + 10}" y="${y + h - 5}">${name}</text>`}`;

    it.each([
        ['boxes rest on a bar, with a space between them', rect(0, 0, 150, 60, 'Web') + rect(170, 0, 150, 60, 'Orders') + rect(0, 60, 320, 30, 'Bus'), ['Web', 'Orders', 'Bus']],
        ['boxes rest on both sides of a bar', rect(0, 0, 120, 60, 'Web') + rect(200, 0, 120, 60, 'Orders') + rect(0, 60, 320, 30, 'Bus') + rect(100, 90, 120, 60, 'Stock'), ['Web', 'Orders', 'Bus', 'Stock']],
        ['a block arrow joins two boxes', rect(0, 0, 120, 60, 'Web') + '<polygon stroke="black" points="120,15 150,15 150,5 180,30 150,55 150,45 120,45"/>' + rect(180, 0, 120, 60, 'Orders'), ['Web', 'Orders']],
        ['boxes rest flush on a bar', rect(0, 0, 160, 60, 'Web') + rect(160, 0, 160, 60, 'Orders') + rect(0, 60, 320, 30, 'Bus'), ['Web', 'Orders', 'Bus']],
        ['an arrow as high as the boxes joins them', rect(0, 0, 120, 60, 'Web') + '<polygon stroke="black" points="120,0 180,30 120,60"/>' + rect(180, 0, 120, 60, 'Orders'), ['Web', 'Orders']],
    ])('stay apart where %s', (_how, shapes, expected) => {
        const names = parseGenericSvg(`<svg><g>${shapes}</g></svg>`).nodes.map((n) => n.label).filter(Boolean);

        expect(names).toEqual(expected);
    });
});
