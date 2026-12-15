import { ReactNode, useEffect, useId, useMemo } from 'react';
import { ExtensionContext, ExtensionContribution, ExtensionRoute, ExtensionSummary } from '../model/extensions.js';
import type { FormPoint } from './forms/FormBlock.js';
import { ExtensionActionButton } from './ExtensionActionButton.js';
import { Heading, HeadingLevel } from './Heading.js';
import { ScreenErrorBoundary } from './ScreenErrorBoundary.js';
import { BlockRenderer } from './blocks/BlockRenderer.js';
import { BlockScope, BlockScopeContext, useScopeTables, useTableStateStore } from './blocks/BlockScope.js';
import { ContentsList } from './blocks/ContentsList.js';
import { isBlocksReply, replyHeading } from './blocks/reply.js';
import { leafBlocks, replyContents, useSectionState } from './blocks/sections.js';
import { useExtensionService } from './ExtensionsContext.js';
import { useExtensionRevision } from './extensionRefresh.js';
import { RetryAlert } from './RetryAlert.js';
import { useSlotActive } from './slotActivity.js';
import { useRefreshingRequest } from './useRefreshingRequest.js';

interface SlotProps {
    extension: ExtensionSummary;
    contribution: ExtensionContribution;
    context?: ExtensionContext;
    /** View parameters of a screen, sent with the context. A change loads the slot again. */
    query?: Readonly<Record<string, string>>;
    /** The level of the slot title: one below the heading of the place that holds the slot. */
    headingLevel?: HeadingLevel;
    /** The extension point of a block slot. A form block shows only in a slot that names it, which keys its draft. */
    point?: FormPoint;
    /** On a screen page: gets the reply `heading`, or undefined while there is none, to name the page. */
    onHeading?: (heading: string | undefined) => void;
}

export type ExtensionSlotProps =
    | (SlotProps & { action?: false; placement?: never })
    | (SlotProps & {
          action: true;
          /**
           * Where the button is, so each button keeps its own result. Required, so that two places cannot share a
           * default. It must be the same across a remount.
           */
          placement: string;
      });

const contextView = ({ namespace, resource, resourceType, resourceId, version, selectedElement }: ExtensionContext) =>
    JSON.stringify([namespace, resource, resourceType, resourceId, version, selectedElement]);

/** A route that a slot may load: a `GET`, or a route that takes its body from Hub (`hubData`), as a lens does. */
const isBlockRoute = (route: ExtensionRoute) => route.method === 'GET' || (Array.isArray(route.hubData) && route.hubData.length > 0);

