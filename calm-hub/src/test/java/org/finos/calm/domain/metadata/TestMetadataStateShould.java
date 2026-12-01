package org.finos.calm.domain.metadata;

import org.junit.jupiter.api.Test;

import java.util.HashMap;
import java.util.Map;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.nullValue;

class TestMetadataStateShould {

    private static final String FIRST = "2026-12-01T10:00:00.000Z";
    private static final String SECOND = "2026-12-02T10:00:00.000Z";

    private static MetadataPatch patch(Object... keysAndValues) {
        Map<String, Object> body = new HashMap<>();
        for (int i = 0; i < keysAndValues.length; i += 2) {
            body.put((String) keysAndValues[i], keysAndValues[i + 1]);
        }
        return MetadataPatch.parse(body);
    }

    @Test
    void start_active_with_no_user_data_and_no_archive_fields() {
        MetadataState state = new MetadataState(null, null, null, null);

        assertThat(state.status(), is(ArchiveStatus.ACTIVE));
        assertThat(state.user(), is(Map.of()));
        assertThat(MetadataState.EMPTY.archivedDateTime(), is(nullValue()));
    }

    @Test
    void record_the_time_and_user_of_an_archive() {
        MetadataState next = MetadataState.EMPTY.apply(patch("status", "ARCHIVED"), FIRST, "alice");

        assertThat(next.status(), is(ArchiveStatus.ARCHIVED));
        assertThat(next.archivedDateTime(), is(FIRST));
        assertThat(next.archivedBy(), is("alice"));
    }

    @Test
    void keep_the_first_time_and_user_when_an_archived_item_is_archived_again() {
        MetadataState archived = MetadataState.EMPTY.apply(patch("status", "ARCHIVED"), FIRST, "alice");

        MetadataState again = archived.apply(patch("status", "ARCHIVED"), SECOND, "bob");

        assertThat(again.archivedDateTime(), is(FIRST));
        assertThat(again.archivedBy(), is("alice"));
    }

    @Test
    void keep_the_archive_fields_when_only_user_data_changes() {
        MetadataState archived = MetadataState.EMPTY.apply(patch("status", "ARCHIVED"), FIRST, "alice");

        MetadataState next = archived.apply(patch("user", Map.of("owner", "team")), SECOND, "bob");

        assertThat(next.status(), is(ArchiveStatus.ARCHIVED));
        assertThat(next.archivedDateTime(), is(FIRST));
        assertThat(next.user(), is(Map.of("owner", "team")));
    }

    @Test
    void remove_the_archive_fields_on_unarchive_by_active_or_null() {
        MetadataState archived = MetadataState.EMPTY.apply(patch("status", "ARCHIVED"), FIRST, "alice");

        for (MetadataPatch unarchive : new MetadataPatch[]{patch("status", "ACTIVE"), patch("status", null)}) {
            MetadataState next = archived.apply(unarchive, SECOND, "bob");
            assertThat(next.status(), is(ArchiveStatus.ACTIVE));
            assertThat(next.archivedDateTime(), is(nullValue()));
            assertThat(next.archivedBy(), is(nullValue()));
        }
    }

    @Test
    void start_a_new_archive_after_an_unarchive() {
        MetadataState archived = MetadataState.EMPTY.apply(patch("status", "ARCHIVED"), FIRST, "alice");
        MetadataState active = archived.apply(patch("status", null), SECOND, "bob");

        MetadataState again = active.apply(patch("status", "ARCHIVED"), SECOND, "carol");

        assertThat(again.archivedDateTime(), is(SECOND));
        assertThat(again.archivedBy(), is("carol"));
    }

    @Test
    void archive_an_item_that_has_a_status_but_no_date() {
        MetadataState legacy = new MetadataState(ArchiveStatus.ARCHIVED, Map.of(), null, null);

        MetadataState next = legacy.apply(patch("status", "ARCHIVED"), FIRST, "alice");

        assertThat(next.archivedDateTime(), is(FIRST));
        assertThat(next.archivedBy(), is("alice"));
    }

    @Test
    void merge_and_remove_user_data() {
        MetadataState withUser = MetadataState.EMPTY.apply(patch("user", Map.of("a", 1)), FIRST, "alice");
        assertThat(withUser.user(), is(Map.of("a", 1)));

        assertThat(withUser.apply(patch("user", null), SECOND, "bob").user(), is(Map.of()));
    }
}
