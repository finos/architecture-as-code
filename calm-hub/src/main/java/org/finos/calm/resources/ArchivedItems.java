package org.finos.calm.resources;

import org.finos.calm.domain.Archivable;
import org.finos.calm.store.PageRequest;

import java.util.AbstractList;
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

    /**
     * @return {@code items} without the ones whose id is archived, or {@code items} itself if none is. With
     * {@code includeArchived}, an {@link Archivable} item whose id is archived says so.
     */
    public static <T> List<T> visible(List<T> items, Function<T, String> idOf, boolean includeArchived,
                                      Supplier<Set<String>> archivedIds) {
        if (includeArchived) {
            return flagged(items, idOf, archivedIds.get());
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
        if (includeArchived) {
            return flagged(fetch.apply(page), idOf, archivedIds.get());
        }
        Set<String> archived = archivedIds.get();
        if (archived.isEmpty()) {
            return fetch.apply(page);
        }
        return page.apply(without(fetch.apply(PageRequest.UNPAGED), idOf, archived));
    }

    /**
     * @return {@code versions} without the hidden ones, or {@code versions} itself if none is. With
     * {@code includeArchived}, the list is a {@link Versions} that knows which versions are hidden, for a detailed list.
     */
    public static <T> List<T> visibleVersions(List<T> versions, boolean includeArchived, Supplier<Set<String>> hidden) {
        if (includeArchived) {
            return new Versions<>(versions, hidden.get());
        }
        return without(versions, String::valueOf, hidden.get());
    }

    /** All the versions of a list that asked for archived ones, and which of them are archived. */
    public static final class Versions<T> extends AbstractList<T> {
        private final List<T> versions;
        private final Set<String> archived;

        private Versions(List<T> versions, Set<String> archived) {
            this.versions = versions;
            this.archived = archived;
        }

        public boolean isArchived(Object version) {
            return archived.contains(String.valueOf(version));
        }

        @Override
        public T get(int index) {
            return versions.get(index);
        }

        @Override
        public int size() {
            return versions.size();
        }
    }

    private static <T> List<T> flagged(List<T> items, Function<T, String> idOf, Set<String> archived) {
        if (!archived.isEmpty()) {
            for (T item : items) {
                if (item instanceof Archivable flaggable && archived.contains(idOf.apply(item))) {
                    flaggable.markArchived();
                }
            }
        }
        return items;
    }

    private static <T> List<T> without(List<T> items, Function<T, String> idOf, Set<String> hidden) {
        if (hidden.isEmpty()) {
            return items;
        }
        return items.stream().filter(item -> !hidden.contains(idOf.apply(item))).toList();
    }
}
