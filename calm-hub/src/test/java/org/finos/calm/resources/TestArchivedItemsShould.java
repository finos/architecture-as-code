package org.finos.calm.resources;

import org.finos.calm.domain.Archivable;
import org.finos.calm.domain.ValueWrapper;
import org.finos.calm.domain.VersionStamps;
import org.finos.calm.store.PageRequest;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.sameInstance;

class TestArchivedItemsShould {

    private static final List<String> IDS = List.of("1", "2", "3", "4", "5");

    @Test
    void leave_out_archived_ids_unless_asked() {
        assertThat(ArchivedItems.visible(IDS, id -> id, false, () -> Set.of("2", "4")), is(List.of("1", "3", "5")));
        assertThat(ArchivedItems.visible(IDS, id -> id, true, () -> Set.of("2", "4")), is(IDS));
    }

    @Test
    void return_the_same_list_when_nothing_is_archived() {
        assertThat(ArchivedItems.visible(IDS, id -> id, false, Set::of), sameInstance(IDS));
    }

    @Test
    void read_the_archived_ids_once_when_they_are_asked_for_so_that_the_items_can_say_they_are_archived() {
        AtomicInteger reads = new AtomicInteger();

        ArchivedItems.visible(IDS, id -> id, true, () -> {
            reads.incrementAndGet();
            return Set.of();
        });

        assertThat(reads.get(), is(1));
    }

    @Test
    void flag_the_archived_items_of_a_list_that_asked_for_them() {
        List<Entry> entries = List.of(new Entry("1"), new Entry("2"), new Entry("3"));

        List<Entry> listed = ArchivedItems.visible(entries, Entry::id, true, () -> Set.of("2"));

        assertThat(listed.stream().filter(Entry::archived).map(Entry::id).toList(), is(List.of("2")));
        assertThat(listed, sameInstance(entries));
    }

    @Test
    void not_flag_the_items_of_a_list_that_left_the_archived_ones_out() {
        List<Entry> listed = ArchivedItems.visible(List.of(new Entry("1"), new Entry("2")), Entry::id, false,
                () -> Set.of("2"));

        assertThat(listed.stream().filter(Entry::archived).count(), is(0L));
    }

    @Test
    void flag_the_archived_items_of_a_page_without_reading_the_whole_list() {
        List<PageRequest> requested = new ArrayList<>();

        List<Entry> page = ArchivedItems.visiblePage(new PageRequest(2, 0), true, () -> Set.of("2"), Entry::id,
                request -> {
                    requested.add(request);
                    return List.of(new Entry("1"), new Entry("2"));
                });

        assertThat(requested, is(List.of(new PageRequest(2, 0))));
        assertThat(page.stream().filter(Entry::archived).map(Entry::id).toList(), is(List.of("2")));
    }

    @Test
    void flag_the_archived_versions_of_a_detailed_list_that_asked_for_them() {
        ValueWrapper<?> listed = WriteStampResponses.versions(
                ArchivedItems.visibleVersions(List.of(1, 2, 3), true, () -> Set.of("2")), true, Map::of);

        assertThat(archivedFlags(listed), is(Arrays.asList(null, true, null)));
    }

    @Test
    void not_flag_the_versions_of_a_detailed_list_that_left_the_archived_ones_out() {
        ValueWrapper<?> listed = WriteStampResponses.versions(
                ArchivedItems.visibleVersions(List.of(1, 2, 3), false, () -> Set.of("2")), true, Map::of);

        assertThat(archivedFlags(listed), is(Arrays.asList(null, null)));
    }

    private static List<Boolean> archivedFlags(ValueWrapper<?> versions) {
        List<Boolean> flags = new ArrayList<>();
        for (Object entry : versions.getValues()) {
            flags.add(((VersionStamps) entry).getArchived());
        }
        return flags;
    }

    private static final class Entry implements Archivable {
        private final String id;
        private boolean archived;

        private Entry(String id) {
            this.id = id;
        }

        String id() {
            return id;
        }

        boolean archived() {
            return archived;
        }

        @Override
        public void markArchived() {
            archived = true;
        }
    }

    @Test
    void filter_the_versions_of_any_type_by_their_text() {
        assertThat(ArchivedItems.visibleVersions(List.of(1, 2, 3), false, () -> Set.of("2")), is(List.of(1, 3)));
        assertThat(ArchivedItems.visibleVersions(List.of("1.0.0", "2.0.0"), false, () -> Set.of("1.0.0")),
                is(List.of("2.0.0")));
    }

    @Test
    void let_the_store_page_when_no_document_is_archived() {
        List<PageRequest> requested = new ArrayList<>();

        List<String> page = ArchivedItems.visiblePage(new PageRequest(2, 0), false, Set::of, id -> id, request -> {
            requested.add(request);
            return List.of("1", "2");
        });

        assertThat(page, is(List.of("1", "2")));
        assertThat(requested, is(List.of(new PageRequest(2, 0))));
    }

    @Test
    void read_the_whole_list_and_page_it_after_filtering_when_a_document_is_archived() {
        List<PageRequest> requested = new ArrayList<>();
        ArchivedItems.Fetch<String, RuntimeException> fetch = request -> {
            requested.add(request);
            return IDS;
        };

        List<String> first = ArchivedItems.visiblePage(new PageRequest(2, 0), false, () -> Set.of("2"), id -> id, fetch);
        List<String> second = ArchivedItems.visiblePage(new PageRequest(2, 2), false, () -> Set.of("2"), id -> id, fetch);

        assertThat(first, is(List.of("1", "3")));
        assertThat(second, is(List.of("4", "5")));
        assertThat(requested.get(0), is(PageRequest.UNPAGED));
    }

    @Test
    void page_as_the_store_does_when_archived_items_are_asked_for() {
        List<PageRequest> requested = new ArrayList<>();

        ArchivedItems.visiblePage(new PageRequest(2, 2), true, () -> Set.of("2"), id -> id, request -> {
            requested.add(request);
            return IDS;
        });

        assertThat(requested, is(List.of(new PageRequest(2, 2))));
    }

    @Test
    void pass_on_the_exception_of_the_store() {
        try {
            ArchivedItems.<String, java.io.IOException>visiblePage(PageRequest.UNPAGED, false, Set::of, id -> id, request -> {
                throw new java.io.IOException("store");
            });
        } catch (java.io.IOException e) {
            assertThat(e.getMessage(), is("store"));
            return;
        }
        throw new AssertionError("the exception was not passed on");
    }
}
