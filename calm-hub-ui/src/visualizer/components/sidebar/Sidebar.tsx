import { useCallback, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent } from 'react';
import type { SidebarProps } from '../../contracts/visualizer-contracts.js';

/** The inspector panel's width on wide screens, kept for the session so it survives closing and reopening the panel. */
const WIDTH_KEY = 'calmHub.detailsPanelWidth';
const DEFAULT_WIDTH = 384;
const MIN_WIDTH = 320;
const KEY_STEP = 32;

const maxWidth = () => Math.max(MIN_WIDTH, Math.round(window.innerWidth * 0.6));
const clampWidth = (width: number) => Math.min(maxWidth(), Math.max(MIN_WIDTH, Math.round(width)));

/** Reading the `sessionStorage` global itself throws when site data is blocked. */
function defaultStorage(): Storage | undefined {
    try {
        return sessionStorage;
    } catch {
        return undefined;
    }
}

function readWidth(storage: Storage | undefined, key: string, fallback: number): number {
    try {
        const stored = Number(storage?.getItem(key));
        return clampWidth(stored || fallback);
    } catch {
        return clampWidth(fallback);
    }
}

function saveWidth(width: number, storage: Storage | undefined, key: string) {
    try {
        storage?.setItem(key, String(width));
    } catch {
        // Storage can be unavailable (private mode); the width then lasts only as long as the panel.
    }
}

/**
 * The resizable panel on the right of a wide screen. Hidden, it keeps its content mounted. A `preferred` width, such as
 * the one an extension asks for, has its own stored width, so a resize while it shows does not change the others.
 */
export function Sidebar({ children, id, label, hidden, preferred, storage = defaultStorage() }: SidebarProps) {
    const widthKey = preferred ? `${WIDTH_KEY}.${preferred.key}` : WIDTH_KEY;
    const fallback = preferred?.width ?? DEFAULT_WIDTH;
    const [shown, setShown] = useState(() => ({ key: widthKey, width: readWidth(storage, widthKey, fallback) }));
    let width = shown.width;
    if (shown.key !== widthKey) {
        width = readWidth(storage, widthKey, fallback);
        setShown({ key: widthKey, width });
    }
    const drag = useRef<{ startX: number; startWidth: number } | null>(null);

    const resize = useCallback((next: number) => {
        const clamped = clampWidth(next);
        setShown({ key: widthKey, width: clamped });
        saveWidth(clamped, storage, widthKey);
    }, [storage, widthKey]);

    // The panel sits on the right, so dragging its left edge leftwards makes it wider.
    const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        drag.current = { startX: e.clientX, startWidth: width };
    };
    const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
        if (drag.current) resize(drag.current.startWidth + drag.current.startX - e.clientX);
    };
    const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
        drag.current = null;
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    };
    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        if (e.key === 'ArrowLeft') resize(width + KEY_STEP);
        else if (e.key === 'ArrowRight') resize(width - KEY_STEP);
        else return;
        e.preventDefault();
    };

    return (
        <div
            hidden={hidden}
            className="relative h-full w-full lg:w-(--details-width) shrink-0 lg:p-4 lg:pl-2"
            style={{ '--details-width': `${width}px` } as CSSProperties}
        >
            <div
                role="separator"
                aria-orientation="vertical"
                aria-label={`Resize ${label}`}
                aria-valuenow={width}
                aria-valuemin={MIN_WIDTH}
                tabIndex={0}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                onKeyDown={onKeyDown}
                onDoubleClick={() => resize(fallback)}
                title="Drag to resize; double-click to reset"
                className="group hidden lg:flex absolute left-0 top-4 bottom-4 w-3 -ml-1 z-10 items-center justify-center cursor-col-resize touch-none focus:outline-none"
            >
                <span className="h-12 w-1 rounded-full bg-base-content/25 group-hover:bg-accent group-focus-visible:bg-accent transition-colors" />
            </div>
            <aside id={id} aria-label={label} className="h-full bg-base-100 lg:rounded-box lg:shadow-xl flex flex-col overflow-hidden">
                {children}
            </aside>
        </div>
    );
}
