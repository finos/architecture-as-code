import { useCallback, useRef, useState, type ComponentProps, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { useStoreApi } from '@xyflow/react';
import { THEME } from '../theme.js';
import { scalePx } from '../../../../theme/useDiagramTextScale.js';
import { statusText, viewTitle } from '../../../overlay/overlayEngine.js';
import { OVERLAY_STYLES, viewMarkerColour } from './overlayStyle.js';
import { OverlayBadgeDetails } from './OverlayBadgeDetails.js';
import type { ShownOverlay } from '../../../context/DecoratorOverlayContext.js';

function BadgeMarker({ colour, size }: { colour: string; size: string }) {
    return (
        <span
            aria-hidden="true"
            data-testid="overlay-marker"
            data-colour={colour}
            style={{ width: size, height: size, borderRadius: '2px', flexShrink: 0, background: colour }}
        />
    );
}

/** The details of a badge on the CALM diagram. They close when the diagram pans or zooms. */
function FlowBadgeDetails(props: Omit<ComponentProps<typeof OverlayBadgeDetails>, 'subscribeToMoves'>) {
    const store = useStoreApi();
    const subscribeToMoves = useCallback((onMove: () => void) => {
        const [x, y, zoom] = store.getState().transform;
        return store.subscribe(({ transform }) => {
            if (transform[0] !== x || transform[1] !== y || transform[2] !== zoom) onMove();
        });
    }, [store]);
    return <OverlayBadgeDetails {...props} subscribeToMoves={subscribeToMoves} />;
}

/** A badge that shows what it means on a click, or Enter, as a node badge and a relationship badge both do. */
function BadgeButton({ shown, testId, title, style, children }: {
    shown: ShownOverlay;
    testId: string;
    title?: string;
    style: CSSProperties;
    children: ReactNode;
}) {
    const { view, overlay } = shown;
    const [anchor, setAnchor] = useState<DOMRect | null>(null);
    const button = useRef<HTMLButtonElement>(null);
    const close = useCallback((restoreFocus: boolean) => {
        setAnchor(null);
        // The badge can be out of view after a pan; a scroll to it would move the diagram's pane.
        if (restoreFocus) button.current?.focus({ preventScroll: true });
    }, []);
    const toggle = (event: MouseEvent<HTMLButtonElement>) => {
        // The element under the badge must not take the click, for example as a node selection.
        event.stopPropagation();
        const rect = event.currentTarget.getBoundingClientRect();
        setAnchor((current) => (current ? null : rect));
    };
    // nokey keeps these keys from a node, but xyflow's edge takes them as a selection of the edge.
    // Escape goes on, to the document listener of the details.
    const keepKey = (event: KeyboardEvent<HTMLButtonElement>) => {
        if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
    };
    return (
        <>
            <button
                ref={button}
                type="button"
                // nokey: xyflow would also take a key press on the badge as a node selection or move.
                className="nodrag nopan nokey"
                data-testid={testId}
                data-view={view.id}
                data-status={overlay.status}
                data-value={overlay.value}
                aria-label={`${viewTitle(view)}: ${statusText(overlay.value)}`}
                aria-haspopup="dialog"
                aria-expanded={!!anchor}
                title={title}
                onClick={toggle}
                onKeyDown={keepKey}
                style={{ cursor: 'pointer', ...style }}
            >
                {children}
            </button>
            {anchor && <FlowBadgeDetails shown={shown} anchor={anchor} trigger={button} onClose={close} />}
        </>
    );
}

/** The badge a decorator view draws beside a node's label. */
export function OverlayBadge({ shown, presenting, scale }: { shown: ShownOverlay; presenting: boolean; scale: number }) {
    const { view, overlay } = shown;
    const style = OVERLAY_STYLES[overlay.status];
    const Icon = style.icon;
    const size = scalePx(presenting ? 18 : 12, scale);
    return (
        <BadgeButton
            shown={shown}
            testId="overlay-badge"
            style={{
                border: 'none',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                padding: presenting ? '3px 8px' : '2px 6px',
                borderRadius: '4px',
                fontSize: size,
                fontWeight: 600,
                whiteSpace: 'nowrap',
                background: `${style.accent}20`,
                color: style.text,
            }}
        >
            <BadgeMarker colour={viewMarkerColour(view)} size={scalePx(presenting ? 10 : 7, scale)} />
            <Icon aria-hidden="true" style={{ width: size, height: size }} />
            <span>{statusText(overlay.value)}</span>
        </BadgeButton>
    );
}

/** An edge shows only the views that need attention: the edge itself is too thin to carry an ok badge. */
export function OverlayEdgeBadge({ shown, presenting, scale }: { shown: ShownOverlay; presenting: boolean; scale: number }) {
    const { view, overlay } = shown;
    const style = OVERLAY_STYLES[overlay.status];
    return (
        <BadgeButton
            shown={shown}
            testId="edge-overlay-badge"
            title={viewTitle(view)}
            style={{
                fontSize: scalePx(presenting ? 18 : 11, scale),
                fontWeight: 600,
                padding: presenting ? '3px 8px' : '2px 4px',
                borderRadius: '4px',
                whiteSpace: 'nowrap',
                background: THEME.colors.card,
                border: `1px solid ${style.accent}`,
                color: style.text,
            }}
        >
            <span
                aria-hidden="true"
                style={{ display: 'inline-block', width: '6px', height: '6px', borderRadius: '1px', marginRight: '3px', background: viewMarkerColour(view) }}
            />
            <span aria-hidden="true">{style.glyph}</span> {statusText(overlay.value)}
        </BadgeButton>
    );
}
