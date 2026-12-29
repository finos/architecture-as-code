import { parse as parseSvg, type ElementNode, type TextNode } from 'svg-parser';
import type { ParsedSvgGraph, SvgNode, SvgEdge, ShapeHint, SvgNodeGeometry } from './types';
import { closeHtmlTags, labelText } from './label-text';
import { makeIdsUnique } from './node-ids';
import { endsOfLine, endsOfPath, endsOfPolyline, outlineOfPath, paintOf, paints, pointsOf, type Point } from './path-data';

type HastNode = ElementNode | TextNode;

const MIN_SHAPE_SIZE = 20;
const EDGE_PROXIMITY_THRESHOLD = 15;

export function parseGenericSvg(svgContent: string): ParsedSvgGraph {
    const root = parseSvg(closeHtmlTags(svgContent));
    const svg = findElement(root.children, 'svg');
    if (!svg) return { nodes: [], edges: [], sourceFormat: 'generic' };

    const nodes: SvgNode[] = [];
    const edges: SvgEdge[] = [];

    const svgTransform = parseTransform(String(svg.properties.transform ?? ''));
    extractNodesFromElement(svg, nodes, svgTransform);
    makeIdsUnique(nodes);
    // Before the lines, which need to know what is inside what
    detectContainment(nodes);
    extractEdgesFromElement(svg, nodes, new Map(nodes.map((n) => [n.id, n])), edges, svgTransform);

    return { nodes, edges, sourceFormat: 'generic' };
}

function findElement(children: HastNode[], tagName: string): ElementNode | null {
    for (const child of children) {
        if (child.type !== 'element') continue;
        if (child.tagName === tagName) return child;
        const found = findElement(child.children, tagName);
        if (found) return found;
    }
    return null;
}

interface Transform2D {
    tx: number;
    ty: number;
    sx: number;
    sy: number;
}

const IDENTITY_TRANSFORM: Transform2D = { tx: 0, ty: 0, sx: 1, sy: 1 };

function composeTransforms(outer: Transform2D, inner: Transform2D): Transform2D {
    return {
        sx: outer.sx * inner.sx,
        sy: outer.sy * inner.sy,
        tx: outer.sx * inner.tx + outer.tx,
        ty: outer.sy * inner.ty + outer.ty,
    };
}

function applyTransformToGeometry(geo: SvgNodeGeometry, accTransform: Transform2D, localTransform: Transform2D): void {
    const localX = localTransform.sx * geo.x + localTransform.tx;
    const localY = localTransform.sy * geo.y + localTransform.ty;
    geo.x = accTransform.sx * localX + accTransform.tx;
    geo.y = accTransform.sy * localY + accTransform.ty;
    geo.width = Math.abs(accTransform.sx * localTransform.sx) * geo.width;
    geo.height = Math.abs(accTransform.sy * localTransform.sy) * geo.height;
}

function extractNodesFromElement(
    element: ElementNode,
    nodes: SvgNode[],
    accTransform: Transform2D = IDENTITY_TRANSFORM,
    decoratesNode = false,
    group: GroupReading = {}
): void {
    const children = element.children;

    for (const child of children) {
        if (child.type !== 'element') continue;

        // The outline of a node is part of it, and not a node
        if (child.tagName === 'g' && !(decoratesNode && isOutline(child))) {
            const groupTransform = parseTransform(String(child.properties.transform ?? ''));
            const childTransform = composeTransforms(accTransform, groupTransform);
            const reading = readGroup(child);
            const node = reading.layer || (decoratesNode && isIcon(child)) ? null
                : tryExtractNodeFromGroup(child, nodes.length, childTransform, reading.table);
            if (node) {
                nodes.push(node);
            }
            extractNodesFromElement(child, nodes, childTransform, !!node || decoratesNode, reading);
        }
    }

    const capturedBounds = nodes.map(n => n.geometry);
    for (const child of children) {
        if (child.type !== 'element') continue;
        const tag = child.tagName;

        // A cell of a table is part of its node
        if (group.table?.some((cell) => cell.element === child)) continue;
        const outline = tag === 'path' || tag === 'polygon';
        if (tag === 'rect' || tag === 'ellipse' || tag === 'circle' || (outline && !decoratesNode)) {
            const geo = getShapeGeometry(tag, child.properties);
            if (!geo || geo.width < MIN_SHAPE_SIZE || geo.height < MIN_SHAPE_SIZE) continue;

            const elTransform = parseTransform(String(child.properties.transform ?? ''));
            applyTransformToGeometry(geo, accTransform, elTransform);

            if (overlapsExisting(geo, capturedBounds)) continue;

            // On a layer, a text names only the shape that it starts in
            const label = group.layer ? group.layer.get(child) : findNearbyTextInElement(element, geo, { tx: accTransform.tx, ty: accTransform.ty });
            const id = String(child.properties.id ?? `node-${nodes.length}`);
            nodes.push({
                id,
                label: label ?? '',
                shapeHint: classifyTag(tag, child.properties),
                geometry: geo,
                styleProps: {},
            });
            capturedBounds.push(geo);
        }
    }
}

