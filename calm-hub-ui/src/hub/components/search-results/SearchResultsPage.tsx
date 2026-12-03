import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { SearchService } from '../../../service/search-service.js';
import { GroupedSearchResults, SearchResult, searchResultKey } from '../../../model/search.js';
import { TYPE_LABELS, flattenResults, useSearchNavigation } from '../../../hooks/useSearchNavigation.js';
import { colors } from '../../../theme/colors.js';
import { useExtensions } from '../../../extensions/ExtensionsContext.js';
import { searchProviders } from '../../../extensions/contributions.js';
import { ProviderResults } from './ProviderResults.js';
import { SearchAnswer } from '../../../extensions/chat/SearchAnswer.js';
import { ArchivedBadge } from '../../../components/archive/ArchivedBadge.js';
import { ShowArchivedToggle } from '../../../components/archive/ShowArchivedToggle.js';
import { useShowArchived } from '../../hooks/useShowArchived.js';

interface SearchResultsPageProps {
    /** Injected for tests. */
    searchService?: SearchService;
}

/**
 * Full-page search results at `/search?q=…`, inside Hub's normal chrome: the catalogue groups, then one group for each
 * extension search provider. Each provider loads and fails on its own, so the catalogue never waits for one.
 * Selecting a catalogue result deep-links via the shared {@link useSearchNavigation}.
 */
export function SearchResultsPage({ searchService }: SearchResultsPageProps) {
    const [searchParams] = useSearchParams();
    const query = searchParams.get('q')?.trim() ?? '';
    const [showArchived, setShowArchived] = useShowArchived();

    // Kept with its query, so a new query shows "Searching…" at once rather than the
    // previous results or a flash of "No results found".
    const [response, setResponse] = useState<{
        query: string;
        includeArchived: boolean;
        results: GroupedSearchResults | null;
        error: boolean;
    } | null>(null);
    const current =
        query !== '' && response?.query === query && response.includeArchived === showArchived ? response : null;
    const loading = query !== '' && current === null;
    const results = current?.results ?? null;
    const error = current?.error ?? false;

    const service = useMemo(() => searchService ?? new SearchService(), [searchService]);
    const { navigateToResult } = useSearchNavigation();
    const extensions = useExtensions();
    const providers = useMemo(() => searchProviders(extensions), [extensions]);

    useEffect(() => {
        if (!query) return;
        let cancelled = false;
        service
            .search(query, showArchived)
            .then((data) => {
                if (!cancelled) setResponse({ query, includeArchived: showArchived, results: data, error: false });
            })
            .catch(() => {
                if (!cancelled) setResponse({ query, includeArchived: showArchived, results: null, error: true });
            });
        return () => {
            cancelled = true;
        };
    }, [query, showArchived, service]);

    const groups = results
        ? Object.entries(results).filter(([, items]) => (items as SearchResult[]).length > 0)
        : [];
    const totalCount = results ? flattenResults(results).length : 0;

    return (
        <div className="h-full overflow-auto bg-base-100 px-4 py-6 sm:px-12 sm:py-11">
            <div className="max-w-[880px] mx-auto flex flex-col gap-8">
                <header>
                    <h1 className="text-[28px] font-bold" style={{ color: colors.redesign.ink }}>
                        {query ? (
                            <>
                                Results for <span style={{ color: colors.redesign.primaryText }}>“{query}”</span>
                            </>
                        ) : (
                            'Search'
                        )}
                    </h1>
                    {query && !loading && !error && (
                        <p className="text-[14px] mt-2" style={{ color: colors.redesign.muted }}>
                            {totalCount} {providers.length > 0 && 'catalogue '}
                            {totalCount === 1 ? 'result' : 'results'}
                        </p>
                    )}
                </header>

                {query && <ShowArchivedToggle checked={showArchived} onChange={setShowArchived} />}

                <SearchAnswer query={query} />

                {!query && (
                    <p className="text-sm" style={{ color: colors.redesign.muted }}>
                        Enter a search term to explore the catalogue.
                    </p>
                )}

                {query && loading && (
                    <div className="flex items-center gap-2 py-4">
                        <span className="loading loading-spinner loading-sm text-base-content/40" />
                        <span className="text-sm" style={{ color: colors.redesign.muted }}>
                            Searching…
                        </span>
                    </div>
                )}

                {query && !loading && error && (
                    <div className="text-sm text-error">
                        {providers.length > 0 ? 'Catalogue search failed, please try again.' : 'Search failed, please try again.'}
                    </div>
                )}

                {query && !loading && !error && results !== null && groups.length === 0 && (
                    <div className="text-sm" style={{ color: colors.redesign.muted }}>
                        {providers.length > 0 ? 'No catalogue results' : 'No results found'} for “{query}”.
                    </div>
                )}

                {query && !loading && !error && groups.length > 0 && (
                    <div className="flex flex-col gap-8">
                        {groups.map(([type, items]) => (
                            <section key={type}>
                                <div
                                    className="font-mono-jb text-[11px] uppercase tracking-[0.1em] mb-3"
                                    style={{ color: colors.redesign.faintAlt }}
                                >
                                    {TYPE_LABELS[type] ?? type} ({(items as SearchResult[]).length})
                                </div>
                                <div className="flex flex-col gap-2">
                                    {(items as SearchResult[]).map((item) => (
                                        <button
                                            key={searchResultKey(type, item)}
                                            className={`w-full text-left rounded-xl px-4 py-3 hover:bg-base-200 transition-colors cursor-pointer${item.archived ? ' opacity-60' : ''}`}
                                            style={{ border: `1px solid ${colors.redesign.border}` }}
                                            onClick={() => navigateToResult({ type, result: item })}
                                        >
                                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                                <span
                                                    className="font-medium truncate min-w-0"
                                                    style={{ color: colors.redesign.ink }}
                                                >
                                                    {item.name}
                                                </span>
                                                {item.archived && <ArchivedBadge />}
                                                <span
                                                    data-testid="result-namespace-chip"
                                                    className="ml-auto min-w-0 max-w-full wrap-anywhere font-mono-jb text-[10px] rounded-[6px] px-1.5 py-0.5"
                                                    style={{
                                                        backgroundColor: colors.redesign.badgeBg,
                                                        color: colors.redesign.mutedAlt,
                                                    }}
                                                >
                                                    {item.namespace}
                                                </span>
                                            </div>
                                            {item.description && (
                                                <div
                                                    className="text-sm mt-1"
                                                    style={{ color: colors.redesign.muted }}
                                                >
                                                    {item.description}
                                                </div>
                                            )}
                                        </button>
                                    ))}
                                </div>
                            </section>
                        ))}
                    </div>
                )}

                {query &&
                    providers.map(({ extension, provider }) => (
                        <ProviderResults key={`${extension.id}/${provider.id}`} extension={extension} provider={provider} query={query} />
                    ))}
            </div>
        </div>
    );
}
