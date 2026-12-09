import { useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import type { ExtensionContext, ExtensionSummary } from '../../model/extensions.js';
import { resourceExtensions } from '../contributions.js';
import { ExtensionSlot } from '../ExtensionSlot.js';
import { ExtensionRefresh, ExtensionRefreshContext, useExtensionRefresh } from '../extensionRefresh.js';
import { Hint } from '../inspector/ExtensionInspectorSection.js';
import { designerTabHint } from '../inspector/inspectorViews.js';
import { SlotActiveContext, useSlotActive } from '../slotActivity.js';
import { ChatPanesContext } from './chatPanes.js';

/** The share of the chat region that the companion takes, in percent, until the user drags its handle. */
const DEFAULT_SHARE = 35;
const MIN_SHARE = 10;
const MAX_SHARE = 80;
const KEY_STEP = 5;
/** The companion always has room for its Hide button above the handle, also when the share of a short pane is less. */
const MIN_HEIGHT = 72;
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
 * only while the chat shows and the user has not hidden it. With a `replyKey`, it loads again in place after each reply
 * of that pane that ends with `done`, and keeps its blocks and filters while it loads.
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
    // The share and the least share that show, which the handle reports: until a drag, and in a short pane, the
    // companion is not at the share that the user chose.
    const [measured, setMeasured] = useState<{ share: number; min: number }>();
    const rendered = open && !!resourceExtensions([extension], context)[0];
    // Its own store, so a reply loads only the companion again. A write in it still refreshes the whole extension.
    const parent = useExtensionRefresh();
    const refresh = useMemo(() => new ExtensionRefresh(parent), [parent]);
    const panes = useContext(ChatPanesContext);
    useEffect(() => {
        if (!panes || replyKey === undefined) return;
        let seen = panes.repliesDone(replyKey);
        return panes.subscribe(() => {
            const count = panes.repliesDone(replyKey);
            if (count > seen) refresh.raise(extension.id);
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
            const next = {
                share: Math.round((element.offsetHeight / height) * 100),
                min: Math.min(MAX_SHARE, Math.max(MIN_SHARE, Math.ceil((MIN_HEIGHT / height) * 100))),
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
    };
    const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
        const current = drag.current;
        if (current && current.region > 0) resize(((current.startHeight + e.clientY - current.startY) / current.region) * 100);
    };
    const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
        drag.current = null;
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    };
    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        if (e.key === 'ArrowDown') resize(shown() + KEY_STEP);
        else if (e.key === 'ArrowUp') resize(shown() - KEY_STEP);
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
            className="relative shrink-0 min-h-0 px-4 pt-2 pb-3 border-b border-base-300 flex flex-col gap-2"
            style={open ? { minHeight: `${MIN_HEIGHT}px`, ...(share === undefined ? { maxHeight: `${DEFAULT_SHARE}%` } : { height: `${share}%` }) } : undefined}
        >
            <button
                type="button"
                className="btn btn-ghost btn-xs self-end"
                aria-expanded={open}
                aria-controls={bodyId}
                onClick={() => setOpen(!open)}
            >
                {open ? `Hide ${contribution.title}` : `Show ${contribution.title}`}
            </button>
            <div id={bodyId} hidden={!open} className="min-h-0 flex-1 overflow-auto">
                <SlotActiveContext.Provider value={active && open}>
                    <ExtensionRefreshContext.Provider value={refresh}>
                        {hint ? (
                            <Hint title={contribution.title} level={2} text={hint} />
                        ) : (
                            <ExtensionSlot point="designer-tab" extension={extension} contribution={contribution} context={context} headingLevel={2} />
                        )}
                    </ExtensionRefreshContext.Provider>
                </SlotActiveContext.Provider>
            </div>
            {open && (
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
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    onPointerCancel={onPointerUp}
                    onKeyDown={onKeyDown}
                    onDoubleClick={reset}
                    title="Drag to resize; double-click to reset"
                    className="group absolute left-0 right-0 -bottom-1.5 h-3 z-10 flex items-center justify-center cursor-row-resize touch-none focus:outline-none"
                >
                    <span className="h-1 w-12 rounded-full bg-base-content/25 group-hover:bg-accent group-focus-visible:bg-accent transition-colors" />
                </div>
            )}
        </div>
    );
}
