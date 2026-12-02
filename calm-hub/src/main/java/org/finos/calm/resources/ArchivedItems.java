package org.finos.calm.resources;

import org.finos.calm.store.PageRequest;

import java.util.List;
import java.util.Set;
import java.util.function.Function;
import java.util.function.Supplier;

/**
 * Leaves archived documents and versions out of a list unless the caller asks for them (#2856). The archived ids are
 * read only when they are needed, so a request with {@code includeArchived=true} costs nothing extra.
 */
public final class ArchivedItems {

    /** Added to the description of each list route. */
    public static final String DESCRIPTION = " Archived items are left out unless includeArchived=true.";

    /** Reads a page of a list. A store method throws its own checked exceptions, so the type carries them. */
    @FunctionalInterface
    public interface Fetch<T, E extends Exception> {
        List<T> apply(PageRequest page) throws E;
    }

    private ArchivedItems() {
    }

    /** @return {@code items} without the ones whose id is archived, or {@code items} itself if none is */
    public static <T> List<T> visible(List<T> items, Function<T, String> idOf, boolean includeArchived,
                                      Supplier<Set<String>> archivedIds) {
        if (includeArchived) {
            return items;
        }
        return without(items, idOf, archivedIds.get());
    }

    /**
     * A paged list. When no document is archived, the store pages as it did before. Otherwise the whole list is read,
     * filtered and then paged, so that a page holds as many visible documents as the caller asked for.
     */
    public static <T, E extends Exception> List<T> visiblePage(PageRequest page, boolean includeArchived,
                                                               Supplier<Set<String>> archivedIds,
                                                               Function<T, String> idOf, Fetch<T, E> fetch) throws E {
        Set<String> archived = includeArchived ? Set.of() : archivedIds.get();
        if (archived.isEmpty()) {
            return fetch.apply(page);
        }
        return page.apply(without(fetch.apply(PageRequest.UNPAGED), idOf, archived));
    }

    /** @return {@code versions} without the hidden ones, or {@code versions} itself if none is */
    public static <T> List<T> visibleVersions(List<T> versions, boolean includeArchived, Supplier<Set<String>> hidden) {
        return visible(versions, String::valueOf, includeArchived, hidden);
    }

    private static <T> List<T> without(List<T> items, Function<T, String> idOf, Set<String> hidden) {
        if (hidden.isEmpty()) {
            return items;
        }
        return items.stream().filter(item -> !hidden.contains(idOf.apply(item))).toList();
    }
}