function tryExtractNodeFromGroup(
    g: ElementNode,
    index: number,
    accTransform: Transform2D,
    table?: Shape[]
): SvgNode | null {
    let shapeGeo: SvgNodeGeometry | null = null;
    let shapeHint: ShapeHint = 'unknown';
    // The largest shape is the node, and the others decorate it
    for (const { tag, props, geo } of shapesOf(g)) {
        if (!shapeGeo || geo.width * geo.height > shapeGeo.width * shapeGeo.height) {
            shapeGeo = geo;
            shapeHint = classifyTag(tag, props);
        }
    }

    if (!shapeGeo || shapeGeo.width < MIN_SHAPE_SIZE || shapeGeo.height < MIN_SHAPE_SIZE) {
        return null;
    }

    // A table is as large as all its cells
    if (table) shapeGeo = boundsOf(table.flatMap(({ geo }) => [geo, { x: geo.x + geo.width, y: geo.y + geo.height }]))!;
    applyTransformToGeometry(shapeGeo, accTransform, IDENTITY_TRANSFORM);

    const id = String(g.properties.id ?? `node-${index}`);
    const label = labelOf(g);
    return { id, label, shapeHint, geometry: shapeGeo, styleProps: {} };
}

function applyPoint(point: { x: number; y: number }, t: Transform2D): { x: number; y: number } {
    return { x: t.sx * point.x + t.tx, y: t.sy * point.y + t.ty };
}

function extractEdgesFromElement(
    element: ElementNode,
    nodes: SvgNode[],
    byId: Map<string, SvgNode>,
    edges: SvgEdge[],
    accTransform: Transform2D = IDENTITY_TRANSFORM
): void {
    for (const child of element.children) {
        if (child.type !== 'element') continue;
        const tag = child.tagName;
        const props = child.properties;
        const elTransform = composeTransforms(accTransform, parseTransform(String(props.transform ?? '')));

        // With no stroke it is not seen: some tools lay one under a connector, to make it easier to click
        const ends = hasNoLine(props) ? null
            : tag === 'line' ? endsOfLine(props)
            : tag === 'polyline' ? endsOfPolyline(String(props.points ?? ''))
                // A filled path is a shape, such as an arrowhead. With no `fill` it is taken as a line.
                : tag === 'path' && !paints(paintOf(props, 'fill') ?? 'none') ? endsOfPath(String(props.d ?? ''))
                    : null;
        if (ends) {
            const source = findNearestNode(applyPoint(ends.start, elTransform), nodes, byId);
            const target = findNearestNode(applyPoint(ends.end, elTransform), nodes, byId);
            if (source && target && source !== target) {
                edges.push({ id: String(props.id ?? `edge-${edges.length}`), sourceId: source.id, targetId: target.id });
            }
        } else if (tag === 'g') {
            extractEdgesFromElement(child, nodes, byId, edges, elTransform);
        }
    }
}

/**
 * The shape that a line end joins: the closest one within reach, and of two as close, the smaller. A shape
 * that holds another one within reach gives way to it.
 */
function findNearestNode(point: { x: number; y: number }, nodes: SvgNode[], byId: Map<string, SvgNode>): SvgNode | null {
    // One pass, with nothing made for a shape out of reach: this runs for each end of each line
    const near: { node: SvgNode; distance: number; area: number }[] = [];
    for (const node of nodes) {
        const distance = distanceToNodeBorder(point, node.geometry);
        if (distance < EDGE_PROXIMITY_THRESHOLD) near.push({ node, distance, area: node.geometry.width * node.geometry.height });
    }
    const holders = new Set<string>();
    for (const { node } of near) {
        for (let id = node.parentId; id && !holders.has(id); id = byId.get(id)?.parentId) holders.add(id);
    }
    near.sort((a, b) => a.distance - b.distance || a.area - b.area);
    return near.find((c) => !holders.has(c.node.id))?.node ?? null;
}

