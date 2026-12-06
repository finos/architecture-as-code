import { useEffect, useRef, useState } from 'react';
import { IoEllipsisHorizontal } from 'react-icons/io5';
import { ArchiveActions } from './ArchiveActions.js';
import { useArchive } from './useArchive.js';

/**
 * A small "⋯" button that opens the archive actions (#2856). Archiving is rare, so it is not on the page itself. It
 * shows only to a user who can archive here, and the menu closes on Escape, on a click outside it, and when a change
 * is made.
 */
export function ArchiveMenu() {
    const archive = useArchive();
    const [open, setOpen] = useState(false);
    const root = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        const closeOutside = (event: MouseEvent) => {
            if (!root.current?.contains(event.target as Node)) setOpen(false);
        };
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setOpen(false);
        };
        document.addEventListener('mousedown', closeOutside);
        document.addEventListener('keydown', closeOnEscape);
        return () => {
            document.removeEventListener('mousedown', closeOutside);
            document.removeEventListener('keydown', closeOnEscape);
        };
    }, [open]);

    if (!archive?.canAct) return null;

    const change = async (level: 'document' | 'version', kind: 'archive' | 'unarchive') => {
        if (await archive.run(level, kind)) setOpen(false);
    };

    return (
        <div ref={root} className="relative">
            <button
                type="button"
                className="btn btn-ghost btn-xs btn-square"
                aria-label="Archive options"
                aria-haspopup="true"
                aria-expanded={open}
                onClick={() => setOpen((current) => !current)}
            >
                <IoEllipsisHorizontal size={16} />
            </button>
            {open && (
                <div className="absolute right-0 z-30 mt-1 w-72 max-w-[calc(100vw-2rem)] rounded-box border border-base-300 bg-base-100 p-3 shadow-lg">
                    <ArchiveActions
                        document={archive.document}
                        version={archive.version}
                        busy={archive.busy}
                        error={archive.error}
                        onArchive={(level) => change(level, 'archive')}
                        onUnarchive={(level) => change(level, 'unarchive')}
                    />
                </div>
            )}
        </div>
    );
}
