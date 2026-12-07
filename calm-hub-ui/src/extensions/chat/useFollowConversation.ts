import { RefObject, useEffect, useLayoutEffect, useRef } from 'react';

/** A reader this close to the end still counts as at the end, so a rounding of the scroll position does not stop following. */
const NEAR_END = 32;

/** The nearest ancestor that scrolls. The inspector can move to another host, so callers look it up each time. */
function scrollBox(element: HTMLElement): Element {
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        if (/^(auto|scroll|overlay)$/.test(getComputedStyle(parent).overflowY)) return parent;
    }
    return document.scrollingElement ?? document.documentElement;
}

const atEnd = (box: Element) => box.scrollHeight - box.scrollTop - box.clientHeight <= NEAR_END;

/**
 * Keeps the end of the conversation in view, as chat apps do. A new question always goes to the end. A reply follows
 * while it arrives only if the reader was at the end, so a reader who scrolled up to read is not pulled down.
 */
export function useFollowConversation(anchor: RefObject<HTMLElement | null>, turns: readonly unknown[], enabled: boolean) {
    const following = useRef(true);
    const count = useRef<number | undefined>(undefined);

    useEffect(() => {
        const element = anchor.current;
        if (!enabled || !element) return;
        // Scroll events do not bubble, so listen in the capture phase for the box that holds the conversation.
        const onScroll = (event: Event) => {
            if (!(event.target instanceof Node) || !event.target.contains(element)) return;
            const box = scrollBox(element);
            const scrolled = event.target === document ? (document.scrollingElement ?? document.documentElement) : event.target;
            if (scrolled === box) following.current = atEnd(box);
        };
        document.addEventListener('scroll', onScroll, { capture: true, passive: true });
        return () => document.removeEventListener('scroll', onScroll, { capture: true });
    }, [anchor, enabled]);

    useLayoutEffect(() => {
        const element = anchor.current;
        if (!enabled || !element) return;
        const asked = count.current !== undefined && turns.length > count.current;
        count.current = turns.length;
        if (!asked && !following.current) return;
        const box = scrollBox(element);
        box.scrollTop = box.scrollHeight;
        following.current = true;
    }, [anchor, turns, enabled]);
}
