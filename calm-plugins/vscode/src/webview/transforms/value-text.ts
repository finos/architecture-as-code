/** A list or an object. The canvas shows a placeholder for it, and the text editor changes it. */
export const isComplex = (value: unknown): value is object => typeof value === 'object' && value !== null;

export const COMPLEX_HINT = 'Edit this value in the text editor';

/** A stored value as text. The file can hold any JSON value, and `String()` throws for some objects. */
export function valueText(value: unknown): string {
    if (value === undefined || value === null) return '';
    if (isComplex(value)) return Array.isArray(value) ? '[list]' : '[object]';
    return String(value);
}

/** As `valueText`, for a field that the file can leave out. */
export const optionalText = (value: unknown) => (value === undefined || value === null ? undefined : valueText(value));

/** The data of a drawing that keeps the values which it can only show a placeholder for. */
export function rawValues(values: Record<string, unknown>): { raw?: Record<string, unknown> } {
    const complex = Object.entries(values).filter(([, value]) => isComplex(value));
    return complex.length ? { raw: Object.fromEntries(complex) } : {};
}

/** The value that the file has for `key` of a drawing, unless the canvas has replaced it. */
export function fileValue(data: Record<string, unknown>, key: string): unknown {
    const raw = (data.raw as Record<string, unknown> | undefined)?.[key];
    return raw !== undefined && data[key] === valueText(raw) ? raw : data[key];
}
