export type ArchiveStatus = 'ACTIVE' | 'ARCHIVED';

/** Which level made a version archived: its own flag, or its document's. Absent for a document and an active item. */
export type ArchivedVia = 'document' | 'version';

/** The Hub-owned fields under `calm` in a metadata response (#2856). A field is left out when it does not apply. */
export interface ArchiveFields {
    archivedDateTime?: string;
    archivedBy?: string;
    archivedVia?: ArchivedVia;
}

/** The metadata of one document or version, as `GET …/metadata` returns it. */
export interface ItemMetadata {
    status: ArchiveStatus;
    user: Record<string, unknown>;
    calm: ArchiveFields;
}

/** The kind of item that an archive action acts on. A version belongs to a document. */
export interface ArchiveTarget {
    namespace: string;
    /** The type segment of the route, such as `architectures`. */
    typeSegment: string;
    id: string;
    /** Absent for the document itself. */
    version?: string;
}

/** The types whose documents and versions have metadata routes by namespace (#2856). Controls and documents do not. */
const ARCHIVABLE_TYPE_SEGMENTS: readonly string[] = [
    'architectures', 'patterns', 'flows', 'standards', 'interfaces', 'timelines', 'adrs',
];

export function isArchivable(typeSegment: string): boolean {
    return ARCHIVABLE_TYPE_SEGMENTS.includes(typeSegment);
}
