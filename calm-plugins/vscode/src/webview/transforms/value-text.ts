/** A stored value as text. The file can hold any JSON value, and `String()` throws for some objects. */
export function valueText(value: unknown): string {
    if (value === undefined || value === null) return '';
    return typeof value === 'string' ? value : JSON.stringify(value);
}

/** As `valueText`, for a field that the file can leave out. */
export const optionalText = (value: unknown) => (value === undefined || value === null ? undefined : valueText(value));
