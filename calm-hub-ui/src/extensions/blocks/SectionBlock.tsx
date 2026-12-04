import { useId, useState } from 'react';
import { SectionBlockValue } from '../../model/extensions.js';
import type { FormSlot } from '../forms/FormBlock.js';
import { Heading, HeadingLevel } from '../Heading.js';
import { BlockRenderer } from './BlockRenderer.js';
import { useBlockScope } from './BlockScope.js';
import { sectionDomId } from './sections.js';

interface SectionBlockProps {
    block: SectionBlockValue;
    /** The level of the heading above the section: the section heading goes below it. */
    headingLevel: HeadingLevel;
    depth: number;
    formSlot?: FormSlot;
}

/**
 * Blocks under a heading that opens and closes them. A closed section keeps its blocks mounted, so a table search or a
 * form draft stays. In a slot, the open state is the slot's, by section id; elsewhere, such as in a lens panel, it is
 * the section's own.
 */
export function SectionBlock({ block, headingLevel, depth, formSlot }: SectionBlockProps) {
    const scope = useBlockScope();
    const initial = block.open !== false;
    const [ownOpen, setOwnOpen] = useState(initial);
    const open = scope ? scope.sections.isOpen(block.id, initial) : ownOpen;
    const setOpen = (value: boolean) => (scope ? scope.sections.setOpen(block.id, value) : setOwnOpen(value));
    const bodyId = useId();
    const level = Math.min(6, headingLevel + 1) as HeadingLevel;
    return (
        <section id={scope ? sectionDomId(scope.domId, block.id) : undefined} className="flex flex-col gap-4 min-w-0" aria-label={block.title}>
            <Heading level={level} className="text-base font-bold">
                <button
                    type="button"
                    className="flex items-center gap-2 text-start cursor-pointer"
                    aria-expanded={open}
                    aria-controls={bodyId}
                    onClick={() => setOpen(!open)}
                >
                    <span aria-hidden="true" className={`inline-block transition-transform ${open ? 'rotate-90' : ''}`}>
                        ▸
                    </span>
                    {block.title}
                </button>
            </Heading>
            <div id={bodyId} hidden={!open} className="flex flex-col gap-4 min-w-0 ps-5">
                {block.blocks.map((child, index) => (
                    <BlockRenderer
                        key={child?.type === 'table' && child.id && scope?.tables.get(child.id) === child ? `table ${child.id}` : index}
                        block={child}
                        headingLevel={level}
                        formSlot={formSlot}
                        depth={depth}
                    />
                ))}
            </div>
        </section>
    );
}
