/** A field gives its edit on blur. This takes the edit and leaves the cursor in the field. */
export function commitField(field: HTMLElement | null): void {
    field?.blur();
    field?.focus();
}
