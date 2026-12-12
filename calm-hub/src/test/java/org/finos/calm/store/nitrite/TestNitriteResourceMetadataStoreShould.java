package org.finos.calm.store.nitrite;

import org.dizitart.no2.Nitrite;
import org.finos.calm.domain.GitHubResourceId;
import org.finos.calm.domain.NumericResourceId;
import org.finos.calm.domain.metadata.ArchiveStatus;
import org.finos.calm.domain.metadata.ItemMetadata;
import org.finos.calm.domain.metadata.MetadataPatch;
import org.finos.calm.store.util.NitriteVersionDocumentStore;
import org.finos.calm.store.util.StampedFamily;
import org.finos.calm.store.util.WriteStamp;
import org.finos.calm.testutil.TestMaps;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertThrows;

/** Writes through the version helper as the stores do, then reads and patches through the metadata store. */
class TestNitriteResourceMetadataStoreShould {

    private static final WriteStamp STAMP = new WriteStamp("2026-12-01T10:00:00.000Z", "alice");
    private static final NumericResourceId ID = new NumericResourceId(1);

    private Nitrite database;
    private NitriteResourceMetadataStore store;

    @BeforeEach
    void setup() {
        database = Nitrite.builder().openOrCreate();
        store = new NitriteResourceMetadataStore(database, () -> STAMP);
        NitriteVersionDocumentStore architectures = new NitriteVersionDocumentStore(
                database.getCollection("architectures"), database.getCollection("architectureVersions"),
                "architectureId", "Architecture", () -> STAMP);
        architectures.createHeader("finos", 1, "name", "description");
        architectures.createFirstVersion("finos", 1, "{}");
        NitriteVersionDocumentStore documents = new NitriteVersionDocumentStore(database.getCollection("documents"),
                database.getCollection("documentVersions"), "documentId", "Document", "documentType", "knowledge",
                () -> STAMP);
        documents.createHeader("finos", 1, "name", "description");
        documents.createFirstVersion("finos", 1, "{}");
    }

    @AfterEach
    void close() {
        database.close();
    }

    private static MetadataPatch patch(Object... keysAndValues) {
        return MetadataPatch.parse(TestMaps.of(keysAndValues));
    }

    @Test
    void archive_and_read_back_a_document_and_a_version() {
        assertThat(store.patchDocumentMetadata(StampedFamily.ARCHITECTURE, null, "finos", ID, patch("status", "ARCHIVED")), is(true));
        assertThat(store.patchVersionMetadata(StampedFamily.ARCHITECTURE, null, "finos", ID, "1.0.0",
                patch("user", Map.of("owner", "team"))), is(true));

        ItemMetadata document = store.getDocumentMetadata(StampedFamily.ARCHITECTURE, null, "finos", ID);
        ItemMetadata version = store.getVersionMetadata(StampedFamily.ARCHITECTURE, null, "finos", ID, "1.0.0");

        assertThat(document.status(), is(ArchiveStatus.ARCHIVED));
        assertThat(document.archivedBy(), is("alice"));
        assertThat(version.status(), is(ArchiveStatus.ACTIVE));
        assertThat(version.user(), is(Map.of("owner", "team")));
        assertThat(version.archivedVia(), is(ItemMetadata.VIA_DOCUMENT));
    }

    @Test
    void keep_each_subtype_of_a_family_apart() {
        store.patchDocumentMetadata(StampedFamily.DOCUMENT, "knowledge", "finos", ID, patch("status", "ARCHIVED"));

        assertThat(store.getDocumentMetadata(StampedFamily.DOCUMENT, "knowledge", "finos", ID).status(),
                is(ArchiveStatus.ARCHIVED));
        assertThat(store.getDocumentMetadata(StampedFamily.DOCUMENT, "other", "finos", ID), is(nullValue()));
        assertThat(store.getDocumentMetadata(StampedFamily.ARCHITECTURE, null, "finos", ID).status(),
                is(ArchiveStatus.ACTIVE));
    }

    @Test
    void find_nothing_for_an_item_that_does_not_exist() {
        NumericResourceId missing = new NumericResourceId(99);

        assertThat(store.getDocumentMetadata(StampedFamily.ARCHITECTURE, null, "finos", missing), is(nullValue()));
        assertThat(store.getVersionMetadata(StampedFamily.ARCHITECTURE, null, "finos", ID, "9.0.0"), is(nullValue()));
        assertThat(store.patchDocumentMetadata(StampedFamily.ARCHITECTURE, null, "finos", missing, patch()), is(false));
        assertThat(store.patchVersionMetadata(StampedFamily.ARCHITECTURE, null, "finos", ID, "9.0.0", patch()), is(false));
    }

    @Test
    void find_nothing_for_an_id_that_is_not_numeric() {
        GitHubResourceId named = new GitHubResourceId("api", null, null);

        assertThat(store.getDocumentMetadata(StampedFamily.ARCHITECTURE, null, "finos", named), is(nullValue()));
        assertThat(store.getVersionMetadata(StampedFamily.ARCHITECTURE, null, "finos", named, "1.0.0"), is(nullValue()));
        assertThat(store.patchDocumentMetadata(StampedFamily.ARCHITECTURE, null, "finos", named, patch()), is(false));
        assertThat(store.patchVersionMetadata(StampedFamily.ARCHITECTURE, null, "finos", named, "1.0.0", patch()), is(false));
    }

    @Test
    void require_a_subtype_for_a_family_that_has_one() {
        assertThrows(IllegalArgumentException.class,
                () -> store.getDocumentMetadata(StampedFamily.DOCUMENT, null, "finos", ID));
    }

    @Test
    void list_the_archived_documents_and_hide_the_versions_that_a_list_leaves_out() {
        NitriteVersionDocumentStore architectures = new NitriteVersionDocumentStore(
                database.getCollection("architectures"), database.getCollection("architectureVersions"),
                "architectureId", "Architecture", () -> STAMP);
        architectures.createHeader("finos", 2, "other", "description");
        architectures.createFirstVersion("finos", 2, "{}");
        architectures.createVersion("finos", 2, "2.0.0", "{}");
        store.patchDocumentMetadata(StampedFamily.ARCHITECTURE, null, "finos", ID, patch("status", "ARCHIVED"));
        store.patchVersionMetadata(StampedFamily.ARCHITECTURE, null, "finos", new NumericResourceId(2), "2.0.0",
                patch("status", "ARCHIVED"));

        assertThat(store.archivedDocumentIds(StampedFamily.ARCHITECTURE, null, "finos"), is(java.util.Set.of("1")));
        assertThat(store.hiddenVersions(StampedFamily.ARCHITECTURE, null, "finos", ID), is(java.util.Set.of("1.0.0")));
        assertThat(store.hiddenVersions(StampedFamily.ARCHITECTURE, null, "finos", new NumericResourceId(2)),
                is(java.util.Set.of("2.0.0")));
        assertThat(store.hiddenVersions(StampedFamily.ARCHITECTURE, null, "finos", new GitHubResourceId("api", null, null)),
                is(java.util.Set.of()));
    }
}
