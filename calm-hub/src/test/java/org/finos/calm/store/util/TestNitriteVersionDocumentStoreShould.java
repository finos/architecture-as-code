package org.finos.calm.store.util;

import org.dizitart.no2.collection.Document;
import org.dizitart.no2.collection.DocumentCursor;
import org.dizitart.no2.collection.NitriteCollection;
import org.dizitart.no2.exceptions.NitriteException;
import org.dizitart.no2.filters.Filter;
import org.finos.calm.domain.WriteStamps;
import org.finos.calm.domain.namespaces.NamespaceResourceSummary;
import org.finos.calm.store.PageRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.util.List;
import org.finos.calm.domain.exception.StorageWriteException;
import org.finos.calm.store.util.FixedWriteStamper;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class TestNitriteVersionDocumentStoreShould {

    private static final String NAMESPACE = "finos";
    private static final int RESOURCE_ID = 42;
    private static final String ID_FIELD = "architectureId";
    private static final String LABEL = "Architecture";
    private static final String CONTENT = "{\"title\":\"My Architecture\"}";
    private static final WriteStamp STAMP = new WriteStamp("2026-11-30T10:15:30.123Z", "alice");

    private NitriteCollection headerCollection;
    private NitriteCollection versionCollection;
    private NitriteVersionDocumentStore store;

    @BeforeEach
    void setup() {
        headerCollection = mock(NitriteCollection.class);
        versionCollection = mock(NitriteCollection.class);
        store = new NitriteVersionDocumentStore(headerCollection, versionCollection, ID_FIELD, LABEL, () -> STAMP);
    }

    /** Stubs find(...) to return a cursor over the given documents. */
    private void stubFind(NitriteCollection collection, List<Document> documents) {
        DocumentCursor cursor = mock(DocumentCursor.class);
        when(collection.find(any(Filter.class))).thenReturn(cursor);
        when(cursor.firstOrNull()).thenReturn(documents.isEmpty() ? null : documents.get(0));
        when(cursor.iterator()).thenAnswer(invocation -> documents.iterator());
        when(cursor.size()).thenReturn((long) documents.size());
        when(collection.find()).thenReturn(cursor);
    }

    private static Document header(Integer id, String name, String description, Integer versionCount) {
        Document header = Document.createDocument().put(ID_FIELD, id);
        if (name != null) header.put("name", name);
        if (description != null) header.put("description", description);
        if (versionCount != null) header.put("versionCount", versionCount);
        return header;
    }

    private static Document versionDocument(String version) {
        return Document.createDocument().put("version", version);
    }

    private static void assertCreatedStamp(Document document) {
        assertThat(document.get("creationDateTime", String.class), is(STAMP.dateTime()));
        assertThat(document.get("createdBy", String.class), is(STAMP.by()));
        assertThat(document.get("updateDateTime", String.class), is(STAMP.dateTime()));
        assertThat(document.get("updatedBy", String.class), is(STAMP.by()));
    }

    private static void assertUpdatedStamp(Document document) {
        assertThat(document.get("updateDateTime", String.class), is(STAMP.dateTime()));
        assertThat(document.get("updatedBy", String.class), is(STAMP.by()));
    }

    // --- headerExists ---

    @Test
    void report_a_resource_exists_when_its_header_is_present() {
        stubFind(headerCollection, List.of(header(RESOURCE_ID, "name", "description", 1)));

        assertThat(store.headerExists(NAMESPACE, RESOURCE_ID), is(true));
    }

    @Test
    void report_a_resource_does_not_exist_when_no_header_is_present() {
        stubFind(headerCollection, List.of());

        assertThat(store.headerExists(NAMESPACE, RESOURCE_ID), is(false));
    }

    // --- createHeader ---

    @Test
    void create_a_header_with_extra_fields_when_it_is_unique() {
        boolean created = store.createHeaderIfUnique(NAMESPACE, RESOURCE_ID, "My ADR", null, java.util.Map.of("slug", "my-adr"));

        ArgumentCaptor<Document> captor = ArgumentCaptor.forClass(Document.class);
        verify(headerCollection).insert(captor.capture());
        assertThat(created, is(true));
        assertThat(captor.getValue().get("slug", String.class), is("my-adr"));
    }

    @Test
    void report_a_header_a_unique_index_refuses() {
        when(headerCollection.insert(any(Document.class)))
                .thenThrow(new org.dizitart.no2.exceptions.UniqueConstraintException("duplicate"));

        assertThat(store.createHeaderIfUnique(NAMESPACE, RESOURCE_ID, "My ADR", null, java.util.Map.of("slug", "a")),
                is(false));
    }

    @Test
    void create_a_header_with_a_zero_version_count_and_empty_metadata() {
        store.createHeader(NAMESPACE, RESOURCE_ID, "My Architecture", "A description");

        ArgumentCaptor<Document> captor = ArgumentCaptor.forClass(Document.class);
        verify(headerCollection).insert(captor.capture());
        Document inserted = captor.getValue();
        assertThat(inserted.get("namespace", String.class), is(NAMESPACE));
        assertThat(inserted.get(ID_FIELD, Integer.class), is(RESOURCE_ID));
        assertThat(inserted.get("name", String.class), is("My Architecture"));
        assertThat(inserted.get("description", String.class), is("A description"));
        assertThat(inserted.get("versionCount", Integer.class), is(0));
        assertThat(inserted.get("metadata", Document.class), is(Document.createDocument()));
        assertCreatedStamp(inserted);
    }

    // --- deleteHeader ---

    @Test
    void delete_a_header_by_namespace_and_id() {
        store.deleteHeader(NAMESPACE, RESOURCE_ID);

        verify(headerCollection).remove(any(Filter.class));
    }

    @Test
    void swallow_a_failure_to_delete_a_header() {
        when(headerCollection.remove(any(Filter.class))).thenThrow(new NitriteException("store is closed"));

        // Matches the Mongo helper: the caller is already failing a create.
        assertDoesNotThrow(() -> store.deleteHeader(NAMESPACE, RESOURCE_ID));
    }

    // --- deleteResource ---

    @Test
    void delete_the_header_and_all_versions_of_a_resource() {
        Document header = header(RESOURCE_ID, "name", "description", 2);
        stubFind(headerCollection, List.of(header));
        stubFind(versionCollection, List.of(versionDocument("1.0.0"), versionDocument("2.0.0")));

        boolean deleted = store.deleteResource(NAMESPACE, RESOURCE_ID);

        assertThat(deleted, is(true));
        verify(versionCollection, times(2)).remove(any(Document.class));
        verify(headerCollection).remove(header);
    }

    @Test
    void report_false_when_deleting_a_resource_that_does_not_exist() {
        stubFind(headerCollection, List.of());

        assertThat(store.deleteResource(NAMESPACE, RESOURCE_ID), is(false));
        verify(headerCollection, never()).remove(any(Document.class));
        verifyNoInteractions(versionCollection);
    }

    // --- createVersion ---

    @Test
    void create_a_version_and_increment_the_header_count() {
        stubFind(versionCollection, List.of());
        stubFind(headerCollection, List.of(header(RESOURCE_ID, "name", "description", 1)));

        boolean created = store.createVersion(NAMESPACE, RESOURCE_ID, "1.0.0", CONTENT);

        assertThat(created, is(true));
        ArgumentCaptor<Document> captor = ArgumentCaptor.forClass(Document.class);
        verify(versionCollection).insert(captor.capture());
        assertThat(captor.getValue().get("version", String.class), is("1.0.0"));
        assertThat(captor.getValue().get("content", String.class), is(CONTENT));

        assertCreatedStamp(captor.getValue());

        ArgumentCaptor<Document> headerCaptor = ArgumentCaptor.forClass(Document.class);
        verify(headerCollection).update(any(Filter.class), headerCaptor.capture());
        assertThat(headerCaptor.getValue().get("versionCount", Integer.class), is(2));
        assertUpdatedStamp(headerCaptor.getValue());
    }

    @Test
    void report_a_version_already_exists_rather_than_overwriting_it() {
        // Nitrite has no unique index to reject this, so the check happens here — see the
        // class javadoc on why holding the write lock across check-then-insert is safe.
        stubFind(versionCollection, List.of(versionDocument("1.0.0")));

        boolean created = store.createVersion(NAMESPACE, RESOURCE_ID, "1.0.0", CONTENT);

        assertThat(created, is(false));
        verify(versionCollection, never()).insert(any(Document.class));
        verify(headerCollection, never()).update(any(Filter.class), any(Document.class));
    }

    @Test
    void store_a_dash_spelled_version_under_its_canonical_form() {
        stubFind(versionCollection, List.of());
        stubFind(headerCollection, List.of(header(RESOURCE_ID, "name", "description", 1)));

        // Both spellings are accepted by VERSION_REGEX. It matters more here than in the
        // Mongo helper: Nitrite has no unique index at all, so an uncanonicalised spelling
        // would sail past the check-then-insert and become a second document silently.
        store.createVersion(NAMESPACE, RESOURCE_ID, "1-0-0", CONTENT);

        ArgumentCaptor<Document> captor = ArgumentCaptor.forClass(Document.class);
        verify(versionCollection).insert(captor.capture());
        assertThat(captor.getValue().get("version", String.class), is("1.0.0"));
    }

    @Test
    void treat_a_missing_version_count_as_zero_when_incrementing() {
        stubFind(versionCollection, List.of());
        stubFind(headerCollection, List.of(header(RESOURCE_ID, "name", "description", null)));

        store.createVersion(NAMESPACE, RESOURCE_ID, "1.0.0", CONTENT);

        ArgumentCaptor<Document> captor = ArgumentCaptor.forClass(Document.class);
        verify(headerCollection).update(any(Filter.class), captor.capture());
        assertThat(captor.getValue().get("versionCount", Integer.class), is(1));
    }

    @Test
    void warn_but_still_succeed_when_a_version_has_no_header_to_count_it() {
        stubFind(versionCollection, List.of());
        stubFind(headerCollection, List.of());

        // The version content is already stored, so an orphaned count is not worth failing over.
        assertThat(store.createVersion(NAMESPACE, RESOURCE_ID, "1.0.0", CONTENT), is(true));
        verify(headerCollection, never()).update(any(Filter.class), any(Document.class));
    }

    @Test
    void still_succeed_when_the_count_update_itself_fails_after_creating_a_version() {
        stubFind(versionCollection, List.of());
        stubFind(headerCollection, List.of(header(RESOURCE_ID, "name", "description", 1)));
        when(headerCollection.update(any(Filter.class), any(Document.class)))
                .thenThrow(new NitriteException("store is closed"));

        // Matches the Mongo helper: the version is stored, so a failed count write must
        // not report failure for a write that succeeded (ADR 0003).
        assertThat(store.createVersion(NAMESPACE, RESOURCE_ID, "1.0.0", CONTENT), is(true));
        verify(versionCollection).insert(any(Document.class));
    }

    // --- createFirstVersion ---

    @Test
    void create_the_first_version_of_a_new_resource() {
        stubFind(versionCollection, List.of());
        stubFind(headerCollection, List.of(header(RESOURCE_ID, "name", "description", 0)));

        store.createFirstVersion(NAMESPACE, RESOURCE_ID, CONTENT);

        ArgumentCaptor<Document> captor = ArgumentCaptor.forClass(Document.class);
        verify(versionCollection).insert(captor.capture());
        assertThat(captor.getValue().get("version", String.class), is("1.0.0"));
        verify(headerCollection, never()).remove(any(Filter.class));
    }

    @Test
    void remove_the_header_again_when_the_first_version_write_fails() {
        stubFind(versionCollection, List.of());
        when(versionCollection.insert(any(Document.class))).thenThrow(new NitriteException("store is closed"));

        // Matches the Mongo helper: no endpoint can delete a header, so one stranded by a
        // failed first version write would stay visible with versionCount 0 forever.
        assertThrows(NitriteException.class,
                () -> store.createFirstVersion(NAMESPACE, RESOURCE_ID, CONTENT));

        verify(headerCollection).remove(any(Filter.class));
    }

    @Test
    void fail_rather_than_report_success_when_the_first_version_already_exists() {
        stubFind(versionCollection, List.of(versionDocument("1.0.0")));

        // For an id the counter has just issued this is a storage inconsistency rather than
        // a normal conflict, and reporting success would return 201 for unstored content.
        assertThrows(StorageWriteException.class,
                () -> store.createFirstVersion(NAMESPACE, RESOURCE_ID, CONTENT));

        verify(headerCollection).remove(any(Filter.class));
    }

    // --- upsertVersion ---

    @Test
    void remove_the_header_when_the_first_document_content_write_fails() {
        stubFind(versionCollection, List.of());
        NitriteException failure = new NitriteException("store is closed");
        when(versionCollection.insert(any(Document.class))).thenThrow(failure);

        assertThat(assertThrows(NitriteException.class, () -> store.createFirstVersion(
                NAMESPACE, RESOURCE_ID, "1.0.0", Document.createDocument().put("documentMarkdown", "body"))), is(failure));

        verify(headerCollection).remove(any(Filter.class));
    }

    @Test
    void remove_the_header_when_the_first_document_content_version_already_exists() {
        stubFind(versionCollection, List.of(versionDocument("1.0.0")));

        assertThrows(StorageWriteException.class, () -> store.createFirstVersion(
                NAMESPACE, RESOURCE_ID, "1.0.0", Document.createDocument().put("documentMarkdown", "body")));

        verify(headerCollection).remove(any(Filter.class));
        verify(versionCollection, never()).insert(any(Document.class));
    }

    @Test
    void insert_and_increment_when_upserting_a_version_that_does_not_exist() {
        stubFind(versionCollection, List.of());
        stubFind(headerCollection, List.of(header(RESOURCE_ID, "name", "description", 1)));

        store.upsertVersion(NAMESPACE, RESOURCE_ID, "2.0.0", CONTENT);

        ArgumentCaptor<Document> captor = ArgumentCaptor.forClass(Document.class);
        verify(versionCollection).insert(captor.capture());
        assertCreatedStamp(captor.getValue());
        ArgumentCaptor<Document> headerCaptor = ArgumentCaptor.forClass(Document.class);
        verify(headerCollection).update(any(Filter.class), headerCaptor.capture());
        assertThat(headerCaptor.getValue().get("versionCount", Integer.class), is(2));
        assertUpdatedStamp(headerCaptor.getValue());
    }

    @Test
    void store_the_canonical_form_when_an_upsert_inserts_a_dash_spelled_version() {
        stubFind(versionCollection, List.of());
        stubFind(headerCollection, List.of(header(RESOURCE_ID, "name", "description", 1)));

        store.upsertVersion(NAMESPACE, RESOURCE_ID, "2-0-0", CONTENT);

        ArgumentCaptor<Document> captor = ArgumentCaptor.forClass(Document.class);
        verify(versionCollection).insert(captor.capture());
        assertThat(captor.getValue().get("version", String.class), is("2.0.0"));
    }

    @Test
    void replace_content_but_preserve_metadata_when_upserting_an_existing_version() {
        Document existing = Document.createDocument()
                .put("version", "1.0.0")
                .put("content", "{\"old\":true}")
                .put("metadata", Document.createDocument().put("status", "ARCHIVED"));
        stubFind(versionCollection, List.of(existing));
        stubFind(headerCollection, List.of(header(RESOURCE_ID, "name", "description", 1)));

        store.upsertVersion(NAMESPACE, RESOURCE_ID, "1.0.0", CONTENT);

        ArgumentCaptor<Document> captor = ArgumentCaptor.forClass(Document.class);
        verify(versionCollection).update(any(Filter.class), captor.capture());
        Document written = captor.getValue();
        assertThat(written.get("content", String.class), is(CONTENT));
        // Overwriting wholesale would silently discard an archived marker.
        assertThat(written.get("metadata", Document.class).get("status", String.class), is("ARCHIVED"));
        verify(versionCollection, never()).insert(any(Document.class));
    }

    @Test
    void stamp_the_header_but_not_increment_the_count_when_an_upsert_replaces_an_existing_version() {
        stubFind(versionCollection, List.of(versionDocument("1.0.0")));
        stubFind(headerCollection, List.of(header(RESOURCE_ID, "name", "description", 1)));

        store.upsertVersion(NAMESPACE, RESOURCE_ID, "1.0.0", CONTENT);

        ArgumentCaptor<Document> captor = ArgumentCaptor.forClass(Document.class);
        verify(headerCollection).update(any(Filter.class), captor.capture());
        assertThat(captor.getValue().get("versionCount", Integer.class), is(1));
        assertUpdatedStamp(captor.getValue());
    }

    @Test
    void set_the_update_stamp_but_keep_the_creation_stamp_when_an_upsert_replaces_a_version() {
        Document existing = versionDocument("1.0.0")
                .put("creationDateTime", "2026-01-01T00:00:00.000Z")
                .put("createdBy", "bob");
        stubFind(versionCollection, List.of(existing));
        stubFind(headerCollection, List.of(header(RESOURCE_ID, "name", "description", 1)));

        store.upsertVersion(NAMESPACE, RESOURCE_ID, "1.0.0", CONTENT);

        ArgumentCaptor<Document> captor = ArgumentCaptor.forClass(Document.class);
        verify(versionCollection).update(any(Filter.class), captor.capture());
        assertThat(captor.getValue().get("creationDateTime", String.class), is("2026-01-01T00:00:00.000Z"));
        assertThat(captor.getValue().get("createdBy", String.class), is("bob"));
        assertUpdatedStamp(captor.getValue());
    }

    // --- updateHeaderDetails ---

    @Test
    void overwrite_the_headers_name_and_description() {
        stubFind(headerCollection, List.of(header(RESOURCE_ID, "Old name", "Old description", 2)));

        store.updateHeaderDetails(NAMESPACE, RESOURCE_ID, "Renamed", "A new description");

        ArgumentCaptor<Document> captor = ArgumentCaptor.forClass(Document.class);
        verify(headerCollection).update(any(Filter.class), captor.capture());
        assertThat(captor.getValue().get("name", String.class), is("Renamed"));
        assertThat(captor.getValue().get("description", String.class), is("A new description"));
        // The count must survive a rename — it lives on the same document.
        assertThat(captor.getValue().get("versionCount", Integer.class), is(2));
        assertUpdatedStamp(captor.getValue());
    }

    @Test
    void let_a_null_name_overwrite_a_stored_one() {
        stubFind(headerCollection, List.of(header(RESOURCE_ID, "Old name", "Old description", 1)));

        // Faithful to the old shape: a version write carrying no name wipes the display
        // name. Known bug, preserved deliberately rather than fixed during a port.
        store.updateHeaderDetails(NAMESPACE, RESOURCE_ID, null, null);

        ArgumentCaptor<Document> captor = ArgumentCaptor.forClass(Document.class);
        verify(headerCollection).update(any(Filter.class), captor.capture());
        assertThat(captor.getValue().get("name", String.class), is(nullValue()));
    }

    @Test
    void warn_rather_than_throw_when_there_is_no_header_to_update_details_on() {
        stubFind(headerCollection, List.of());

        store.updateHeaderDetails(NAMESPACE, RESOURCE_ID, "Renamed", "d");

        verify(headerCollection, never()).update(any(Filter.class), any(Document.class));
    }

    // --- updatePresentHeaderDetails ---

    @Test
    void update_only_the_header_details_that_are_present() {
        stubFind(headerCollection, List.of(header(RESOURCE_ID, "Old name", "Old description", 2)));

        store.updatePresentHeaderDetails(NAMESPACE, RESOURCE_ID, "Renamed", "   ");

        ArgumentCaptor<Document> captor = ArgumentCaptor.forClass(Document.class);
        verify(headerCollection).update(any(Filter.class), captor.capture());
        assertThat(captor.getValue().get("name", String.class), is("Renamed"));
        // A blank description leaves the stored one alone.
        assertThat(captor.getValue().get("description", String.class), is("Old description"));
        assertUpdatedStamp(captor.getValue());
    }

    @Test
    void write_nothing_when_no_header_details_are_present() {
        store.updatePresentHeaderDetails(NAMESPACE, RESOURCE_ID, null, "");

        verify(headerCollection, never()).update(any(Filter.class), any(Document.class));
    }

    @Test
    void warn_rather_than_throw_when_there_is_no_header_to_update_present_details_on() {
        stubFind(headerCollection, List.of());

        store.updatePresentHeaderDetails(NAMESPACE, RESOURCE_ID, "Renamed", "d");

        verify(headerCollection, never()).update(any(Filter.class), any(Document.class));
    }

    // --- getVersion ---

    @Test
    void return_the_content_of_a_stored_version() {
        stubFind(versionCollection, List.of(versionDocument("1.0.0").put("content", CONTENT)));

        assertThat(store.getVersion(NAMESPACE, RESOURCE_ID, "1.0.0"), is(CONTENT));
    }

    @Test
    void return_null_when_a_version_is_not_stored() {
        stubFind(versionCollection, List.of());

        assertThat(store.getVersion(NAMESPACE, RESOURCE_ID, "9.9.9"), is(nullValue()));
    }

    @Test
    void treat_content_that_is_not_a_string_as_a_version_that_cannot_be_read() {
        // Nitrite's typed accessor casts rather than returning null, so a document whose
        // content is not a String would throw out of the store and surface as a 500. The
        // per-type stores guarded this with instanceof and returned not-found, giving a
        // 404; reachable from a hand-repaired database or odd pre-migration data.
        stubFind(versionCollection, List.of(versionDocument("1.0.0").put("content", 42)));

        assertThat(store.getVersion(NAMESPACE, RESOURCE_ID, "1.0.0"), is(nullValue()));
    }

    // --- listVersions ---

    @Test
    void list_versions_in_semantic_order_rather_than_stored_order() {
        stubFind(versionCollection, List.of(
                versionDocument("1.10.0"), versionDocument("1.9.0"), versionDocument("1.0.0")));

        assertThat(store.listVersions(NAMESPACE, RESOURCE_ID), contains("1.0.0", "1.9.0", "1.10.0"));
    }

    @Test
    void return_no_versions_for_a_resource_that_has_none() {
        stubFind(versionCollection, List.of());

        // Empty means "no versions", never "no such resource" — that's headerExists' job.
        assertThat(store.listVersions(NAMESPACE, RESOURCE_ID), is(empty()));
    }

    // --- getLatestVersion / getLatestVersionContent ---

    @Test
    void resolve_the_latest_version_by_the_stores_own_ordering() {
        stubFind(versionCollection, List.of(versionDocument("1.10.0"), versionDocument("1.9.0")));

        assertThat(store.getLatestVersion(NAMESPACE, RESOURCE_ID), is("1.10.0"));
    }

    @Test
    void store_a_numeric_revision_verbatim_rather_than_canonicalising_it() {
        NitriteVersionDocumentStore numericStore = new NitriteVersionDocumentStore(
                headerCollection, versionCollection, ID_FIELD, LABEL, VersionScheme.NUMERIC, () -> STAMP);
        stubFind(versionCollection, List.of());
        stubFind(headerCollection, List.of(header(RESOURCE_ID, "name", "description", 0)));

        // See the Mongo twin: "100" is an accepted spelling of 1.0.0, so canonicalising ADR
        // revisions rewrites revision 100 and makes it sort below 99.
        numericStore.createVersion(NAMESPACE, RESOURCE_ID, "100", CONTENT);

        ArgumentCaptor<Document> captor = ArgumentCaptor.forClass(Document.class);
        verify(versionCollection).insert(captor.capture());
        assertThat(captor.getValue().get("version", String.class), is("100"));
    }

    @Test
    void resolve_the_latest_version_numerically_when_told_to() {
        NitriteVersionDocumentStore numericStore = new NitriteVersionDocumentStore(
                headerCollection, versionCollection, ID_FIELD, LABEL, VersionScheme.NUMERIC, () -> STAMP);
        stubFind(versionCollection, List.of(versionDocument("2"), versionDocument("10")));

        assertThat(numericStore.getLatestVersion(NAMESPACE, RESOURCE_ID), is("10"));
    }

    @Test
    void rank_a_numeric_revision_above_a_smaller_one_that_is_three_digits() {
        NitriteVersionDocumentStore numericStore = new NitriteVersionDocumentStore(
                headerCollection, versionCollection, ID_FIELD, LABEL, VersionScheme.NUMERIC, () -> STAMP);
        stubFind(versionCollection, List.of(versionDocument("99"), versionDocument("100")));

        // The 2-to-3 digit boundary specifically, not the 1-to-2 boundary the test above
        // covers. "100" is an accepted spelling of 1.0.0 under VERSION_REGEX, so a store
        // that canonicalises would rewrite it and rank it BELOW "99" — every latest-revision
        // read would then serve revision 99 while 100 existed. Revisions 1-99 are unaffected,
        // which is why "10" over "2" passes either way and cannot catch this. Confirmed to
        // fail against a SEMANTIC-scheme store before being kept.
        assertThat(numericStore.getLatestVersion(NAMESPACE, RESOURCE_ID), is("100"));
    }

    @Test
    void return_no_latest_version_for_a_resource_with_none() {
        stubFind(versionCollection, List.of());

        assertThat(store.getLatestVersion(NAMESPACE, RESOURCE_ID), is(nullValue()));
    }

    @Test
    void return_the_content_of_the_latest_version() {
        stubFind(versionCollection, List.of(versionDocument("2.0.0").put("content", CONTENT)));

        assertThat(store.getLatestVersionContent(NAMESPACE, RESOURCE_ID), is(CONTENT));
    }

    @Test
    void return_no_latest_content_for_a_resource_with_no_versions() {
        stubFind(versionCollection, List.of());

        assertThat(store.getLatestVersionContent(NAMESPACE, RESOURCE_ID), is(nullValue()));
    }

    // --- countHeaders ---

    @Test
    void count_headers_without_reading_any_version_documents() {
        stubFind(headerCollection, List.of(header(1, "First", "d", 1), header(2, "Second", "d", 0)));

        assertThat(store.countHeaders(NAMESPACE), is(2));
        verifyNoInteractions(versionCollection);
    }

    // --- listSummariesPaged ---

    @Test
    void list_summaries_for_a_namespace_ordered_by_id() {
        stubFind(headerCollection, List.of(
                header(2, "Second", "Second description", 0),
                header(1, "First", "First description", 2)));

        assertThat(store.listSummariesPaged(NAMESPACE, PageRequest.UNPAGED), contains(
                new NamespaceResourceSummary("First", "First description", 1, 2),
                new NamespaceResourceSummary("Second", "Second description", 2, 0)));
    }

    @Test
    void order_the_ids_as_numbers_so_that_ten_follows_nine() {
        stubFind(headerCollection, List.of(
                header(100, "Hundred", "d", 1),
                header(10, "Ten", "d", 1),
                header(9, "Nine", "d", 1),
                header(8, "Eight", "d", 1)));

        assertThat(store.listSummariesPaged(NAMESPACE, PageRequest.UNPAGED).stream()
                .map(NamespaceResourceSummary::getId).toList(), is(List.of("8", "9", "10", "100")));
    }

    @Test
    void apply_the_paging_window_in_memory() {
        // Nitrite has no server-side skip/limit, so the window is applied after materialising.
        stubFind(headerCollection, List.of(
                header(1, "First", "d", 1),
                header(2, "Second", "d", 1),
                header(3, "Third", "d", 1)));

        assertThat(store.listSummariesPaged(NAMESPACE, new PageRequest(1, 1)),
                contains(new NamespaceResourceSummary("Second", "d", 2, 1)));
    }

    @Test
    void return_every_summary_after_an_offset_when_there_is_no_limit() {
        stubFind(headerCollection, List.of(
                header(1, "First", "d", 1),
                header(2, "Second", "d", 1),
                header(3, "Third", "d", 1)));

        assertThat(store.listSummariesPaged(NAMESPACE, new PageRequest(null, 1)), contains(
                new NamespaceResourceSummary("Second", "d", 2, 1),
                new NamespaceResourceSummary("Third", "d", 3, 1)));
    }

    @Test
    void give_a_summary_the_stamps_of_its_header_and_none_to_an_old_header() {
        stubFind(headerCollection, List.of(
                header(1, "Stamped", "d", 1).put("creationDateTime", "2026-11-30T10:15:30.123Z")
                        .put("createdBy", "alice").put("updateDateTime", "2026-11-30T11:15:30.123Z")
                        .put("updatedBy", "bob"),
                header(2, "Old", "d", 1)));

        List<NamespaceResourceSummary> summaries = store.listSummariesPaged(NAMESPACE, PageRequest.UNPAGED);

        assertThat(summaries.get(0).getStamps(), is(new WriteStamps(
                "2026-11-30T10:15:30.123Z", "alice", "2026-11-30T11:15:30.123Z", "bob")));
        assertThat(summaries.get(1).getStamps(), is(nullValue()));
    }

    @Test
    void fall_back_to_a_generated_name_and_blank_description_when_a_header_has_neither() {
        // Headers migrated from the old shape can lack both, which must not produce nulls.
        stubFind(headerCollection, List.of(header(7, null, null, null)));

        assertThat(store.listSummariesPaged(NAMESPACE, PageRequest.UNPAGED),
                contains(new NamespaceResourceSummary("Architecture 7", "", 7, 0)));
    }

    @Test
    void sort_headers_that_have_no_id_first_rather_than_failing_the_listing() {
        // Comparing ids with Integer.compare unboxes, so a single id-less header would NPE
        // the whole namespace listing into a 500. Nulls sort first to match Mongo, whose
        // database-side ascending sort ranks BSON Null below every number — otherwise the
        // same malformed row lands on a different page depending on the backend.
        stubFind(headerCollection, List.of(
                header(1, "First", "d", 1),
                header(null, "No id", "d", 0)));

        assertThat(store.listSummariesPaged(NAMESPACE, PageRequest.UNPAGED), contains(
                new NamespaceResourceSummary("No id", "d", (Integer) null, 0),
                new NamespaceResourceSummary("First", "d", 1, 1)));
    }

    // --- deleteVersion ---

    @Test
    void delete_one_version_and_leave_the_others() {
        // The mock's find(...) is stubbed against any Filter, so it returns exactly the
        // one document set up here regardless of which version filter deleteVersion builds
        // — matching how the rest of this file stubs a single lookup-then-act call. That
        // alone can't prove selectivity, so the captured Filter's rendered content is
        // asserted too: Filter's toString includes each field/value pair it was built
        // from, so a filter that dropped the version constraint (e.g. fell back to
        // matching on namespace/id alone) would not mention "1.1.0-SNAPSHOT" here.
        Document versionToDelete = versionDocument("1.1.0-SNAPSHOT");
        stubFind(versionCollection, List.of(versionToDelete));
        stubFind(headerCollection, List.of(header(RESOURCE_ID, "Test", "desc", 2)));

        assertThat(store.deleteVersion(NAMESPACE, RESOURCE_ID, "1.1.0-SNAPSHOT"), is(true));

        verify(versionCollection).remove(versionToDelete);
        ArgumentCaptor<Filter> filterCaptor = ArgumentCaptor.forClass(Filter.class);
        verify(versionCollection).find(filterCaptor.capture());
        assertThat(filterCaptor.getValue().toString(), containsString("version == 1.1.0-SNAPSHOT"));
    }

    @Test
    void report_that_it_removed_nothing_when_the_version_is_absent() {
        stubFind(versionCollection, List.of());

        assertThat(store.deleteVersion(NAMESPACE, RESOURCE_ID, "9.9.9-SNAPSHOT"), is(false));

        verify(versionCollection, never()).remove(any(Document.class));
        verify(headerCollection, never()).update(any(Filter.class), any(Document.class));
    }

    @Test
    void decrement_the_version_count_when_it_deleted_a_version() {
        // createVersion and upsertVersion both increment. Without the matching decrement the
        // header's versionCount drifts permanently high and disagrees with the version list.
        stubFind(versionCollection, List.of(versionDocument("1.0.0-SNAPSHOT")));
        stubFind(headerCollection, List.of(header(RESOURCE_ID, "Test", "desc", 1)));

        store.deleteVersion(NAMESPACE, RESOURCE_ID, "1.0.0-SNAPSHOT");

        ArgumentCaptor<Document> captor = ArgumentCaptor.forClass(Document.class);
        verify(headerCollection).update(any(Filter.class), captor.capture());
        assertThat(captor.getValue().get("versionCount", Integer.class), is(0));
    }

    @Test
    void not_decrement_the_version_count_when_nothing_was_deleted() {
        stubFind(versionCollection, List.of());

        store.deleteVersion(NAMESPACE, RESOURCE_ID, "1.0.0-SNAPSHOT");

        verify(headerCollection, never()).update(any(Filter.class), any(Document.class));
    }

    @Test
    void find_the_version_under_any_accepted_spelling() {
        // Canonicalisation happens on the way in, so a delete must canonicalise too or it
        // silently removes nothing. The mock's find(...) matches any Filter and returns the
        // stubbed document regardless, so the return value alone can't prove canonicalisation
        // happened — the captured Filter's rendered content must show the canonical
        // "1.0.0-SNAPSHOT", not the "100-SNAPSHOT" spelling that was passed in.
        stubFind(versionCollection, List.of(versionDocument("1.0.0-SNAPSHOT")));
        stubFind(headerCollection, List.of(header(RESOURCE_ID, "Test", "desc", 1)));

        assertThat(store.deleteVersion(NAMESPACE, RESOURCE_ID, "100-SNAPSHOT"), is(true));

        ArgumentCaptor<Filter> filterCaptor = ArgumentCaptor.forClass(Filter.class);
        verify(versionCollection).find(filterCaptor.capture());
        assertThat(filterCaptor.getValue().toString(), containsString("version == 1.0.0-SNAPSHOT"));
    }
}
