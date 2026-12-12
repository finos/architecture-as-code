package org.finos.calm.store.util;

import org.dizitart.no2.collection.Document;
import org.dizitart.no2.collection.DocumentCursor;
import org.dizitart.no2.collection.NitriteCollection;
import org.dizitart.no2.exceptions.NitriteException;
import org.dizitart.no2.filters.Filter;
import org.finos.calm.domain.exception.StorageWriteException;
import org.finos.calm.domain.metadata.ArchiveStatus;
import org.finos.calm.domain.metadata.ItemMetadata;
import org.finos.calm.domain.metadata.MetadataPatch;
import org.finos.calm.store.PageRequest;
import org.finos.calm.testutil.TestMaps;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.util.List;
import java.util.Map;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class TestNitriteVersionMetadataShould {

    private static final String NAMESPACE = "finos";
    private static final int RESOURCE_ID = 42;
    private static final String ID_FIELD = "architectureId";
    private static final WriteStamp STAMP = new WriteStamp("2026-12-01T10:00:00.000Z", "alice");
    private static final String EARLIER = "2026-11-01T10:00:00.000Z";

    private NitriteCollection headerCollection;
    private NitriteCollection versionCollection;
    private NitriteVersionDocumentStore store;

    @BeforeEach
    void setup() {
        headerCollection = mock(NitriteCollection.class);
        versionCollection = mock(NitriteCollection.class);
        store = new NitriteVersionDocumentStore(headerCollection, versionCollection, ID_FIELD, "Architecture", () -> STAMP);
    }

    private void stubFind(NitriteCollection collection, List<Document> documents) {
        DocumentCursor cursor = mock(DocumentCursor.class);
        when(collection.find(any(Filter.class))).thenReturn(cursor);
        when(cursor.firstOrNull()).thenReturn(documents.isEmpty() ? null : documents.get(0));
        when(cursor.iterator()).thenAnswer(invocation -> documents.iterator());
        when(cursor.size()).thenReturn((long) documents.size());
    }

    private static MetadataPatch patch(Object... keysAndValues) {
        return MetadataPatch.parse(TestMaps.of(keysAndValues));
    }

    private static Document archivedMetadata(String time, String by) {
        return Document.createDocument().put("status", "ARCHIVED")
                .put("calm", Document.createDocument().put("archivedDateTime", time).put("archivedBy", by));
    }

    private static Document withMetadata(Document metadata) {
        return Document.createDocument().put(ID_FIELD, RESOURCE_ID).put("version", "1.0.0")
                .put("updateDateTime", "unchanged").put("metadata", metadata);
    }

    private Document updated(NitriteCollection collection) {
        ArgumentCaptor<Document> document = ArgumentCaptor.forClass(Document.class);
        verify(collection, atLeastOnce()).update(any(Filter.class), document.capture());
        return document.getValue();
    }

    @Test
    void give_no_header_metadata_for_a_missing_document() {
        stubFind(headerCollection, List.of());

        assertThat(store.getHeaderMetadata(NAMESPACE, RESOURCE_ID), is(nullValue()));
    }

    @Test
    void read_the_stored_metadata_of_a_document_with_nested_user_data() {
        Document user = Document.createDocument().put("owner", "team")
                .put("nested", Document.createDocument().put("n", 1))
                .put("list", List.of(Document.createDocument().put("c", 2), "x"));
        stubFind(headerCollection, List.of(withMetadata(archivedMetadata(STAMP.dateTime(), "bob").put("user", user))));

        ItemMetadata metadata = store.getHeaderMetadata(NAMESPACE, RESOURCE_ID);

        assertThat(metadata.status(), is(ArchiveStatus.ARCHIVED));
        assertThat(metadata.archivedDateTime(), is(STAMP.dateTime()));
        assertThat(metadata.archivedBy(), is("bob"));
        assertThat(metadata.user(), is(Map.of("owner", "team", "nested", Map.of("n", 1),
                "list", List.of(Map.of("c", 2), "x"))));
    }

    @Test
    void read_a_document_with_no_metadata_as_active() {
        stubFind(headerCollection, List.of(Document.createDocument().put(ID_FIELD, RESOURCE_ID)));

        ItemMetadata metadata = store.getHeaderMetadata(NAMESPACE, RESOURCE_ID);

        assertThat(metadata.status(), is(ArchiveStatus.ACTIVE));
        assertThat(metadata.user(), is(Map.of()));
    }

    @Test
    void give_no_version_metadata_for_a_missing_version() {
        stubFind(versionCollection, List.of());

        assertThat(store.getVersionMetadata(NAMESPACE, RESOURCE_ID, "1.0.0"), is(nullValue()));
    }

    @Test
    void show_the_document_archive_on_a_version_that_is_not_archived_itself() {
        stubFind(versionCollection, List.of(withMetadata(Document.createDocument())));
        stubFind(headerCollection, List.of(withMetadata(archivedMetadata(EARLIER, "carol"))));

        ItemMetadata metadata = store.getVersionMetadata(NAMESPACE, RESOURCE_ID, "1.0.0");

        assertThat(metadata.status(), is(ArchiveStatus.ACTIVE));
        assertThat(metadata.archivedDateTime(), is(EARLIER));
        assertThat(metadata.archivedVia(), is(ItemMetadata.VIA_DOCUMENT));
    }

    @Test
    void read_a_version_whose_document_is_missing() {
        stubFind(versionCollection, List.of(withMetadata(archivedMetadata(STAMP.dateTime(), "bob"))));
        stubFind(headerCollection, List.of());

        assertThat(store.getVersionMetadata(NAMESPACE, RESOURCE_ID, "1.0.0").archivedVia(),
                is(ItemMetadata.VIA_VERSION));
    }

    @Test
    void archive_a_document_and_record_the_time_and_user_without_touching_the_update_stamp() {
        stubFind(headerCollection, List.of(withMetadata(Document.createDocument())));

        assertThat(store.patchHeaderMetadata(NAMESPACE, RESOURCE_ID, patch("status", "ARCHIVED")), is(true));

        Document stored = updated(headerCollection);
        Document metadata = stored.get("metadata", Document.class);
        assertThat(metadata.get("status", String.class), is("ARCHIVED"));
        assertThat(metadata.get("calm", Document.class).get("archivedDateTime", String.class), is(STAMP.dateTime()));
        assertThat(metadata.get("calm", Document.class).get("archivedBy", String.class), is("alice"));
        assertThat(stored.get("updateDateTime", String.class), is("unchanged"));
    }

    @Test
    void archive_a_document_that_has_no_metadata_field() {
        stubFind(headerCollection, List.of(Document.createDocument().put(ID_FIELD, RESOURCE_ID)));

        store.patchHeaderMetadata(NAMESPACE, RESOURCE_ID, patch("status", "ARCHIVED"));

        assertThat(updated(headerCollection).get("metadata", Document.class).get("status", String.class), is("ARCHIVED"));
    }

    @Test
    void unarchive_by_removing_the_status_and_the_archive_fields() {
        stubFind(headerCollection, List.of(withMetadata(archivedMetadata(EARLIER, "bob"))));

        store.patchHeaderMetadata(NAMESPACE, RESOURCE_ID, patch("status", null));

        Document metadata = updated(headerCollection).get("metadata", Document.class);
        assertThat(metadata.get("status"), is(nullValue()));
        assertThat(metadata.get("calm", Document.class).get("archivedDateTime"), is(nullValue()));
        assertThat(metadata.get("calm", Document.class).get("archivedBy"), is(nullValue()));
    }

    @Test
    void store_user_data_as_nested_documents_and_remove_it() {
        stubFind(headerCollection, List.of(withMetadata(Document.createDocument())));
        Map<String, Object> user = Map.of("a", Map.of("b", 1), "list", List.of(Map.of("c", 2)));

        store.patchHeaderMetadata(NAMESPACE, RESOURCE_ID, patch("user", user));

        Document stored = updated(headerCollection).get("metadata", Document.class).get("user", Document.class);
        assertThat(stored.get("a", Document.class).get("b", Integer.class), is(1));
        assertThat(((List<?>) stored.get("list")).get(0) instanceof Document, is(true));
    }

    @Test
    void remove_the_user_data_when_the_merge_leaves_none() {
        stubFind(headerCollection, List.of(withMetadata(Document.createDocument()
                .put("user", Document.createDocument().put("old", 1)))));

        store.patchHeaderMetadata(NAMESPACE, RESOURCE_ID, patch("user", null));

        Document last = updated(headerCollection);
        assertThat(last.get("metadata", Document.class).get("user"), is(nullValue()));
        // The user data is cleared by its own update first, because Nitrite merges nested documents.
        ArgumentCaptor<Document> all = ArgumentCaptor.forClass(Document.class);
        verify(headerCollection, times(2)).update(any(Filter.class), all.capture());
        assertThat(all.getAllValues().get(0).get("metadata", Document.class).get("user"), is(nullValue()));
    }

    @Test
    void patch_nothing_for_a_missing_document() {
        stubFind(headerCollection, List.of());

        assertThat(store.patchHeaderMetadata(NAMESPACE, RESOURCE_ID, patch("status", "ARCHIVED")), is(false));
        verify(headerCollection, never()).update(any(Filter.class), any(Document.class));
    }

    @Test
    void patch_a_version_in_the_version_collection() {
        stubFind(versionCollection, List.of(withMetadata(Document.createDocument())));

        assertThat(store.patchVersionMetadata(NAMESPACE, RESOURCE_ID, "1-0-0", patch("status", "ARCHIVED")), is(true));

        assertThat(updated(versionCollection).get("metadata", Document.class).get("status", String.class), is("ARCHIVED"));
        verify(headerCollection, never()).update(any(Filter.class), any(Document.class));
    }

    @Test
    void translate_a_storage_failure() {
        stubFind(headerCollection, List.of(withMetadata(Document.createDocument())));
        when(headerCollection.update(any(Filter.class), any(Document.class))).thenThrow(new NitriteException("boom"));

        assertThrows(StorageWriteException.class,
                () -> store.patchHeaderMetadata(NAMESPACE, RESOURCE_ID, patch("status", "ARCHIVED")));
    }

    @Test
    void list_versions_without_the_archived_ones_unless_asked() {
        stubFind(headerCollection, List.of(withMetadata(Document.createDocument())));
        stubFind(versionCollection, List.of(
                Document.createDocument().put("version", "1.0.0"),
                Document.createDocument().put("version", "2.0.0").put("metadata", archivedMetadata(EARLIER, "bob"))));

        assertThat(store.listVersions(NAMESPACE, RESOURCE_ID, false), is(List.of("1.0.0")));
        assertThat(store.listVersions(NAMESPACE, RESOURCE_ID, true), is(List.of("1.0.0", "2.0.0")));
        assertThat(store.listVersions(NAMESPACE, RESOURCE_ID), is(List.of("1.0.0", "2.0.0")));
    }

    @Test
    void list_no_versions_of_an_archived_document_unless_asked() {
        stubFind(headerCollection, List.of(withMetadata(archivedMetadata(EARLIER, "bob"))));
        stubFind(versionCollection, List.of(Document.createDocument().put("version", "1.0.0")));

        assertThat(store.listVersions(NAMESPACE, RESOURCE_ID, false), is(empty()));
        assertThat(store.listVersions(NAMESPACE, RESOURCE_ID, true), is(List.of("1.0.0")));
    }

    @Test
    void list_the_versions_of_a_resource_whose_document_is_missing() {
        stubFind(headerCollection, List.of());
        stubFind(versionCollection, List.of(Document.createDocument().put("version", "1.0.0")));

        assertThat(store.listVersions(NAMESPACE, RESOURCE_ID, false), is(List.of("1.0.0")));
    }

    @Test
    void count_and_list_documents_without_the_archived_ones_unless_asked() {
        stubFind(headerCollection, List.of(
                Document.createDocument().put(ID_FIELD, 1).put("name", "Active"),
                Document.createDocument().put(ID_FIELD, 2).put("name", "Archived")
                        .put("metadata", archivedMetadata(EARLIER, "bob"))));

        assertThat(store.countHeaders(NAMESPACE, false), is(1));
        assertThat(store.countHeaders(NAMESPACE, true), is(2));
        assertThat(store.countHeaders(NAMESPACE), is(2));
        assertThat(store.listSummariesPaged(NAMESPACE, new PageRequest(null, null), false).size(), is(1));
        assertThat(store.listSummariesPaged(NAMESPACE, new PageRequest(null, null), true).size(), is(2));
    }

    @Test
    void give_the_ids_of_the_archived_documents_of_a_namespace() {
        stubFind(headerCollection, List.of(
                Document.createDocument().put(ID_FIELD, 1),
                Document.createDocument().put(ID_FIELD, 2).put("metadata", archivedMetadata(EARLIER, "bob")),
                Document.createDocument().put("name", "no id").put("metadata", archivedMetadata(EARLIER, "bob"))));

        assertThat(store.archivedHeaderIds(NAMESPACE), is(java.util.Set.of(2)));
    }
}