function distanceToNodeBorder(point: { x: number; y: number }, geo: SvgNodeGeometry): number {
    const { x, y, width, height } = geo;

    if (point.x >= x && point.x <= x + width && point.y >= y && point.y <= y + height) {
        return 0;
    }

    const nearestX = Math.max(x, Math.min(point.x, x + width));
    const nearestY = Math.max(y, Math.min(point.y, y + height));

    return Math.sqrt((point.x - nearestX) ** 2 + (point.y - nearestY) ** 2);
}

function detectContainment(nodes: SvgNode[]): void {
    const byArea = [...nodes].sort((a, b) => {
        const aArea = a.geometry.width * a.geometry.height;
        const bArea = b.geometry.width * b.geometry.height;
        return aArea - bArea;
    });

    for (const child of nodes) {
        if (child.parentId) continue;
        for (const parent of byArea) {
            if (parent.id === child.id) continue;
            if (parent.parentId === child.id) continue;
            if (isFullyContained(child.geometry, parent.geometry)) {
                child.parentId = parent.id;
                break;
            }
        }
    }
}

function isFullyContained(inner: SvgNodeGeometry, outer: SvgNodeGeometry): boolean {
    const margin = 5;
    return (
        inner.x >= outer.x + margin &&
        inner.y >= outer.y + margin &&
        inner.x + inner.width <= outer.x + outer.width - margin &&
        inner.y + inner.height <= outer.y + outer.height - margin
    );
}

function parseTransform(transform: string | undefined): Transform2D {
    if (!transform) return IDENTITY_TRANSFORM;

    const fnPattern = /(translate|scale|matrix)\(([^)]+)\)/g;
    let result = IDENTITY_TRANSFORM;
    let matched = false;
    let m: RegExpExecArray | null;

    while ((m = fnPattern.exec(transform)) !== null) {
        matched = true;
        const fn = m[1];
        const args = m[2]!.split(/[\s,]+/).map(Number);
        let step: Transform2D;

        switch (fn) {
            case 'translate':
                step = { tx: args[0] ?? 0, ty: args[1] ?? 0, sx: 1, sy: 1 };
                break;
            case 'scale': {
                const sx = args[0] ?? 1;
                step = { tx: 0, ty: 0, sx, sy: args[1] ?? sx };
                break;
            }
            case 'matrix': {
                const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = args;
                if (Math.abs(b) < 0.001 && Math.abs(c) < 0.001) {
                    step = { sx: a, sy: d, tx: e, ty: f };
                } else {
                    step = { sx: Math.sqrt(a * a + b * b), sy: Math.sqrt(c * c + d * d), tx: e, ty: f };
                }
                break;
            }
            default:
                continue;
        }

        result = composeTransforms(result, step);
    }

    return matched ? result : IDENTITY_TRANSFORM;
}

function getShapeGeometry(tag: string, props: Record<string, string | number>): SvgNodeGeometry | null {
    // Mermaid draws this behind the text of a label
    if (String(props.class ?? '').split(/\s+/).includes('background')) return null;
    switch (tag) {
        case 'rect': {
            const x = parseFloat(String(props.x ?? '0'));
            const y = parseFloat(String(props.y ?? '0'));
            const width = parseFloat(String(props.width ?? '0'));
            const height = parseFloat(String(props.height ?? '0'));
            if (width === 0 || height === 0) return null;
            return { x, y, width, height };
        }
        case 'ellipse': {
            const cx = parseFloat(String(props.cx ?? '0'));
            const cy = parseFloat(String(props.cy ?? '0'));
            const rx = parseFloat(String(props.rx ?? '0'));
            const ry = parseFloat(String(props.ry ?? '0'));
            if (rx === 0 || ry === 0) return null;
            return { x: cx - rx, y: cy - ry, width: rx * 2, height: ry * 2 };
        }
        case 'circle': {
            const cx = parseFloat(String(props.cx ?? '0'));
            const cy = parseFloat(String(props.cy ?? '0'));
            const r = parseFloat(String(props.r ?? '0'));
            if (r === 0) return null;
            return { x: cx - r, y: cy - r, width: r * 2, height: r * 2 };
        }
        case 'polygon':
            return hasNoLine(props) ? null : boundsOf(pointsOf(String(props.points ?? '')));
        case 'path':
            return hasNoLine(props) ? null : boundsOf(outlineOfPath(String(props.d ?? '')));
        default:
            return null;
    }
}

/**
 * A path or polygon that says it has no line round it is a backdrop or a fill, such as the page that
 * Graphviz draws behind a graph.
 */
function hasNoLine(props: Record<string, string | number>): boolean {
    return !paints(paintOf(props, 'stroke'));
}

