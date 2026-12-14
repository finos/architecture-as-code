import { MouseEvent, useEffect, useState } from 'react';
import { useBlockScope } from './BlockScope.js';
import { ContentsEntry, sectionDomId } from './sections.js';

/** The sections of a reply. A click opens the section, and the section that holds it, and moves to it. */
export function ContentsList({ entries }: { entries: ContentsEntry[] }) {
    const scope = useBlockScope();
    // The section to move to after it opens, with a count so that a second click on it moves again.
    const [target, setTarget] = useState<{ id: string; count: number }>();
    useEffect(() => {
        if (!target || !scope) return;
        const section = document.getElementById(sectionDomId(scope.domId, target.id));
        section?.scrollIntoView?.({ block: 'start' });
        section?.querySelector<HTMLElement>('button[aria-expanded]')?.focus({ preventScroll: true });
        // Only a click moves the page, not a later change of the scope.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [target]);
    if (!scope) return null;
    const go = (event: MouseEvent, id: string, parent?: string) => {
        event.preventDefault();
        if (parent) scope.sections.setOpen(parent, true);
        scope.sections.setOpen(id, true);
        setTarget((current) => ({ id, count: (current?.count ?? 0) + 1 }));
    };
    const list = (items: ContentsEntry[], parent?: string) => (
        <ul className={parent ? 'ps-4' : 'flex flex-col gap-1'}>
            {items.map((entry) => (
                <li key={entry.id}>
                    <a href={`#${sectionDomId(scope.domId, entry.id)}`} className="link link-hover" onClick={(event) => go(event, entry.id, parent)}>
                        {entry.title}
                    </a>
                    {entry.sections.length > 0 && list(entry.sections, entry.id)}
                </li>
            ))}
        </ul>
    );
    return (
        <nav aria-label="Contents" className="text-sm">
            {list(entries)}
        </nav>
    );
}
