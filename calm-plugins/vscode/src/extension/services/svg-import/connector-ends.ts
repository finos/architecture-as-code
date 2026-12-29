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

/** How many numbers each path command takes */
const PARAMETERS: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7 };

/**
 * The first and last points of a path. A path that is closed, jumps to another place or cannot be read
 * connects nothing.
 */
export function endsOfPath(d: string): Ends | null {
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

    let command: string | undefined;
    let start: Point | undefined;
    let current: Point = { x: 0, y: 0 };
    let drawn = false;
    while (true) {
        // With no letter, the last command repeats. After a move it is a line.
        const next = read(letter) ?? (command === 'M' ? 'L' : command === 'm' ? 'l' : command);
        if (at >= d.length && (next === command || next === undefined || command === 'M' || command === 'm')) break;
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
        if (kind !== 'm') drawn = true;
        else if (!start) start = to;
        else if (Math.abs(to.x - current.x) > 0.5 || Math.abs(to.y - current.y) > 0.5) return null;
        current = to;
    }
    return start && drawn ? ends(start, current) : null;
}

/** A filled path is a shape, such as an arrowhead, and not a connector. */
export function isFilled(props: Record<string, string | number>): boolean {
    const styled = String(props.style ?? '').split(';')
        .map((declaration) => declaration.split(':'))
        .find(([name]) => name!.trim() === 'fill')?.[1];
    const fill = (styled ?? String(props.fill ?? 'none')).trim();
    return fill !== 'none' && fill !== 'transparent';
}
