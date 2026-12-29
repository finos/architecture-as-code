/** The two points that a `<line>`, `<polyline>` or `<path>` connects, in its own coordinates. */
export interface Ends {
    start: Point;
    end: Point;
}

interface Point {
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

export function endsOfPolyline(points: string): Ends | null {
    const numbers = (points.match(NUMBER) ?? []).map(Number);
    // SVG leaves out a number with no pair
    const last = numbers.length - (numbers.length % 2) - 2;
    return last < 2 ? null : ends({ x: numbers[0]!, y: numbers[1]! }, { x: numbers[last]!, y: numbers[last + 1]! });
}
