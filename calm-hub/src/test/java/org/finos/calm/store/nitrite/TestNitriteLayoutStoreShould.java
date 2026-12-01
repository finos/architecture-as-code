package org.finos.calm.store.nitrite;

import org.bson.json.JsonParseException;
import org.dizitart.no2.Nitrite;
import org.dizitart.no2.collection.Document;
import org.dizitart.no2.collection.DocumentCursor;
import org.dizitart.no2.collection.NitriteCollection;
import org.dizitart.no2.filters.Filter;
import org.finos.calm.domain.exception.ArchitectureNotFoundException;
import org.finos.calm.domain.exception.NamespaceNotFoundException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.Iterator;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.doCallRealMethod;
import static org.mockito.ArgumentMatchers.anyString;

@ExtendWith(MockitoExtension.class)
class TestNitriteLayoutStoreShould {

    @Mock
    private Nitrite db;

    @Mock
    private NitriteCollection layoutCollection;

    @Mock
    private NitriteCollection architectureHeaderCollection;

    @Mock
    private NitriteNamespaceStore namespaceStore;

    @Mock
    private DocumentCursor cursor;

    @Mock
    private DocumentCursor headerCursor;

    private NitriteLayoutStore layoutStore;

    private static final String LAYOUT_JSON = "{\"for\": \"/api/calm/namespaces/finos/architectures/5\", \"pins\": []}";

    @BeforeEach
    void setUp() throws NamespaceNotFoundException {
        doCallRealMethod().when(namespaceStore).requireNamespace(anyString());
        when(db.getCollection("layouts")).thenReturn(layoutCollection);
        when(db.getCollection("architectures")).thenReturn(architectureHeaderCollection);
        layoutStore = new NitriteLayoutStore(db, namespaceStore);
    }

    /** Stubs the architecture-header existence check {@code upsertLayout} runs before writing. */
    private void stubArchitectureHeaderExists() {
        when(architectureHeaderCollection.find(any(Filter.class))).thenReturn(headerCursor);
        when(headerCursor.firstOrNull()).thenReturn(Document.createDocument("architectureId", 5));
    }

    // ---- getLayout ----

    @Test
    void return_layout_when_document_exists() throws NamespaceNotFoundException {
        String namespace = "finos";
        when(namespaceStore.namespaceExists(namespace)).thenReturn(true);

        Document document = Document.createDocument("namespace", namespace)
                .put("architectureId", 5).put("layout", LAYOUT_JSON);

        when(layoutCollection.find(any(Filter.class))).thenReturn(cursor);
        when(cursor.firstOrNull()).thenReturn(document);

        Optional<String> result = layoutStore.getLayout(namespace, 5);

        assertTrue(result.isPresent());
        assertEquals(LAYOUT_JSON, result.get());
        verify(namespaceStore).namespaceExists(namespace);
    }

    @Test
    void return_empty_when_no_document_matches_architecture() throws NamespaceNotFoundException {
        String namespace = "finos";
        when(namespaceStore.namespaceExists(namespace)).thenReturn(true);
        when(layoutCollection.find(any(Filter.class))).thenReturn(cursor);
        when(cursor.firstOrNull()).thenReturn(null);

        assertFalse(layoutStore.getLayout(namespace, 5).isPresent());
    }

    @Test
    void throw_namespace_not_found_when_getting_layout_in_unknown_namespace() {
        String namespace = "unknown";
        when(namespaceStore.namespaceExists(namespace)).thenReturn(false);

        assertThrows(NamespaceNotFoundException.class, () -> layoutStore.getLayout(namespace, 5));
        verify(layoutCollection, never()).find(any(Filter.class));
    }

    // ---- upsertLayout ----

    @Test
    void insert_a_new_document_when_none_exists_for_this_architecture()
            throws NamespaceNotFoundException, ArchitectureNotFoundException {
        String namespace = "finos";
        when(namespaceStore.namespaceExists(namespace)).thenReturn(true);
        stubArchitectureHeaderExists();
        when(layoutCollection.find(any(Filter.class))).thenReturn(cursor);
        when(cursor.firstOrNull()).thenReturn(null);

        layoutStore.upsertLayout(namespace, 5, LAYOUT_JSON);

        ArgumentCaptor<Document> captor = ArgumentCaptor.forClass(Document.class);
        verify(layoutCollection).insert(captor.capture());
        Document inserted = captor.getValue();
        assertEquals(namespace, inserted.get("namespace"));
        assertEquals(5, inserted.get("architectureId"));
        assertEquals(LAYOUT_JSON, inserted.get("layout"));
    }

