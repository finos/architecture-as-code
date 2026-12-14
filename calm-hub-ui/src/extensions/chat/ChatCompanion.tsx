import { useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { GripHorizontal } from 'lucide-react';
import type { ExtensionContext, ExtensionSummary } from '../../model/extensions.js';
import { resourceExtensions } from '../contributions.js';
import { ExtensionSlot } from '../ExtensionSlot.js';
import { useExtensionRefresh } from '../extensionRefresh.js';
import { Hint } from '../inspector/ExtensionInspectorSection.js';
import { designerTabHint } from '../inspector/inspectorViews.js';
import { SlotActiveContext, useSlotActive } from '../slotActivity.js';
import { ChatPanesContext } from './chatPanes.js';

/** The share of the chat region that the companion takes, in percent, until the user drags its handle. */
const DEFAULT_SHARE = 35;
const MIN_SHARE = 10;
const MAX_SHARE = 80;
const KEY_STEP = 5;
/** The companion always has room for its Hide button and its handle, also when the share of a short pane is less. In rem, so it grows with the text size. */
const MIN_HEIGHT_REM = 6;
const SHARE_KEY = 'calmHub.chatCompanionShare';

const clampShare = (share: number) => Math.min(MAX_SHARE, Math.max(MIN_SHARE, Math.round(share)));

/** Reading the `sessionStorage` global itself throws when site data is blocked. */
function defaultStorage(): Storage | undefined {
    try {
        return sessionStorage;
    } catch {
        return undefined;
    }
}

function readShare(storage: Storage | undefined, key: string): number | undefined {
    try {
        const stored = Number(storage?.getItem(key));
        return stored ? clampShare(stored) : undefined;
    } catch {
        return undefined;
    }
}

interface ChatCompanionProps {
    extension: ExtensionSummary;
    route: string;
    context: ExtensionContext;
    /** The pane of the conversation on show, when the entry has `refreshCompanion: "after-reply"`. */
    replyKey?: string;
    /** Keeps the share that the user drags to for the session. Defaults to sessionStorage. Inject a fake in tests. */
    storage?: Storage;
}

/**
 * The designer tab that a chat entry names as its `companion`, above the conversation. It takes its own share of the
 * chat, with its own scroll bar, so it never covers the conversation. The user drags the handle under it to give the
 * companion or the conversation more space. Nothing shows when the tab does not apply to the resource. Its slot loads
 * only while the chat shows and the user has not hidden it. With a `replyKey`, each reply of that pane that ends with
 * `done` refreshes the extension, as a confirmed write does: the companion loads again in place and keeps its blocks
 * and filters, and the other views of the extension load again when they next show.
 */
export function ChatCompanion({ extension, route, context, replyKey, storage = defaultStorage() }: ChatCompanionProps) {
    const shareKey = `${SHARE_KEY}.${extension.id}`;
    const [open, setOpen] = useState(true);
    // Undefined until the user drags: the companion then takes only the height it needs, up to the default share.
    const [share, setShare] = useState(() => readShare(storage, shareKey));
    const active = useSlotActive();
    const bodyId = useId();
    const frame = useRef<HTMLDivElement>(null);
    const drag = useRef<{ startY: number; startHeight: number; region: number } | null>(null);
    const [dragging, setDragging] = useState(false);
    // The share and the least share that show, which the handle reports: until a drag, and in a short pane, the
    // companion is not at the share that the user chose.
    const [measured, setMeasured] = useState<{ share: number; min: number }>();
    const rendered = open && !!resourceExtensions([extension], context)[0];
    const refresh = useExtensionRefresh();
    const panes = useContext(ChatPanesContext);
    useEffect(() => {
        if (!panes || replyKey === undefined) return;
        let seen = panes.repliesDone(replyKey);
        return panes.subscribe(() => {
            const count = panes.repliesDone(replyKey);
            if (count > seen) refresh.refresh(extension.id);
            seen = count;
        });
    }, [panes, replyKey, refresh, extension.id]);
    useLayoutEffect(() => {
        const element = frame.current;
        const region = element?.parentElement;
        if (!rendered || !element || !region) return;
        const update = () => {
            const height = region.clientHeight;
            if (height <= 0) return;
            const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
            // Both round, so the share that shows at the floor is never under the minimum that the handle reports.
            const next = {
                share: Math.round((element.offsetHeight / height) * 100),
                min: Math.min(MAX_SHARE, Math.max(MIN_SHARE, Math.round(((MIN_HEIGHT_REM * rem) / height) * 100))),
            };
            setMeasured((current) => (current?.share === next.share && current.min === next.min ? current : next));
        };
        update();
        if (typeof ResizeObserver === 'undefined') return;
        const observer = new ResizeObserver(update);
        observer.observe(element);
        observer.observe(region);
        return () => observer.disconnect();
    }, [rendered, share]);
    const entry = resourceExtensions([extension], context)[0];
    const contribution = [...(entry?.tabs ?? []), ...(entry?.tabsNeedSelection ?? [])].find((tab) => tab.route === route);
    if (!entry || !contribution) return null;
    const hint = designerTabHint(entry, contribution, context.selectedElement);

    const resize = (next: number) => {
        const clamped = clampShare(next);
        setShare(clamped);
        try {
            storage?.setItem(shareKey, String(clamped));
        } catch {
            // Storage can be unavailable; the share then lasts until the page reloads.
        }
    };
    const shown = () => {
        const element = frame.current;
        const region = element?.parentElement?.clientHeight ?? 0;
        return region > 0 && element ? (element.offsetHeight / region) * 100 : (share ?? DEFAULT_SHARE);
    };
    const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        const region = frame.current?.parentElement?.clientHeight ?? 0;
        drag.current = { startY: e.clientY, startHeight: frame.current?.offsetHeight ?? 0, region };
        setDragging(true);
    };
    const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
        const current = drag.current;
        if (current && current.region > 0) resize(((current.startHeight + e.clientY - current.startY) / current.region) * 100);
    };
    const endDrag = () => {
        drag.current = null;
        setDragging(false);
    };
    const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
        endDrag();
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    };
    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        if (e.key === 'ArrowDown') resize(shown() + KEY_STEP);
        else if (e.key === 'ArrowUp') resize(shown() - KEY_STEP);
        else if (e.key === 'End') resize(MAX_SHARE);
        else if (e.key === 'Home') resize(MIN_SHARE);
        else return;
        e.preventDefault();
    };
    const reset = () => {
        setShare(undefined);
        try {
            storage?.removeItem(shareKey);
        } catch {
            // Nothing was kept.
        }
    };

    return (
        <div
            ref={frame}
            data-testid="chat-companion"
            className={`shrink-0 min-h-0 px-4 pt-2 flex flex-col gap-2 ${open ? '' : 'pb-2 border-b border-base-300'}`}
            style={open ? { minHeight: `${MIN_HEIGHT_REM}rem`, ...(share === undefined ? { maxHeight: `${DEFAULT_SHARE}%` } : { height: `${share}%` }) } : undefined}
        >
            <button
                type="button"
                className="btn btn-ghost btn-xs self-end"
                aria-expanded={open}
                aria-controls={bodyId}
                onClick={() => {
                    endDrag();
                    setOpen(!open);
                }}
            >
                {open ? `Hide ${contribution.title}` : `Show ${contribution.title}`}
            </button>
            <div id={bodyId} hidden={!open} className="min-h-0 flex-1 overflow-auto">
                <SlotActiveContext.Provider value={active && open}>
                    {hint ? (
                        <Hint title={contribution.title} level={2} text={hint} />
                    ) : (
                        <ExtensionSlot point="designer-tab" extension={extension} contribution={contribution} context={context} headingLevel={2} />
                    )}
                </SlotActiveContext.Provider>
            </div>
            {open && (
                // A full-width bar, not a line, so it reads as a control: 24 px tall for touch in the narrow pane.
                <div
                    role="separator"
                    aria-orientation="horizontal"
                    aria-label={`Resize ${contribution.title}`}
                    aria-controls={bodyId}
                    aria-valuenow={measured?.share ?? share}
                    aria-valuetext={measured || share !== undefined ? undefined : 'Fits its content'}
                    aria-valuemin={measured?.min ?? MIN_SHARE}
                    aria-valuemax={MAX_SHARE}
                    tabIndex={0}
                    data-dragging={dragging || undefined}
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    onPointerCancel={onPointerUp}
                    onLostPointerCapture={endDrag}
                    onKeyDown={onKeyDown}
                    onDoubleClick={reset}
                    title="Drag or use the arrow keys to resize; double-click to reset"
                    className="-mx-4 h-6 shrink-0 flex items-center justify-center bg-base-300 border-y border-base-content/15 cursor-row-resize touch-none select-none text-base-content/70 transition-colors hover:bg-[var(--calm-redesign-tint-bg)] hover:text-[var(--calm-interaction-text)] data-dragging:bg-[var(--calm-redesign-tint-bg)] data-dragging:text-[var(--calm-interaction-text)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--calm-interaction-text)] focus-visible:text-[var(--calm-interaction-text)]"
                >
                    <GripHorizontal aria-hidden="true" size={20} />
                </div>
            )}
        </div>
    );
}