function boundsOf(points: Point[]): SvgNodeGeometry | null {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const { x, y } of points) {
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
    }
    return points.length ? { x: left, y: top, width: right - left, height: bottom - top } : null;
}

function classifyTag(tag: string, props: Record<string, string | number>): ShapeHint {
    switch (tag) {
        case 'ellipse':
        case 'circle':
            return 'ellipse';
        case 'rect': {
            const rx = parseFloat(String(props.rx ?? '0'));
            return rx > 0 ? 'rounded-rectangle' : 'rectangle';
        }
        default:
            return 'unknown';
    }
}

interface Shape {
    element: ElementNode;
    tag: string;
    props: Record<string, string | number>;
    geo: SvgNodeGeometry;
}

const isOutlineShape = (tag: string) => tag === 'path' || tag === 'polygon';

/** A group of paths and polygons with no text, which decorates the node that it is in */
function isIcon(g: ElementNode): boolean {
    return !labelOf(g) && shapesOf(g).every(({ tag }) => isOutlineShape(tag));
}

/** Where a text starts. Some tools give it on the first `tspan`. */
function textStart(element: ElementNode): { x: number; y: number } {
    const at = (side: 'x' | 'y'): number | undefined => {
        for (let node: ElementNode | undefined = element; node; node = node.children.find((c): c is ElementNode => typeof c !== 'string' && c.type === 'element')) {
            const value = parseFloat(String(node.properties?.[side] ?? ''));
            if (Number.isFinite(value)) return value;
        }
        return undefined;
    };
    return applyPoint({ x: at('x') ?? 0, y: at('y') ?? 0 }, parseTransform(String(element.properties?.transform ?? '')));
}

/** The gap between two cells of a table, or a cell and its border, as Graphviz leaves it, with room to spare */
const CELL_GAP = 4;

const holds = (outer: SvgNodeGeometry, inner: SvgNodeGeometry) => inner !== outer && inner.x > outer.x && inner.y > outer.y
    && inner.x + inner.width < outer.x + outer.width && inner.y + inner.height < outer.y + outer.height;

/** A `<rect>`, or a polygon or path with each point at a corner of its bounds */
function isRectangle({ tag, props }: Shape): boolean {
    if (tag === 'rect') return true;
    if (!isOutlineShape(tag)) return false;
    const points = tag === 'polygon' ? pointsOf(String(props.points ?? '')) : outlineOfPath(String(props.d ?? ''));
    const { x, y, width, height } = boundsOf(points)!;
    const at = (value: number, side: number, length: number) => Math.abs(value - side) < 0.01 || Math.abs(value - side - length) < 0.01;
    return points.every((p) => at(p.x, x, width) && at(p.y, y, height));
}

/**
 * True when the shapes that hold no other fill the bounds of them all, with no hole wider than the gap
 * between cells. It looks at one row at a time, between the edges of the shapes.
 */
function fillOneRectangle(shapes: Shape[]): boolean {
    const all = shapes.map(({ geo }) => geo);
    const { x, y, width, height } = boundsOf(all.flatMap((g) => [g, { x: g.x + g.width, y: g.y + g.height }]))!;
    const spare = CELL_GAP / 2;
    // Too little area to fill the bounds. This answers at once for a large layer, before each pair is compared.
    if (all.reduce((area, g) => area + (g.width + CELL_GAP) * (g.height + CELL_GAP), 0) < width * height) return false;
    const cells = all.filter((outer) => !all.some((inner) => holds(outer, inner)))
        .map((c) => ({ left: c.x - spare, top: c.y - spare, right: c.x + c.width + spare, bottom: c.y + c.height + spare }))
        .sort((a, b) => a.left - b.left);
    const edges = [...new Set([y, y + height, ...cells.flatMap((c) => [c.top, c.bottom]).filter((e) => e > y && e < y + height)])].sort((a, b) => a - b);
    return edges.slice(1).every((below, i) => {
        const middle = (edges[i]! + below) / 2;
        let reach = x;
        for (const c of cells) {
            if (c.top > middle || c.bottom < middle) continue;
            if (c.left > reach) return false;
            reach = Math.max(reach, c.right);
        }
        return reach >= x + width;
    });
}

