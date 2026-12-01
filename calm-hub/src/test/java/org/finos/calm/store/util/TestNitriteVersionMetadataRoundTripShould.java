package org.finos.calm.store.util;

import org.dizitart.no2.Nitrite;
import org.dizitart.no2.collection.NitriteCollection;
import org.finos.calm.domain.metadata.ArchiveStatus;
import org.finos.calm.domain.metadata.ItemMetadata;
import org.finos.calm.domain.metadata.MetadataPatch;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.nullValue;

/** The Nitrite metadata operations against a real in-memory database (#2856), where nested documents are stored. */
class TestNitriteVersionMetadataRoundTripShould {

    private static final String NAMESPACE = "finos";
    private static final int ID = 7;
    private static final WriteStamp STAMP = new WriteStamp("2026-12-01T10:00:00.000Z", "alice");

    private Nitrite database;
    private NitriteVersionDocumentStore store;

    @BeforeEach
    void setup() {
        database = Nitrite.builder().openOrCreate();
        NitriteCollection headers = database.getCollection("headers");
        NitriteCollection versions = database.getCollection("versions");
        store = new NitriteVersionDocumentStore(headers, versions, "architectureId", "Architecture", () -> STAMP);
        store.createHeader(NAMESPACE, ID, "Doc", "A document");
        store.createFirstVersion(NAMESPACE, ID, "{\"title\":\"v1\"}");
        store.createVersion(NAMESPACE, ID, "2.0.0", "{\"title\":\"v2\"}");
    }

    @AfterEach
    void close() {
        database.close();
    }

    private static MetadataPatch patch(Object... keysAndValues) {
        Map<String, Object> body = new HashMap<>();
        for (int i = 0; i < keysAndValues.length; i += 2) {
            body.put((String) keysAndValues[i], keysAndValues[i + 1]);
        }
        return MetadataPatch.parse(body);
    }

    @Test
    void keep_nested_user_data_across_patches() {
        Map<String, Object> user = Map.of("owner", "team", "nested", Map.of("a", 1, "b", Map.of("c", 2)),
                "list", List.of(Map.of("x", 1), "y"));
        store.patchHeaderMetadata(NAMESPACE, ID, patch("user", user));

        Map<String, Object> removal = new HashMap<>();
        removal.put("nested", Map.of("a", 5));
        store.patchHeaderMetadata(NAMESPACE, ID, patch("user", removal));

        assertThat(store.getHeaderMetadata(NAMESPACE, ID).user(), is(Map.of("owner", "team",
                "nested", Map.of("a", 5, "b", Map.of("c", 2)), "list", List.of(Map.of("x", 1), "y"))));
    }

    @Test
    void archive_and_unarchive_a_version_and_keep_the_content_and_stamps() {
        store.patchVersionMetadata(NAMESPACE, ID, "2.0.0", patch("status", "ARCHIVED"));

        ItemMetadata archived = store.getVersionMetadata(NAMESPACE, ID, "2.0.0");
        assertThat(archived.status(), is(ArchiveStatus.ARCHIVED));
        assertThat(archived.archivedVia(), is(ItemMetadata.VIA_VERSION));
        assertThat(store.listVersions(NAMESPACE, ID, false), is(List.of("1.0.0")));
        assertThat(store.getVersion(NAMESPACE, ID, "2.0.0"), is("{\"title\":\"v2\"}"));
        assertThat(store.getVersionStamps(NAMESPACE, ID, "2.0.0").updatedBy(), is("alice"));

        store.patchVersionMetadata(NAMESPACE, ID, "2.0.0", patch("status", null));

        assertThat(store.getVersionMetadata(NAMESPACE, ID, "2.0.0").archivedDateTime(), is(nullValue()));
        assertThat(store.listVersions(NAMESPACE, ID, false), is(List.of("1.0.0", "2.0.0")));
    }

    @Test
    void hide_every_version_of_an_archived_document_and_the_document_from_counts() {
        store.patchHeaderMetadata(NAMESPACE, ID, patch("status", "ARCHIVED"));

        assertThat(store.listVersions(NAMESPACE, ID, false), is(List.of()));
        assertThat(store.countHeaders(NAMESPACE, false), is(0));
        assertThat(store.countHeaders(NAMESPACE, true), is(1));
        assertThat(store.getVersionMetadata(NAMESPACE, ID, "1.0.0").archivedVia(), is(ItemMetadata.VIA_DOCUMENT));
    }
}
