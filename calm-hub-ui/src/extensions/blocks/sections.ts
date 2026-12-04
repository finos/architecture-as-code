import { useMemo, useRef, useState } from 'react';
import { ScreenBlock, SectionBlockValue } from '../../model/extensions.js';

/** Sections nest at most 2 levels. A section deeper than this does not show. */
export const MAX_SECTION_DEPTH = 2;

/** A section that this UI can show: extension data is untyped at run time. */
export function isSection(block: unknown): block is SectionBlockValue {
    const value = block as SectionBlockValue | null;
    return value?.type === 'section' && typeof value.id === 'string' && typeof value.title === 'string' && Array.isArray(value.blocks);
}

/**
 * The blocks of a reply that are not sections, also those in its sections, in reply order. Stat tiles and tables find
 * each other in this list, so a tile can filter a table in another section.
 */
export function leafBlocks(blocks: readonly ScreenBlock[], depth = 0): ScreenBlock[] {
    return blocks.flatMap((block) => {
        if (block?.type !== 'section') return [block];
        return isSection(block) && depth < MAX_SECTION_DEPTH ? leafBlocks(block.blocks, depth + 1) : [];
    });
}

export interface ContentsEntry {
    id: string;
    title: string;
    /** The sections of the second level, for a section of the first level. */
    sections: ContentsEntry[];
}

/** The sections of a reply for its contents list. A second section with the same id is left out. */
export function replyContents(blocks: readonly ScreenBlock[]): ContentsEntry[] {
    const seen = new Set<string>();
    const entries = (list: readonly ScreenBlock[], depth: number): ContentsEntry[] =>
        list.filter(isSection).flatMap((section) => {
            if (seen.has(section.id)) return [];
            seen.add(section.id);
            return [{ id: section.id, title: section.title, sections: depth < MAX_SECTION_DEPTH ? entries(section.blocks, depth + 1) : [] }];
        });
    return entries(blocks, 1);
}

/** The DOM id of a section in a slot, so that the contents list can move to it. */
export const sectionDomId = (slotDomId: string, sectionId: string) => `${slotDomId}section-${sectionId}`;

export interface SectionStateStore {
    isOpen(sectionId: string, initial: boolean): boolean;
    setOpen(sectionId: string, open: boolean): void;
}

/** The open state of the sections of a slot, by section id, so that it stays when the slot loads its reply again. */
export function useSectionState(): SectionStateStore {
    // A Map, not an object: a section id such as `constructor` must not find an Object property.
    const [open, setOpenState] = useState<ReadonlyMap<string, boolean>>(() => new Map());
    // The first `open` of each section id: a later reply does not change the state of a section that the user left as it was.
    const first = useRef(new Map<string, boolean>());
    return useMemo(
        () => ({
            isOpen: (sectionId, initial) => {
                if (!first.current.has(sectionId)) first.current.set(sectionId, initial);
                return open.get(sectionId) ?? first.current.get(sectionId)!;
            },
            setOpen: (sectionId, value) => setOpenState((current) => new Map(current).set(sectionId, value)),
        }),
        [open]
    );
}
