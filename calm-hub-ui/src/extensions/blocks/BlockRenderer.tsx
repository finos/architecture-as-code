import { ScreenBlock } from '../../model/extensions.js';
import { FormBlock, FormSlot } from '../forms/FormBlock.js';
import { WizardBlock } from '../forms/WizardBlock.js';
import type { HeadingLevel } from '../Heading.js';
import { ProposalBlock } from '../proposals/ProposalBlock.js';
import { alertClass } from '../tone.js';
import { CardsBlock } from './CardsBlock.js';
import { KeyValueBlock } from './KeyValueBlock.js';
import { LinksBlock } from './LinksBlock.js';
import { MarkdownBlock } from './MarkdownBlock.js';
import { SectionBlock } from './SectionBlock.js';
import { isSection, MAX_SECTION_DEPTH } from './sections.js';
import { StatsBlock } from './StatsBlock.js';
import { TableBlock } from './TableBlock.js';

interface BlockRendererProps {
    block: ScreenBlock;
    /** The level of the slot title: headings in the block go below it. */
    headingLevel?: HeadingLevel;
    /** The slot that shows the block. Without it, such as in a landing card, a form or wizard block does not show. */
    formSlot?: FormSlot;
    /** The number of sections that hold the block. */
    depth?: number;
}

export function BlockRenderer({ block, headingLevel = 2, formSlot, depth = 0 }: BlockRendererProps) {
    switch (block.type) {
        case 'markdown':
            return <MarkdownBlock text={block.text} headingLevel={headingLevel} />;
        case 'keyValue':
            return <KeyValueBlock items={block.items} />;
        case 'stats':
            return <StatsBlock items={block.items} />;
        case 'table':
            return <TableBlock block={block} />;
        case 'cards':
            return <CardsBlock items={block.items} />;
        case 'alert':
            return (
                <div role="alert" className={`alert ${alertClass(block.tone)}`}>
                    <span>{block.text}</span>
                </div>
            );
        case 'links':
            return <LinksBlock items={block.items} />;
        case 'form':
            return formSlot ? (
                <FormBlock
                    formId={block.form}
                    values={block.values}
                    fixedTarget={block.fixedTarget}
                    slot={formSlot}
                    headingLevel={headingLevel}
                />
            ) : (
                <p className="text-sm text-base-content/50 italic">This place cannot show a form.</p>
            );
        case 'section':
            if (isSection(block) && depth < MAX_SECTION_DEPTH) {
                return <SectionBlock block={block} headingLevel={headingLevel} depth={depth + 1} formSlot={formSlot} />;
            }
            return <p className="text-sm text-base-content/50 italic">This screen has a section that this CALM Hub cannot show.</p>;
        case 'wizard':
            return formSlot ? (
                <WizardBlock wizardId={block.wizard} slot={formSlot} headingLevel={headingLevel} />
            ) : (
                <p className="text-sm text-base-content/50 italic">This place cannot show a wizard.</p>
            );
        case 'proposal':
            return <ProposalBlock proposal={block.proposal} />;
        default:
            return <p className="text-sm text-base-content/50 italic">This screen has a block type that this CALM Hub cannot show.</p>;
    }
}
