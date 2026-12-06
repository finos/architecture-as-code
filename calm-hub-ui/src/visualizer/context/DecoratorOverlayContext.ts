import { createContext, useContext, useMemo } from 'react';
import type {
    ControlEvaluationDecorator,
    DecoratorView,
    ElementEvaluation,
    ElementOverlay,
    OverlayDecoratorView,
    ViewOverlay,
} from '../contracts/contracts.js';
import { viewKey } from '../overlay/overlayEngine.js';

/** The id of the built-in view whose decision callouts and hover details read control-evaluation fields. */
export const CONTROL_EVALUATION_VIEW_ID = 'control-evaluation';

/** When the built-in extension is disabled, an operator view can take its id, so the id alone does not identify it. */
export const isControlEvaluationView = (view: DecoratorView): boolean =>
    view.id === CONTROL_EVALUATION_VIEW_ID && view.source?.builtIn === true;

/** The decorator views drawn on the diagram. Empty unless an architecture from CALM Hub has matching decorators. */
export interface DecoratorOverlayState {
    /** Each view with at least one element on the diagram, in view order. */
    overlays: ViewOverlay[];
    /** Views the legend has turned off, by `viewKey`. */
    hiddenViews: ReadonlySet<string>;
    toggleView: (key: string) => void;
    /** Switches several views on or off at once, such as all the views of one extension. */
    setViewsShown?: (keys: readonly string[], shown: boolean) => void;
    /** Selects a view, so the details panel lists its decorators. Absent where there is no details panel. */
    onOpenView?: (view: DecoratorView) => void;
}

export const DecoratorOverlayContext = createContext<DecoratorOverlayState>({
    overlays: [],
    hiddenViews: new Set(),
    toggleView: () => {},
});

export const useDecoratorOverlays = (): DecoratorOverlayState => useContext(DecoratorOverlayContext);

export interface ShownOverlay {
    view: OverlayDecoratorView;
    overlay: ElementOverlay;
}

/** What each shown view draws on one element, in view order. */
export function useElementOverlays(id?: string): ShownOverlay[] {
    const { overlays, hiddenViews } = useDecoratorOverlays();
    return useMemo(() => {
        if (!id) return [];
        const shown: ShownOverlay[] = [];
        for (const { view, elements } of overlays) {
            const overlay = elements.get(id);
            if (overlay && !hiddenViews.has(viewKey(view))) shown.push({ view, overlay });
        }
        return shown;
    }, [overlays, hiddenViews, id]);
}

/** One element's latest control evaluations, for the details only the control-evaluation view has. */
export function useElementEvaluation(id?: string): ElementEvaluation | undefined {
    const shown = useElementOverlays(id).find(({ view }) => isControlEvaluationView(view));
    return useMemo(() => shown && {
        status: shown.overlay.status === 'error' ? 'not-met' : 'met',
        latest: shown.overlay.entries.map((entry) => entry.decorator as ControlEvaluationDecorator),
    }, [shown]);
}