    @Test
    void insert_a_second_document_for_another_architecture_in_the_same_namespace()
            throws NamespaceNotFoundException, ArchitectureNotFoundException {
        String namespace = "finos";
        when(namespaceStore.namespaceExists(namespace)).thenReturn(true);
        stubArchitectureHeaderExists();
        // find() is scoped to (namespace, architectureId), so a document for a different
        // architecture in the same namespace never matches — insert, not update.
        when(layoutCollection.find(any(Filter.class))).thenReturn(cursor);
        when(cursor.firstOrNull()).thenReturn(null);

        layoutStore.upsertLayout(namespace, 6, LAYOUT_JSON);

        ArgumentCaptor<Document> captor = ArgumentCaptor.forClass(Document.class);
        verify(layoutCollection).insert(captor.capture());
        assertEquals(6, captor.getValue().get("architectureId"));
    }

    @Test
    void update_the_existing_document_in_place() throws NamespaceNotFoundException, ArchitectureNotFoundException {
        String namespace = "finos";
        when(namespaceStore.namespaceExists(namespace)).thenReturn(true);
        stubArchitectureHeaderExists();

        Document existing = Document.createDocument("namespace", namespace)
                .put("architectureId", 5).put("layout", "{\"pins\":[]}");

        when(layoutCollection.find(any(Filter.class))).thenReturn(cursor);
        when(cursor.firstOrNull()).thenReturn(existing);

        layoutStore.upsertLayout(namespace, 5, LAYOUT_JSON);

        verify(layoutCollection).update(existing);
        assertEquals(LAYOUT_JSON, existing.get("layout"));
    }

    @Test
    void throw_json_parse_exception_when_layout_json_is_malformed() {
        when(namespaceStore.namespaceExists("finos")).thenReturn(true);
        stubArchitectureHeaderExists();

        assertThrows(JsonParseException.class, () -> layoutStore.upsertLayout("finos", 5, "not-valid-json"));
        verify(layoutCollection, never()).insert(any(Document.class));
        verify(layoutCollection, never()).update(any(Document.class));
    }

    @Test
    void throw_json_parse_exception_when_layout_json_is_null() {
        when(namespaceStore.namespaceExists("finos")).thenReturn(true);
        stubArchitectureHeaderExists();

        assertThrows(JsonParseException.class, () -> layoutStore.upsertLayout("finos", 5, null));
    }

    @Test
    void throw_namespace_not_found_when_saving_layout_in_unknown_namespace() {
        String namespace = "unknown";
        when(namespaceStore.namespaceExists(namespace)).thenReturn(false);

        assertThrows(NamespaceNotFoundException.class, () -> layoutStore.upsertLayout(namespace, 5, LAYOUT_JSON));
        verify(layoutCollection, never()).insert(any(Document.class));
        verify(layoutCollection, never()).update(any(Document.class));
    }

    @Test
    void throw_architecture_not_found_when_no_architecture_header_exists_for_the_target_id() {
        String namespace = "finos";
        when(namespaceStore.namespaceExists(namespace)).thenReturn(true);
        when(architectureHeaderCollection.find(any(Filter.class))).thenReturn(headerCursor);
        when(headerCursor.firstOrNull()).thenReturn(null);

        assertThrows(ArchitectureNotFoundException.class, () -> layoutStore.upsertLayout(namespace, 5, LAYOUT_JSON));
        verify(layoutCollection, never()).insert(any(Document.class));
        verify(layoutCollection, never()).update(any(Document.class));
    }

    // ---- getArchitectureIdsWithLayoutForNamespace ----

    @Test
    void return_architecture_ids_with_saved_layouts() throws NamespaceNotFoundException {
        String namespace = "finos";
        when(namespaceStore.namespaceExists(namespace)).thenReturn(true);

        Document first = Document.createDocument("namespace", namespace).put("architectureId", 5).put("layout", LAYOUT_JSON);
        Document second = Document.createDocument("namespace", namespace).put("architectureId", 6).put("layout", LAYOUT_JSON);
        stubIterableCursor(List.of(first, second));

        List<Integer> ids = layoutStore.getArchitectureIdsWithLayoutForNamespace(namespace);

        assertEquals(List.of(5, 6), ids);
    }

