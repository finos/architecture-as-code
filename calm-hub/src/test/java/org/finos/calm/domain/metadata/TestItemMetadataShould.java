package org.finos.calm.domain.metadata;

import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.nullValue;

class TestItemMetadataShould {

    private static final String FIRST = "2026-12-01T10:00:00.000Z";
    private static final String SECOND = "2026-12-02T10:00:00.000Z";

    private static MetadataState archived(String time, String by) {
        return new MetadataState(ArchiveStatus.ARCHIVED, Map.of(), time, by);
    }

    @Test
    void give_a_document_its_own_archive_fields_and_no_route() {
        ItemMetadata metadata = ItemMetadata.ofDocument(archived(FIRST, "alice"));

        assertThat(metadata.status(), is(ArchiveStatus.ARCHIVED));
        assertThat(metadata.archivedDateTime(), is(FIRST));
        assertThat(metadata.archivedBy(), is("alice"));
        assertThat(metadata.archivedVia(), is(nullValue()));
    }

    @Test
    void give_a_version_no_archive_fields_when_neither_it_nor_its_document_is_archived() {
        MetadataState version = new MetadataState(ArchiveStatus.ACTIVE, Map.of("a", 1), null, null);

        ItemMetadata metadata = ItemMetadata.ofVersion(version, MetadataState.EMPTY);

        assertThat(metadata.user(), is(Map.of("a", 1)));
        assertThat(metadata.archivedDateTime(), is(nullValue()));
        assertThat(metadata.archivedVia(), is(nullValue()));
    }

    @Test
    void show_the_document_archive_for_a_version_archived_only_through_its_document() {
        ItemMetadata metadata = ItemMetadata.ofVersion(MetadataState.EMPTY, archived(FIRST, "alice"));

        assertThat(metadata.status(), is(ArchiveStatus.ACTIVE));
        assertThat(metadata.archivedDateTime(), is(FIRST));
        assertThat(metadata.archivedBy(), is("alice"));
        assertThat(metadata.archivedVia(), is(ItemMetadata.VIA_DOCUMENT));
    }

    @Test
    void show_the_version_archive_for_a_version_archived_on_its_own() {
        ItemMetadata metadata = ItemMetadata.ofVersion(archived(FIRST, "bob"), MetadataState.EMPTY);

        assertThat(metadata.status(), is(ArchiveStatus.ARCHIVED));
        assertThat(metadata.archivedBy(), is("bob"));
        assertThat(metadata.archivedVia(), is(ItemMetadata.VIA_VERSION));
    }

    @Test
    void show_the_earlier_archive_when_the_version_and_its_document_are_both_archived() {
        ItemMetadata versionFirst = ItemMetadata.ofVersion(archived(FIRST, "bob"), archived(SECOND, "alice"));
        ItemMetadata documentFirst = ItemMetadata.ofVersion(archived(SECOND, "bob"), archived(FIRST, "alice"));

        assertThat(versionFirst.archivedVia(), is(ItemMetadata.VIA_VERSION));
        assertThat(versionFirst.archivedBy(), is("bob"));
        assertThat(documentFirst.archivedVia(), is(ItemMetadata.VIA_DOCUMENT));
        assertThat(documentFirst.archivedBy(), is("alice"));
    }

    @Test
    void prefer_the_document_when_both_archives_have_the_same_time() {
        ItemMetadata metadata = ItemMetadata.ofVersion(archived(FIRST, "bob"), archived(FIRST, "alice"));

        assertThat(metadata.archivedVia(), is(ItemMetadata.VIA_DOCUMENT));
        assertThat(metadata.archivedBy(), is("alice"));
    }
}
