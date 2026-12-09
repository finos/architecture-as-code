import { useId, useState } from 'react';
import type { ExtensionContext, ExtensionSummary } from '../../model/extensions.js';
import { resourceExtensions } from '../contributions.js';
import { ExtensionSlot } from '../ExtensionSlot.js';
import { Hint } from '../inspector/ExtensionInspectorSection.js';
import { designerTabHint } from '../inspector/inspectorViews.js';
import { SlotActiveContext, useSlotActive } from '../slotActivity.js';

/**
 * The designer tab that a chat entry names as its `companion`, above the conversation. It takes at most 35% of the
 * chat, with its own scroll bar, so it never covers the conversation. Nothing shows when the tab does not apply to the
 * resource. Its slot loads only while the chat shows and the user has not hidden it.
 */
export function ChatCompanion({ extension, route, context }: { extension: ExtensionSummary; route: string; context: ExtensionContext }) {
    const [open, setOpen] = useState(true);
    const active = useSlotActive();
    const bodyId = useId();
    const entry = resourceExtensions([extension], context)[0];
    const contribution = [...(entry?.tabs ?? []), ...(entry?.tabsNeedSelection ?? [])].find((tab) => tab.route === route);
    if (!entry || !contribution) return null;
    const hint = designerTabHint(entry, contribution, context.selectedElement);
    return (
        <div data-testid="chat-companion" className="shrink-0 max-h-[35%] min-h-0 px-4 pt-2 pb-3 border-b border-base-300 flex flex-col gap-2">
            <button
                type="button"
                className="btn btn-ghost btn-xs self-end"
                aria-expanded={open}
                aria-controls={bodyId}
                onClick={() => setOpen(!open)}
            >
                {open ? `Hide ${contribution.title}` : `Show ${contribution.title}`}
            </button>
            <div id={bodyId} hidden={!open} className="min-h-0 overflow-auto">
                <SlotActiveContext.Provider value={active && open}>
                    {hint ? (
                        <Hint title={contribution.title} level={2} text={hint} />
                    ) : (
                        <ExtensionSlot point="designer-tab" extension={extension} contribution={contribution} context={context} headingLevel={2} />
                    )}
                </SlotActiveContext.Provider>
            </div>
        </div>
    );
}
