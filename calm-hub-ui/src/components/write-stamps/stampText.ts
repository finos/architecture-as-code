import type { WriteStamps } from '../../model/calm.js';

/**
 * A stored UTC time in the reader's time zone, with the zone named, for example "30 Nov 2026, 21:27 GMT". The stored
 * text when it is not a time.
 */
export function formatStampTime(value: string): string {
    const time = new Date(value);
    return Number.isNaN(time.getTime())
        ? value
        : time.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' });
}

/** One phrase of the stamps: "Created" or "Updated", with the time and the writer that are present. */
export interface StampPart {
    label: 'Created' | 'Updated';
    dateTime?: string;
    by?: string;
}

/** True when the record changed after it was created: an update that is missing, or the same as the creation, is not a change. */
export function wasUpdated(stamps: WriteStamps): boolean {
    if (!stamps.updateDateTime && !stamps.updatedBy) return false;
    return stamps.updateDateTime !== stamps.creationDateTime || stamps.updatedBy !== stamps.createdBy;
}

function part(label: StampPart['label'], dateTime?: string, by?: string): StampPart | undefined {
    return dateTime || by ? { label, dateTime, by } : undefined;
}

/**
 * The parts to show: the creation, and the update only when it differs from the creation. With `latestOnly`, just
 * the most recent of the two, as a list card shows.
 */
export function stampParts(stamps: WriteStamps, latestOnly = false): StampPart[] {
    const created = part('Created', stamps.creationDateTime, stamps.createdBy);
    const updated = wasUpdated(stamps) ? part('Updated', stamps.updateDateTime, stamps.updatedBy) : undefined;
    const parts = latestOnly ? [updated ?? created] : [created, updated];
    return parts.filter((p): p is StampPart => p !== undefined);
}
