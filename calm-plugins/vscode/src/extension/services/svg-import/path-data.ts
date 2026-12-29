/** What a `<line>`, `<polyline>`, `<polygon>` or `<path>` draws, in its own coordinates. */

/** The two points that a connector joins */
export interface Ends {
    start: Point;
    end: Point;
}

export interface Point {
    x: number;
    y: number;
}

/** A number as SVG writes it. Numbers can touch, as in `1-2` or `.5.5`. */
const NUMBER = /[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/g;

const isPoint = (p: Point) => Number.isFinite(p.x) && Number.isFinite(p.y);

const ends = (start: Point, end: Point): Ends | null => (isPoint(start) && isPoint(end) ? { start, end } : null);

export function endsOfLine(props: Record<string, string | number>): Ends | null {
    const at = (name: string) => parseFloat(String(props[name] ?? ''));
    return ends({ x: at('x1'), y: at('y1') }, { x: at('x2'), y: at('y2') });
}

/** The `points` of a polyline or polygon. SVG leaves out a number with no pair. */
export function pointsOf(points: string): Point[] {
    const numbers = (points.match(NUMBER) ?? []).map(Number);
    return Array.from({ length: Math.floor(numbers.length / 2) }, (_, i) => ({ x: numbers[2 * i]!, y: numbers[2 * i + 1]! }));
}

export function endsOfPolyline(points: string): Ends | null {
    const all = pointsOf(points);
    return all.length < 2 ? null : ends(all[0]!, all[all.length - 1]!);
}

/** How many numbers each path command takes */
const PARAMETERS: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7 };

interface PathData {
    /** The ends of each command, the control points of curves, and the far side of each half ellipse */
    points: Point[];
    start: Point;
    end: Point;
    /** It moves to another place with the pen up */
    jumps: boolean;
    /** It has `z`, or ends on a place that it has been, as the outline of a cylinder does */
    closed: boolean;
}

const near = (a: Point, b: Point) => Math.abs(a.x - b.x) <= 0.5 && Math.abs(a.y - b.y) <= 0.5;

/** An arc between the ends of its own width or height bulges out by its other radius. Both sides are given. */
function bulge(from: Point, to: Point, rx: number, ry: number): Point[] {
    const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    if (Math.abs(to.x - from.x) >= 1.98 * rx) return [{ x: middle.x, y: middle.y - ry }, { x: middle.x, y: middle.y + ry }];
    if (Math.abs(to.y - from.y) >= 1.98 * ry) return [{ x: middle.x - rx, y: middle.y }, { x: middle.x + rx, y: middle.y }];
    return [];
}

/** Reads path data in one pass. Null when it cannot be read, or draws nothing. */
function readPath(d: string): PathData | null {
    let at = 0;
    const read = (token: RegExp): string | undefined => {
        const separator = /[\s,]*/y;
        separator.lastIndex = at;
        separator.exec(d);
        token.lastIndex = separator.lastIndex;
        const found = token.exec(d)?.[0];
        at = found === undefined ? separator.lastIndex : token.lastIndex;
        return found;
    };
    const letter = /[A-Za-z]/y;
    const number = new RegExp(NUMBER.source, 'y');
    // The two flags of an arc can touch the number after them
    const flag = /[01]/y;

    const points: Point[] = [];
    // Where each command ended, without control points
    const visited: Point[] = [];
    let command: string | undefined;
    let start: Point | undefined;
    // Where `z` goes back to
    let opened: Point = { x: 0, y: 0 };
    let current: Point = { x: 0, y: 0 };
    let drawn = false;
    let jumps = false;
    let closed = false;
    for (;;) {
        const written = read(letter);
        if (written === undefined && at >= d.length) break;
        if (written === 'z' || written === 'Z') {
            if (!start) return null;
            closed = true;
            current = opened;
            command = written;
            continue;
        }
        // With no letter, the last command repeats. After a move it is a line.
        const next = written ?? (command === 'M' ? 'L' : command === 'm' ? 'l' : command);
        const kind = next?.toLowerCase() ?? '';
        const count = PARAMETERS[kind];
        if (next === undefined || count === undefined || (!start && kind !== 'm')) return null;
        command = next;
        const values: number[] = [];
        for (let i = 0; i < count; i++) {
            const value = read(kind === 'a' && (i === 3 || i === 4) ? flag : number);
            if (value === undefined) return null;
            values.push(Number(value));
        }
        const from = next === kind ? current : { x: 0, y: 0 };
        const to = kind === 'h' ? { x: from.x + values[0]!, y: current.y }
            : kind === 'v' ? { x: current.x, y: from.y + values[0]! }
                : { x: from.x + values[count - 2]!, y: from.y + values[count - 1]! };
        if (kind === 'm') {
            if (!start) start = to;
            else if (!near(to, current)) jumps = true;
            opened = to;
        } else {
            drawn = true;
            // The control points of a curve: its pairs before the last
            if (kind === 'c' || kind === 's' || kind === 'q') {
                for (let i = 0; i < count - 2; i += 2) points.push({ x: from.x + values[i]!, y: from.y + values[i + 1]! });
            }
            if (kind === 'a') points.push(...bulge(current, to, Math.abs(values[0]!), Math.abs(values[1]!)));
        }
        points.push(to);
        visited.push(to);
        current = to;
    }
    if (!start || !drawn || !points.every(isPoint)) return null;
    const end = current;
    return { points, start, end, jumps, closed: closed || visited.slice(0, -1).some((p) => near(p, end)) };
}

/**
 * The first and last points of a path. A path that is closed or jumps to another place connects nothing.
 */
export function endsOfPath(d: string): Ends | null {
    const path = readPath(d);
    return path && !path.jumps && !path.closed ? { start: path.start, end: path.end } : null;
}

/** The points of a path that is closed, which makes it a shape */
export function outlineOfPath(d: string): Point[] {
    const path = readPath(d);
    return path?.closed ? path.points : [];
}

/** `fill` or `stroke` as the element gives it, in its `style` first. A stylesheet is not read. */
export function paintOf(props: Record<string, string | number>, name: 'fill' | 'stroke'): string | undefined {
    const styled = String(props.style ?? '').split(';')
        .map((declaration) => declaration.split(':'))
        .find(([property]) => property!.trim() === name)?.[1];
    return (styled ?? (props[name] === undefined ? undefined : String(props[name])))?.trim();
}

export const paints = (paint: string | undefined): boolean => paint !== 'none' && paint !== 'transparent';
