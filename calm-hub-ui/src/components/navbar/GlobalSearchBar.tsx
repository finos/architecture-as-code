import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { IoSearchOutline, IoCloseOutline } from 'react-icons/io5';
import { SearchService } from '../../service/search-service.js';
import { CalmService } from '../../service/calm-service.js';
import { AdrService } from '../../service/adr-service/adr-service.js';
import { SearchResult, searchResultKey } from '../../model/search.js';
import { FlatResult, TYPE_LABELS, useSearchNavigation } from '../../hooks/useSearchNavigation.js';
import { useCatalogueSearch } from '../../hooks/useCatalogueSearch.js';
import { useProductName } from '../branding/brand-names.js';
import { colors } from '../../theme/colors.js';
import { SearchChatEntry } from '../../extensions/chat/SearchChatEntry.js';
import { useChatProvider } from '../../extensions/ExtensionsContext.js';

interface GlobalSearchBarProps {
    searchService?: SearchService;
    calmService?: CalmService;
    adrService?: AdrService;
}

export function GlobalSearchBar({ searchService, calmService: calmServiceProp, adrService: adrServiceProp }: GlobalSearchBarProps) {
    const productName = useProductName();
    const chat = useChatProvider();
    const {
        query,
        results,
        loading,
        error,
        open,
        selectedIndex,
        flatResults,
        handleInputChange,
        moveSelection,
        clear,
        closeDropdown,
    } = useCatalogueSearch(searchService);

    const inputRef = useRef<HTMLInputElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const listboxId = useId();
    const noticeId = useId();
    const [dismissed, setDismissed] = useState(false);
    const resultsOpen = open && !dismissed;
    const noticeOpen = !!chat && !!query.trim() && !dismissed;
    const optionId = (index: number) => `${listboxId}-option-${index}`;
    const activeDescendant = resultsOpen && flatResults[selectedIndex] ? optionId(selectedIndex) : undefined;
    const calmService = useMemo(() => calmServiceProp ?? new CalmService(), [calmServiceProp]);
    const adrService = useMemo(() => adrServiceProp ?? new AdrService(), [adrServiceProp]);
    const { navigateToResult: goToResult, submitSearch } = useSearchNavigation({ calmService, adrService });

    const dismiss = useCallback(() => {
        setDismissed(true);
        closeDropdown();
    }, [closeDropdown]);

    const navigateToResult = useCallback(
        (flatResult: FlatResult) => {
            clear();
            goToResult(flatResult);
        },
        [clear, goToResult]
    );

    // `clear` also cancels the pending debounce, so no stray dropdown reopens after nav.
    const submitQuery = useCallback(() => {
        const trimmed = query.trim();
        if (!trimmed) return;
        clear();
        submitSearch(trimmed);
    }, [query, clear, submitSearch]);

    const handleKeyDown = useCallback(
        (e: React.KeyboardEvent) => {
            if (e.key === 'ArrowDown') {
                if (!resultsOpen || flatResults.length === 0) return;
                e.preventDefault();
                moveSelection(1);
            } else if (e.key === 'ArrowUp') {
                if (!resultsOpen || flatResults.length === 0) return;
                e.preventDefault();
                moveSelection(-1);
            } else if (e.key === 'Enter') {
                e.preventDefault();
                // A highlighted preview result deep-links; otherwise submit the query.
                if (resultsOpen && selectedIndex >= 0 && flatResults[selectedIndex]) {
                    navigateToResult(flatResults[selectedIndex]);
                } else {
                    submitQuery();
                }
            } else if (e.key === 'Escape') {
                dismiss();
            }
        },
        [resultsOpen, flatResults, selectedIndex, moveSelection, navigateToResult, submitQuery, dismiss]
    );

    const handleClear = useCallback(() => {
        clear();
        inputRef.current?.focus();
    }, [clear]);

    useEffect(() => {
        function handleClickOutside(event: MouseEvent) {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                dismiss();
            }
        }

        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [dismiss]);

    const groups = results
        ? Object.entries(results).filter(([, items]) => (items as SearchResult[]).length > 0)
        : [];
    const statusMessage = error
        ? 'Search failed, please try again'
        : results && groups.length === 0
          ? 'No results found'
          : null;
    const listboxVisible = resultsOpen && groups.length > 0;
    // Empty while a search is loading, so that every completed search changes the
    // text of the always-present live region below and screen readers announce it.
    const announcement = resultsOpen && !loading && statusMessage ? statusMessage : '';

    // Keep the keyboard-highlighted option visible inside the scrollable dropdown.
    useEffect(() => {
        if (!listboxVisible || selectedIndex < 0) return;
        document
            .getElementById(`${listboxId}-option-${selectedIndex}`)
            ?.scrollIntoView?.({ block: 'nearest' });
    }, [listboxVisible, listboxId, selectedIndex]);

    const renderGroupedResults = () => {
        let globalIndex = 0;

        return groups.map(([type, items]) => (
            <div key={type} role="group" aria-labelledby={`${listboxId}-group-${type}`}>
                <div
                    id={`${listboxId}-group-${type}`}
                    className="px-3 py-1 font-mono-jb text-[10px] uppercase tracking-[0.1em]"
                    style={{ color: colors.redesign.faintAlt, backgroundColor: colors.redesign.surface }}
                >
                    {TYPE_LABELS[type] ?? type}
                </div>
                {(items as SearchResult[]).map((item) => {
                    const currentIndex = globalIndex++;
                    return (
                        <button
                            key={searchResultKey(type, item)}
                            id={optionId(currentIndex)}
                            className={`w-full text-left px-3 py-2 text-sm hover:bg-base-200 cursor-pointer ${
                                currentIndex === selectedIndex ? 'bg-base-200' : ''
                            }`}
                            onMouseDown={() => navigateToResult({ type, result: item })}
                            role="option"
                            tabIndex={-1}
                            aria-selected={currentIndex === selectedIndex}
                        >
                            {/* Name + a right-aligned mono namespace chip so duplicate
                                names across namespaces (problem #9) are distinguishable.
                                No version chip: SearchResult carries no version and
                                resolving it per result would be an N+1 — deferred. */}
                            <div className="flex items-center gap-2">
                                <span
                                    className="font-medium truncate min-w-0"
                                    style={{ color: colors.redesign.ink }}
                                >
                                    {item.name}
                                </span>
                                <span
                                    data-testid="result-namespace-chip"
                                    className="ml-auto shrink-0 font-mono-jb text-[10px] rounded-[6px] px-1.5 py-0.5"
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
                                    className="text-xs truncate mt-0.5"
                                    style={{ color: colors.redesign.mutedAlt }}
                                >
                                    {item.description}
                                </div>
                            )}
                        </button>
                    );
                })}
            </div>
        ));
    };

    return (
        <div ref={containerRef} className="relative">
            <div className="flex items-center gap-1 bg-base-200 rounded-lg px-3 py-1.5">
                <IoSearchOutline className="text-base-content/50 h-4 w-4 shrink-0" />
                <input
                    ref={inputRef}
                    type="text"
                    placeholder={`Search ${productName}...`}
                    className="bg-transparent border-none outline-none text-sm text-base-content text-ellipsis placeholder:text-base-content/40 w-28 sm:w-48 lg:w-64"
                    value={query}
                    onChange={(event) => {
                        setDismissed(false);
                        handleInputChange(event);
                    }}
                    onKeyDown={handleKeyDown}
                    aria-label="Search"
                    role="combobox"
                    aria-expanded={listboxVisible}
                    aria-haspopup="listbox"
                    aria-controls={listboxVisible ? listboxId : undefined}
                    aria-activedescendant={activeDescendant}
                    aria-describedby={noticeOpen ? noticeId : undefined}
                />
                {query && (
                    <button
                        onClick={handleClear}
                        className="text-base-content/50 hover:text-base-content cursor-pointer"
                        aria-label="Clear search"
                    >
                        <IoCloseOutline className="h-4 w-4" />
                    </button>
                )}
                {loading && (
                    <span className="loading loading-spinner loading-xs text-base-content/50" />
                )}
            </div>
            {(resultsOpen || noticeOpen) && (
                <div
                    className="absolute right-0 top-full mt-1 w-80 max-w-[calc(100vw-2rem)] max-h-96 overflow-y-auto bg-base-100 border border-base-300 rounded-lg shadow-lg z-50"
                >
                    {listboxVisible && (
                        <div id={listboxId} role="listbox">
                            {renderGroupedResults()}
                        </div>
                    )}
                    {resultsOpen && statusMessage && (
                        <div
                            className={`p-3 text-sm ${error ? 'text-error' : 'text-base-content/60'}`}
                        >
                            {statusMessage}
                        </div>
                    )}
                    {noticeOpen && <SearchChatEntry id={noticeId} />}
                </div>
            )}
            <div className="sr-only" role="status" aria-live="polite">
                {announcement}
            </div>
        </div>
    );
}