function SlotContent({ extension, contribution, context = {}, query, action, headingLevel = 2, placement, point, onHeading }: ExtensionSlotProps) {
    const service = useExtensionService();
    const revision = useExtensionRevision(extension.id);
    // A hidden slot sends no request. It loads when it shows again, if its context or revision changed.
    const active = useSlotActive();
    const domId = useId();
    const route = extension.routes.find((entry) => entry.id === contribution.route);
    const { namespace, resource, resourceType, resourceId, version, selectedElement } = context;
    // A string, so a new object with the same values does not load the slot again.
    const queryKey = JSON.stringify(query ?? {});
    const view = JSON.stringify([namespace, resource, resourceType, resourceId, version, selectedElement, queryKey]);
    // Filters belong to the data of one context, so another context starts without them.
    const tableState = useTableStateStore(view);
    const load = useMemo(() => {
        if (action || !active || !route || !isBlockRoute(route)) return undefined;
        const params = JSON.parse(queryKey) as Record<string, string>;
        return (signal: AbortSignal) =>
            service
                .call(extension.id, route, { ...params, namespace, resource, resourceType, resourceId, version, selectedElement }, signal)
                .then((reply) => {
                    if (!isBlocksReply(reply, extension.hubApi)) throw new Error('Invalid blocks reply');
                    return reply;
                });
    }, [service, extension.id, extension.hubApi, route, action, active, queryKey, namespace, resource, resourceType, resourceId, version, selectedElement]);
    // A confirmed write raises the revision: the slot loads again in place, and its tables keep their filters. A reply
    // shows only for the context it was loaded for, so after a change of selection the slot shows Loading, never the
    // earlier target's data.
    const { value: result, loading, failed, retrying, retry } = useRefreshingRequest(view, revision, load);
    // Tiles and tables find each other also across sections.
    const leaves = useMemo(() => (result ? leafBlocks(result.blocks) : undefined), [result]);
    const tables = useScopeTables(leaves);
    // The open state of the sections stays when the slot loads its reply again, but not in another view.
    const sections = useSectionState(view);
    const contents = useMemo(() => (result?.contents === true ? replyContents(result.blocks) : []), [result]);
    // Only a screen takes its heading from the reply. While the first reply loads, or after a failed load, the
    // contribution title names it. A refresh of the same view keeps the heading, so it does not flash after a write.
    const heading = point === 'screen' && !failed && !retrying ? replyHeading(result) : undefined;
    useEffect(() => {
        onHeading?.(heading);
        return () => onHeading?.(undefined);
    }, [onHeading, heading]);
    const scope = useMemo<BlockScope | undefined>(
        () =>
            result && {
                extension,
                context: { namespace, resource, resourceType, resourceId, version, selectedElement },
                blocks: leaves ?? [],
                tables,
                domId,
                state: tableState,
                sections,
            },
        [result, leaves, extension, namespace, resource, resourceType, resourceId, version, selectedElement, tables, domId, tableState, sections]
    );
    if (action) {
        if (!route) return <p role="alert">Extension route unavailable.</p>;
        return (
            <ExtensionActionButton
                service={service}
                extension={extension}
                contribution={contribution}
                route={route}
                context={context}
                placement={placement!}
            />
        );
    }
    // A slot keeps its heading in every state, so the outline does not change (on a screen page, it is the h1).
    const state = !route ? (
        <p role="alert">Extension route unavailable.</p>
    ) : !isBlockRoute(route) ? (
        <p role="alert">Block routes must use GET, or take their data from CALM Hub.</p>
    ) : !result && (failed || retrying) ? (
        // The slot stays mounted while it is hidden, so only Try again loads a failed request again.
        <RetryAlert message="Extension request failed." retrying={retrying} onRetry={retry} />
    ) : !result ? (
        <p role="status">Loading extension…</p>
    ) : undefined;
    return (
        <SlotFrame title={heading ?? contribution.title} level={headingLevel}>
            {result?.title && result.title !== (heading ?? contribution.title) && <p className="text-base-content/70">{result.title}</p>}
            {result && (failed || retrying) && (
                <RetryAlert message="Could not refresh. This shows the data from before." retrying={retrying} onRetry={retry} />
            )}
            {result && (
                <p role="status" className="sr-only">
                    {loading && !retrying ? 'Refreshing…' : ''}
                </p>
            )}
            {state ?? (
                <BlockScopeContext.Provider value={scope ?? null}>
                    {contents.length > 0 && <ContentsList entries={contents} />}
                    {result?.blocks.map((block, index) => (
                        // A table with filters keeps its search box, and text not sent yet, when a reply moves it.
                        <BlockRenderer
                            key={block?.type === 'table' && tables.get(block.id ?? '') === block ? `table ${block.id}` : index}
                            block={block}
                            headingLevel={headingLevel}
                            formSlot={point && { extension, point, contributionId: contribution.id, context }}
                        />
                    ))}
                </BlockScopeContext.Provider>
            )}
        </SlotFrame>
    );
}

/**
 * The named region of a slot. Its heading is the region name in every state, so a reply or a failure does not change
 * the outline. A reply `title` shows under it.
 */
export function SlotFrame({ title, level, children }: { title: string; level: HeadingLevel; children: ReactNode }) {
    return (
        <section className="@container flex flex-col gap-4 min-w-0 overflow-auto" aria-label={title}>
            <Heading level={level} className="text-lg font-bold">
                {title}
            </Heading>
            {children}
        </section>
    );
}

export function ExtensionSlot(props: ExtensionSlotProps) {
    // A change of context keeps the slot mounted, so its state, such as a running write or a table filter, stays.
    const key = JSON.stringify([props.extension.id, props.contribution.id]);
    return (
        <ScreenErrorBoundary
            key={key}
            // Content that failed to render for one context can render for the next.
            resetKey={props.action ? undefined : JSON.stringify([contextView(props.context ?? {}), props.query])}
            // The slot content mounts again and loads its reply again for the same context. It sends no write.
            retry={!props.action}
            frame={
                props.action
                    ? undefined
                    : (content) => (
                          <SlotFrame title={props.contribution.title} level={props.headingLevel ?? 2}>
                              {content}
                          </SlotFrame>
                      )
            }
        >
            <SlotContent key={key} {...props} />
        </ScreenErrorBoundary>
    );
}