    @Test
    void skip_a_document_with_no_architecture_id() throws NamespaceNotFoundException {
        String namespace = "finos";
        when(namespaceStore.namespaceExists(namespace)).thenReturn(true);

        Document noId = Document.createDocument("namespace", namespace).put("layout", LAYOUT_JSON);
        stubIterableCursor(List.of(noId));

        assertTrue(layoutStore.getArchitectureIdsWithLayoutForNamespace(namespace).isEmpty());
    }

    @Test
    void return_empty_list_when_no_layouts_exist_for_the_namespace() throws NamespaceNotFoundException {
        String namespace = "finos";
        when(namespaceStore.namespaceExists(namespace)).thenReturn(true);
        stubIterableCursor(List.of());

        assertTrue(layoutStore.getArchitectureIdsWithLayoutForNamespace(namespace).isEmpty());
    }

    @Test
    void throw_namespace_not_found_when_listing_layout_ids_in_unknown_namespace() {
        String namespace = "unknown";
        when(namespaceStore.namespaceExists(namespace)).thenReturn(false);

        assertThrows(NamespaceNotFoundException.class, () -> layoutStore.getArchitectureIdsWithLayoutForNamespace(namespace));
        verify(layoutCollection, never()).find(any(Filter.class));
    }

    // ---- deleteLayout ----

    @Test
    void remove_existing_layout_document_on_delete() throws NamespaceNotFoundException {
        String namespace = "finos";
        when(namespaceStore.namespaceExists(namespace)).thenReturn(true);

        Document existing = Document.createDocument("namespace", namespace)
                .put("architectureId", 5).put("layout", LAYOUT_JSON);
        when(layoutCollection.find(any(Filter.class))).thenReturn(cursor);
        when(cursor.firstOrNull()).thenReturn(existing);

        layoutStore.deleteLayout(namespace, 5);

        verify(layoutCollection).remove(existing);
    }

    @Test
    void no_op_when_deleting_layout_that_does_not_exist() throws NamespaceNotFoundException {
        String namespace = "finos";
        when(namespaceStore.namespaceExists(namespace)).thenReturn(true);
        when(layoutCollection.find(any(Filter.class))).thenReturn(cursor);
        when(cursor.firstOrNull()).thenReturn(null);

        layoutStore.deleteLayout(namespace, 5);

        verify(layoutCollection, never()).remove(any(Document.class));
    }

    @Test
    void throw_namespace_not_found_when_deleting_layout_in_unknown_namespace() {
        String namespace = "unknown";
        when(namespaceStore.namespaceExists(namespace)).thenReturn(false);

        assertThrows(NamespaceNotFoundException.class, () -> layoutStore.deleteLayout(namespace, 5));
        verify(layoutCollection, never()).find(any(Filter.class));
        verify(layoutCollection, never()).remove(any(Document.class));
    }

    @Test
    void delete_only_target_layout_without_affecting_other_ids_or_namespaces() throws Exception {
        try (Nitrite inMemoryDb = Nitrite.builder().openOrCreate()) {
            when(namespaceStore.namespaceExists("finos")).thenReturn(true);
            when(namespaceStore.namespaceExists("other")).thenReturn(true);
            NitriteLayoutStore realStore = new NitriteLayoutStore(inMemoryDb, namespaceStore);

            inMemoryDb.getCollection("architectures").insert(
                    Document.createDocument("namespace", "finos").put("architectureId", 5),
                    Document.createDocument("namespace", "finos").put("architectureId", 6),
                    Document.createDocument("namespace", "other").put("architectureId", 5)
            );
            realStore.upsertLayout("finos", 5, LAYOUT_JSON);
            realStore.upsertLayout("finos", 6, LAYOUT_JSON);
            realStore.upsertLayout("other", 5, LAYOUT_JSON);

            realStore.deleteLayout("finos", 5);

            assertFalse(realStore.getLayout("finos", 5).isPresent());
            assertTrue(realStore.getLayout("finos", 6).isPresent());
            assertTrue(realStore.getLayout("other", 5).isPresent());
            assertEquals(List.of(6), realStore.getArchitectureIdsWithLayoutForNamespace("finos"));
        }
    }

    /** Models the {@code DocumentCursor}'s plain-iteration path used by the ids listing. */
    private void stubIterableCursor(List<Document> documents) {
        when(layoutCollection.find(any(Filter.class))).thenReturn(cursor);
        when(cursor.iterator()).thenAnswer(invocation -> (Iterator<Document>) documents.iterator());
    }
}
