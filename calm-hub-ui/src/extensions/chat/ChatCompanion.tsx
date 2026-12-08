import { useId, useState } from 'react';
import type { ExtensionContext, ExtensionSummary } from '../../model/extensions.js';
import { resourceExtensions } from '../contributions.js';
import { ExtensionSlot } from '../ExtensionSlot.js';
import { Hint } from '../inspector/ExtensionInspectorSection.js';
import { designerTabHint } from '../inspector/inspectorViews.js';
import { SlotActiveContext } from '../slotActivity.js';

/**
 * The designer tab that a chat entry names as its `companion`, above the conversation. The inspector is narrow, so the
 * tab stays at the top of the pane while the conversation scrolls under it, with its own scroll bar and a height limit.
 * Nothing shows when the tab does not apply to the resource.
 */
export function ChatCompanion({ extension, route, context }: { extension: ExtensionSummary; route: string; context: ExtensionContext }) {
    const [open, setOpen] = useState(true);
    const bodyId = useId();
    const entry = resourceExtensions([extension], context)[0];
    const contribution = [...(entry?.tabs ?? []), ...(entry?.tabsNeedSelection ?? [])].find((tab) => tab.route === route);
    if (!entry || !contribution) return null;
    const hint = designerTabHint(entry, contribution, context.selectedElement);
    return (
        <div data-testid="chat-companion" className="sticky top-0 z-10 -mx-4 -mt-4 px-4 pt-3 pb-3 bg-base-100 border-b border-base-300 flex flex-col gap-2">
            <button
                type="button"
                className="btn btn-ghost btn-xs self-end"
                aria-expanded={open}
                aria-controls={bodyId}
                onClick={() => setOpen(!open)}
            >
                {open ? `Hide ${contribution.title}` : `Show ${contribution.title}`}
            </button>
            <div id={bodyId} hidden={!open} className="max-h-[40vh] overflow-auto">
                <SlotActiveContext.Provider value={open}>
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