/** The text of each shape of a group: each text is of the smallest shape that it starts in. */
function textsOf(g: ElementNode, shapes: Shape[]): Map<Shape, string[]> {
    const texts = new Map<Shape, string[]>();
    for (const child of g.children) {
        if (typeof child === 'string' || child.type !== 'element' || (child.tagName !== 'text' && child.tagName !== 'foreignObject')) continue;
        const text = labelText(child);
        if (!text) continue;
        const { x, y } = textStart(child);
        let smallest: Shape | undefined;
        for (const shape of shapes) {
            const { geo } = shape;
            const inside = x >= geo.x && x <= geo.x + geo.width && y >= geo.y && y <= geo.y + geo.height;
            if (inside && (!smallest || geo.width * geo.height < smallest.geo.width * smallest.geo.height)) smallest = shape;
        }
        if (smallest) texts.set(smallest, [...(texts.get(smallest) ?? []), text]);
    }
    return texts;
}

/** What a group is when more than one of its shapes has its own text. With neither, it is read as one node. */
interface GroupReading {
    /** The shapes are apart, as on a layer, so each is a node. This has the text of each. */
    layer?: Map<ElementNode, string>;
    /** The shapes are rectangles that fill one rectangle, as a table does: these are the cells of its node. */
    table?: Shape[];
}

function readGroup(g: ElementNode): GroupReading {
    const shapes = shapesOf(g);
    if (shapes.length < 2) return {};
    const texts = textsOf(g, shapes);
    if (texts.size < 2) return {};
    if (shapes.every(isRectangle) && fillOneRectangle(shapes)) return { table: shapes };

    // A shape that holds others keeps only its first text: the rest can be the labels of lines inside it
    const holdsOne = ({ geo }: Shape) => shapes.some((inner) => holds(geo, inner.geo));
    return { layer: new Map([...texts].map(([shape, all]) => [shape.element, all.length > 1 && holdsOne(shape) ? all[0]! : all.join('\n')])) };
}

/** Mermaid's name for the group that draws the line round a node */
function isOutline(element: ElementNode): boolean {
    return element.tagName === 'g' && String(element.properties?.class ?? '').split(/\s+/).includes('label-container');
}

/** The shapes that a group draws itself, each as its own transform places it. Those of a node inside it are not. */
function shapesOf(g: ElementNode): Shape[] {
    return g.children.flatMap((child) => {
        if (typeof child === 'string' || child.type !== 'element') return [];
        const props = child.properties ?? {};
        const own = parseTransform(String(props.transform ?? ''));
        if (isOutline(child)) {
            return shapesOf(child).map((shape) => {
                applyTransformToGeometry(shape.geo, own, IDENTITY_TRANSFORM);
                return shape;
            });
        }
        const geo = getShapeGeometry(child.tagName!, props);
        if (!geo || geo.width < MIN_SHAPE_SIZE || geo.height < MIN_SHAPE_SIZE) return [];
        applyTransformToGeometry(geo, IDENTITY_TRANSFORM, own);
        return [{ element: child, tag: child.tagName!, props, geo }];
    });
}

/** The text of a group: its own, or that of a group in it that draws no shape, as Mermaid writes a label. */
function labelOf(g: ElementNode): string {
    for (const child of g.children) {
        if (typeof child === 'string' || child.type !== 'element') continue;
        const text = child.tagName === 'text' || child.tagName === 'foreignObject' ? labelText(child)
            : child.tagName === 'g' && shapesOf(child).length === 0 ? labelOf(child)
                : '';
        if (text) return text;
    }
    return '';
}

function findNearbyTextInElement(element: ElementNode, geo: SvgNodeGeometry, parentTransform?: { tx: number; ty: number }): string | null {
    const cx = geo.x + geo.width / 2;
    const cy = geo.y + geo.height / 2;
    const threshold = Math.min(geo.width, geo.height) * 1.5;
    const offsetX = parentTransform?.tx ?? 0;
    const offsetY = parentTransform?.ty ?? 0;

    let bestLabel: string | null = null;
    let bestDist = threshold;

    for (const child of element.children) {
        if (child.type !== 'element' || child.tagName !== 'text') continue;
        const props = child.properties;
        const tx = parseFloat(String(props.x ?? '0')) + offsetX;
        const ty = parseFloat(String(props.y ?? '0')) + offsetY;
        const dist = Math.sqrt((tx - cx) ** 2 + (ty - cy) ** 2);
        if (dist < bestDist) {
            bestDist = dist;
            bestLabel = labelText(child);
        }
    }
    return bestLabel;
}

function overlapsExisting(geo: SvgNodeGeometry, existing: SvgNodeGeometry[]): boolean {
    for (const e of existing) {
        if (Math.abs(geo.x - e.x) < 2 && Math.abs(geo.y - e.y) < 2 &&
            Math.abs(geo.width - e.width) < 2 && Math.abs(geo.height - e.height) < 2) {
            return true;
        }
    }
    return false;
}
