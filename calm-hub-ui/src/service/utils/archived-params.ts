/** The request option that asks a list to include archived items (#2856). Nothing is added when it is off. */
export function archivedParams(includeArchived: boolean): { params?: { includeArchived: true } } {
    return includeArchived ? { params: { includeArchived: true } } : {};
}
