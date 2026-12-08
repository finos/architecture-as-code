import { RefObject, useEffect, useLayoutEffect, useRef } from 'react';
import { useSlotHost } from '../slotActivity.js';
import { ChatTurn } from './chatSession.js';

/** A reader who scrolls down to this close to the end follows again, so a rounding of the scroll position does not matter. */
const NEAR_END = 32;

/** The nearest ancestor that scrolls. The inspector can move to another host, so callers look it up each time. */
function scrollBox(element: HTMLElement): Element {
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        if (/^(auto|scroll|overlay)$/.test(getComputedStyle(parent).overflowY)) return parent;
    }
    return document.scrollingElement ?? document.documentElement;
}

const toEnd = (box: Element) => box.scrollHeight - box.scrollTop - box.clientHeight;

/**
 * Keeps the end of the conversation in view, as chat apps do. A send or a retry always goes to the end. Anything else
 * that changes the height, such as a reply that arrives or a move of the inspector to another host, follows only if the
 * reader was at the end, so a reader who scrolled up to read is not pulled down.
 */
export function useFollowConversation(anchor: RefObject<HTMLElement | null>, turns: readonly ChatTurn[], enabled: boolean) {
    const following = useRef(true);
    const lastAttempt = useRef<string | undefined>(undefined);
    const lastTop = useRef(0);
    // A new host moves the conversation to another scroll box, which starts at the top. This renders the transcript again.
    const host = useSlotHost();

    useEffect(() => {
        const element = anchor.current;
        if (!enabled || !element) return;
        // Scroll events do not bubble, so listen in the capture phase for the box that holds the conversation.
        const onScroll = (event: Event) => {
            if (!(event.target instanceof Node) || !event.target.contains(element)) return;
            const box = scrollBox(element);
            const scrolled = event.target === document ? (document.scrollingElement ?? document.documentElement) : event.target;
            if (scrolled !== box) return;
            // Any move up stops following, also a small one. A move up at the end is the browser clamping shorter content.
            const gap = toEnd(box);
            const up = box.scrollTop < lastTop.current && gap > 1;
            following.current = !up && gap <= NEAR_END;
            lastTop.current = box.scrollTop;
        };
        document.addEventListener('scroll', onScroll, { capture: true, passive: true });
        return () => document.removeEventListener('scroll', onScroll, { capture: true });
    }, [anchor, enabled]);

    // The box or the conversation can change size with no render of the conversation, such as when a companion above
    // it loads. A reader at the end stays there.
    useEffect(() => {
        const element = anchor.current;
        if (!enabled || !element || typeof ResizeObserver === 'undefined') return;
        const box = scrollBox(element);
        const observer = new ResizeObserver(() => {
            if (!following.current) return;
            box.scrollTop = box.scrollHeight;
            lastTop.current = box.scrollTop;
        });
        observer.observe(box);
        observer.observe(element);
        return () => observer.disconnect();
    }, [anchor, enabled, host]);

    // After every render: what changes the height is not only the turns, but also the opening and the suggestions.
    useLayoutEffect(() => {
        const element = anchor.current;
        if (!enabled || !element) return;
        const attempt = turns.at(-1)?.attempt;
        if (attempt !== lastAttempt.current) {
            lastAttempt.current = attempt;
            following.current = true;
        }
        if (!following.current) return;
        const box = scrollBox(element);
        box.scrollTop = box.scrollHeight;
        lastTop.current = box.scrollTop;
    });
}
