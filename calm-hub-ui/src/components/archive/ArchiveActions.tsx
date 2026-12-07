import { useEffect, useRef, useState } from 'react';
import type { ItemMetadata } from '../../model/archive.js';

export type ArchiveLevel = 'document' | 'version';

interface ArchiveActionsProps {
    document?: ItemMetadata;
    version?: ItemMetadata;
    busy: boolean;
    error: string | null;
    onArchive: (level: ArchiveLevel) => void;
    onUnarchive: (level: ArchiveLevel) => void;
}

const WHAT: Record<ArchiveLevel, string> = { document: 'document', version: 'version' };

/**
 * Archive and unarchive actions for the document and the version on show (#2856). Archiving asks first: the item
 * leaves lists and search, stays readable by its id, and can be unarchived. Unarchiving does not ask. A version that
 * is archived only through its document has no action of its own: unarchiving the document brings it back. Focus
 * moves to the confirmation when it appears, and back to the action that opened it when it goes.
 */
export function ArchiveActions({ document, version, busy, error, onArchive, onUnarchive }: ArchiveActionsProps) {
    const [confirming, setConfirming] = useState<ArchiveLevel | null>(null);
    const actionButtons = useRef<Partial<Record<ArchiveLevel, HTMLButtonElement | null>>>({});
    const confirmButton = useRef<HTMLButtonElement>(null);
    const documentArchived = document?.status === 'ARCHIVED';
    const versionArchived = version?.status === 'ARCHIVED';

    useEffect(() => {
        if (confirming) confirmButton.current?.focus();
    }, [confirming]);

    const closeConfirmation = (level: ArchiveLevel) => {
        setConfirming(null);
        actionButtons.current[level]?.focus();
    };

    const confirm = (level: ArchiveLevel) => {
        closeConfirmation(level);
        onArchive(level);
    };

    const action = (level: ArchiveLevel, archived: boolean) =>
        archived ? (
            <button
                ref={(button) => { actionButtons.current[level] = button; }}
                type="button"
                className="btn btn-sm btn-ghost justify-start"
                disabled={busy}
                onClick={() => onUnarchive(level)}
            >
                Unarchive {WHAT[level]}
            </button>
        ) : (
            <button
                ref={(button) => { actionButtons.current[level] = button; }}
                type="button"
                className="btn btn-sm btn-ghost justify-start"
                disabled={busy}
                onClick={() => setConfirming(level)}
            >
                Archive {WHAT[level]}
            </button>
        );

    return (
        <div className="flex flex-col gap-2" data-testid="archive-actions">
            <div className="flex flex-col items-stretch gap-1">
                {document && action('document', documentArchived)}
                {/* Archived only through its document: nothing to do to the version itself. */}
                {version && (versionArchived || !documentArchived) && action('version', versionArchived)}
                {versionArchived && documentArchived && (
                    <span className="text-xs text-base-content/60">
                        If unarchived, the version stays archived until its document is unarchived.
                    </span>
                )}
            </div>
            {confirming && (
                <div role="group" aria-label={`Confirm archive ${WHAT[confirming]}`} className="flex flex-wrap items-center gap-2 text-sm border-t border-base-300 pt-2">
                    <span>
                        Archive this {WHAT[confirming]}? It is hidden from lists and search, stays readable by its id,
                        and can be unarchived.
                    </span>
                    <button ref={confirmButton} type="button" className="btn btn-xs btn-primary" onClick={() => confirm(confirming)}>
                        Archive
                    </button>
                    <button type="button" className="btn btn-xs btn-ghost" onClick={() => closeConfirmation(confirming)}>
                        Cancel
                    </button>
                </div>
            )}
            {error && (
                <div role="alert" className="text-sm text-error">
                    {error}
                </div>
            )}
        </div>
    );
}
