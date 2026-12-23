/**
 * The smallest run of whole lines that turns `before` into `json`. VS Code drops the
 * CodeLens of each line that an edit replaces, so a full replacement makes them all flicker.
 */
export function changedLines(before: string, json: string): { start: number; end: number; text: string } {
    const eol = before.includes('\r\n') ? '\r\n' : '\n';
    // JSON strings cannot hold a raw newline, so each one here ends a line
    let after = json.replace(/\r?\n/g, eol);
    if (before.endsWith(eol) && !after.endsWith(eol)) after += eol;

    let start = 0;
    while (start < before.length && before[start] === after[start]) start++;
    start = before.slice(0, start).lastIndexOf('\n') + 1;

    const limit = Math.min(before.length, after.length) - start;
    let same = 0;
    while (same < limit && before[before.length - 1 - same] === after[after.length - 1 - same]) same++;
    // Keep only the whole lines of the common ending
    const newline = before.slice(before.length - same).indexOf('\n');
    same = newline < 0 ? 0 : same - newline - 1;

    return { start, end: before.length - same, text: after.slice(start, after.length - same) };
}
