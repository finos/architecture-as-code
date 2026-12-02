package org.finos.calm.store.nitrite;

import org.dizitart.no2.Nitrite;
import org.dizitart.no2.collection.Document;
import org.dizitart.no2.collection.DocumentCursor;
import org.dizitart.no2.collection.NitriteCollection;
import org.finos.calm.domain.search.GroupedSearchResults;
import org.finos.calm.domain.search.SearchResult;
import org.finos.calm.store.SearchStore;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.Mock;
import org.mockito.MockitoAnnotations;

import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Optional;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class TestNitriteSearchStoreShould {

    @Mock
    private Nitrite db;

    @Mock
    private NitriteCollection architectureCollection;

    @Mock
    private NitriteCollection patternCollection;

    @Mock
    private NitriteCollection flowCollection;

    @Mock
    private NitriteCollection standardCollection;

    @Mock
    private NitriteCollection interfaceCollection;

    @Mock
    private NitriteCollection controlCollection;

    @Mock
    private NitriteCollection adrCollection;

    private NitriteSearchStore searchStore;

    @BeforeEach
    void setUp() {
        MockitoAnnotations.openMocks(this);
        when(db.getCollection("architectures")).thenReturn(architectureCollection);
        when(db.getCollection("patterns")).thenReturn(patternCollection);
        when(db.getCollection("flows")).thenReturn(flowCollection);
        when(db.getCollection("standards")).thenReturn(standardCollection);
        when(db.getCollection("interfaces")).thenReturn(interfaceCollection);
        when(db.getCollection("controls")).thenReturn(controlCollection);
        when(db.getCollection("adrs")).thenReturn(adrCollection);
        searchStore = new NitriteSearchStore(db);
    }

    private static Document architectureHeader(int id, String name, String description) {
        return architectureHeader("finos", id, name, description);
    }

    private static Document architectureHeader(String namespace, int id, String name, String description) {
        return Document.createDocument("namespace", namespace)
                .put("architectureId", id)
                .put("name", name)
                .put("description", description);
    }

    @Test
    void return_matching_architecture_results() {
        mockCollectionFind(architectureCollection,
                List.of(architectureHeader(1, "Payment Architecture", "Handles payments")));
        mockEmptyCollections(patternCollection, flowCollection, standardCollection,
                interfaceCollection, controlCollection, adrCollection);

        GroupedSearchResults results = searchStore.search("payment");

        assertEquals(1, results.getArchitectures().size());
        SearchResult result = results.getArchitectures().get(0);
        assertEquals("finos", result.getNamespace());
        assertEquals("1", result.getId());
        assertEquals("Payment Architecture", result.getName());
    }

    @Test
    void return_matching_results_case_insensitive() {
        mockCollectionFind(architectureCollection,
                List.of(architectureHeader(1, "Payment Architecture", "desc")));
        mockEmptyCollections(patternCollection, flowCollection, standardCollection,
                interfaceCollection, controlCollection, adrCollection);

        GroupedSearchResults results = searchStore.search("PAYMENT");

        assertEquals(1, results.getArchitectures().size());
    }

    @Test
    void return_empty_results_when_no_matches() {
        mockCollectionFind(architectureCollection,
                List.of(architectureHeader(1, "Payment Architecture", "desc")));
        mockEmptyCollections(patternCollection, flowCollection, standardCollection,
                interfaceCollection, controlCollection, adrCollection);

        GroupedSearchResults results = searchStore.search("nonexistent");

        assertTrue(results.getArchitectures().isEmpty());
    }

    @Test
    void return_matching_results_from_description() {
        mockCollectionFind(architectureCollection,
                List.of(architectureHeader(1, "Some Architecture", "Handles payment processing")));
        mockEmptyCollections(patternCollection, flowCollection, standardCollection,
                interfaceCollection, controlCollection, adrCollection);

        GroupedSearchResults results = searchStore.search("payment");

        assertEquals(1, results.getArchitectures().size());
    }

    @Test
    void search_controls_by_domain() {
        // Control's header shape (ADR 0007) stores the domain in the "namespace" field,
        // matching every other type's header/version collection.
        Document controlHeader = Document.createDocument("namespace", "api-threats")
                .put("controlId", 1)
                .put("name", "API Rate Limiting")
                .put("description", "Rate limit control");

        mockEmptyCollections(architectureCollection, patternCollection, flowCollection,
                standardCollection, interfaceCollection, adrCollection);
        mockCollectionFind(controlCollection, List.of(controlHeader));

        GroupedSearchResults results = searchStore.search("rate");

        assertEquals(1, results.getControls().size());
        assertEquals("api-threats", results.getControls().get(0).getNamespace());
    }

    @Test
    void filter_controls_by_readable_domains() {
        mockEmptyCollections(architectureCollection, patternCollection, flowCollection,
                standardCollection, interfaceCollection, adrCollection);
        mockCollectionFind(controlCollection, List.of(
                Document.createDocument("namespace", "api-threats").put("controlId", 1).put("name", "API Rate Limiting"),
                Document.createDocument("namespace", "restricted").put("controlId", 2).put("name", "Secret Rate Rule")));

        GroupedSearchResults results = searchStore.search("rate", Optional.empty(), Optional.of(Set.of("api-threats")));

        assertEquals(1, results.getControls().size());
        assertEquals("api-threats", results.getControls().get(0).getNamespace());
    }

    @Test
    void return_no_controls_to_a_user_with_no_readable_domains() {
        mockEmptyCollections(architectureCollection, patternCollection, flowCollection,
                standardCollection, interfaceCollection, adrCollection);
        mockCollectionFind(controlCollection, List.of(Document.createDocument("namespace", "api-threats").put("controlId", 1).put("name", "API Rate Limiting")));

        GroupedSearchResults results = searchStore.search("rate", Optional.empty(), Optional.of(Set.of()));

        assertEquals(0, results.getControls().size());
    }

    @Test
    void skip_a_control_with_no_domain_when_domains_are_filtered() {
        mockEmptyCollections(architectureCollection, patternCollection, flowCollection,
                standardCollection, interfaceCollection, adrCollection);
        mockCollectionFind(controlCollection, List.of(Document.createDocument("name", "No Domain Rate").put("controlId", 3)));

        GroupedSearchResults results = searchStore.search("rate", Optional.empty(), Optional.of(Set.of()));

        assertEquals(0, results.getControls().size());
    }

    @Test
    void skip_a_header_with_no_id_rather_than_failing_the_search() {
        mockEmptyCollections(patternCollection, flowCollection, standardCollection,
                interfaceCollection, controlCollection, adrCollection);
        mockCollectionFind(architectureCollection, List.of(
                Document.createDocument("namespace", "finos").put("name", "event thing").put("description", "d")));

        // See the Mongo twin: one id-less header would 500 the entire /search request.
        assertEquals(0, searchStore.search("event").getArchitectures().size());
    }

    @Test
    void skip_an_adr_header_with_no_id_rather_than_failing_the_search() {
        mockEmptyCollections(architectureCollection, patternCollection, flowCollection,
                standardCollection, interfaceCollection, controlCollection);
        mockCollectionFind(adrCollection, List.of(
                Document.createDocument("namespace", "finos").put("adrId", null)));

        // See the Mongo twin: unboxing an absent adrId would 500 the whole /search request,
        // for every resource type rather than just ADR.
        assertEquals(0, searchStore.search("event").getAdrs().size());
    }

    @Test
    void search_adr_by_its_denormalized_header_title() {
        // ADR's header carries a denormalized copy of the latest revision's title (see
        // calm-hub/decisions/0006-denormalize-adr-title-onto-header.md), so this reads it
        // straight off the header like every other type — no version collection involved.
        mockEmptyCollections(architectureCollection, patternCollection, flowCollection,
                standardCollection, interfaceCollection, controlCollection);
        mockCollectionFind(adrCollection, List.of(
                Document.createDocument("namespace", "finos").put("adrId", 1).put("name", "Use Event Sourcing")));

        GroupedSearchResults results = searchStore.search("event");

        assertEquals(1, results.getAdrs().size());
        assertEquals("Use Event Sourcing", results.getAdrs().get(0).getName());
    }

    @Test
    void fall_back_to_a_placeholder_title_when_an_adr_header_has_none() {
        // Only reachable for a header that predates both the write-path denormalization and
        // its one-time migration backfill.
        mockEmptyCollections(architectureCollection, patternCollection, flowCollection,
                standardCollection, interfaceCollection, controlCollection);
        mockCollectionFind(adrCollection, List.of(Document.createDocument("namespace", "finos").put("adrId", 7)));

        GroupedSearchResults results = searchStore.search("ADR 7");

        assertEquals(1, results.getAdrs().size());
        assertEquals("ADR 7", results.getAdrs().get(0).getName());
    }

    @Test
    void fall_back_to_a_placeholder_title_when_an_adr_header_title_is_blank() {
        // "Untitled" is null-or-blank everywhere else in this change; a header whose title
        // somehow ended up blank must fall back the same way a missing one does.
        mockEmptyCollections(architectureCollection, patternCollection, flowCollection,
                standardCollection, interfaceCollection, controlCollection);
        mockCollectionFind(adrCollection, List.of(
                Document.createDocument("namespace", "finos").put("adrId", 7).put("name", "   ")));

        GroupedSearchResults results = searchStore.search("ADR 7");

        assertEquals(1, results.getAdrs().size());
        assertEquals("ADR 7", results.getAdrs().get(0).getName());
    }

    @Test
    void cap_adr_results_at_max_per_type() {
        List<Document> headers = new ArrayList<>();
        for (int i = 0; i < SearchStore.MAX_RESULTS_PER_TYPE + 10; i++) {
            headers.add(Document.createDocument("namespace", "finos").put("adrId", i).put("name", "Match " + i));
        }

        mockCollectionFind(adrCollection, headers);
        mockEmptyCollections(architectureCollection, patternCollection, flowCollection,
                standardCollection, interfaceCollection, controlCollection);

        GroupedSearchResults results = searchStore.search("match");

        assertEquals(SearchStore.MAX_RESULTS_PER_TYPE, results.getAdrs().size());
    }

    @Test
    void handle_empty_collections() {
        mockEmptyCollections(architectureCollection, patternCollection, flowCollection,
                standardCollection, interfaceCollection, controlCollection, adrCollection);

        GroupedSearchResults results = searchStore.search("test");

        assertTrue(results.getArchitectures().isEmpty());
        assertTrue(results.getPatterns().isEmpty());
        assertTrue(results.getFlows().isEmpty());
        assertTrue(results.getStandards().isEmpty());
        assertTrue(results.getInterfaces().isEmpty());
        assertTrue(results.getControls().isEmpty());
        assertTrue(results.getAdrs().isEmpty());
    }

    @Test
    void handle_null_entries_array_gracefully() {
        // Uses an interface: only the array-shaped types can have a null entries array at
        // all, so this covers the branch where it still exists. Moves as each type migrates.
        Document namespaceDoc = Document.createDocument("namespace", "finos")
                .put("interfaces", null);

        mockCollectionFind(interfaceCollection, List.of(namespaceDoc));
        mockEmptyCollections(architectureCollection, patternCollection, flowCollection,
                standardCollection, controlCollection, adrCollection);

        GroupedSearchResults results = searchStore.search("test");

        assertTrue(results.getArchitectures().isEmpty());
    }

    @Test
    void match_literal_special_characters_in_query() {
        mockCollectionFind(architectureCollection,
                List.of(architectureHeader(1, "test.arch", "desc")));
        mockEmptyCollections(patternCollection, flowCollection, standardCollection,
                interfaceCollection, controlCollection, adrCollection);

        GroupedSearchResults results = searchStore.search("test.arch");
        assertEquals(1, results.getArchitectures().size());

        GroupedSearchResults results2 = searchStore.search("test_arch");
        assertTrue(results2.getArchitectures().isEmpty());
    }

    @Test
    void return_results_from_multiple_collections() {
        Document archDoc = architectureHeader(1, "Demo Architecture", "demo");

        Document flowDoc = Document.createDocument("namespace", "finos")
                .put("flowId", 3)
                .put("name", "Demo Flow")
                .put("description", "demo");

        // Every namespaced type now reads the header shape — the array-shaped path was
        // retired with Interface, its last caller.
        Document interfaceDoc = Document.createDocument("namespace", "finos")
                .put("interfaceId", 5)
                .put("name", "Demo Interface")
                .put("description", "demo");

        mockCollectionFind(architectureCollection, List.of(archDoc));
        mockCollectionFind(flowCollection, List.of(flowDoc));
        mockCollectionFind(interfaceCollection, List.of(interfaceDoc));
        mockEmptyCollections(patternCollection, standardCollection, controlCollection, adrCollection);

        GroupedSearchResults results = searchStore.search("demo");

        assertEquals(1, results.getArchitectures().size());
        assertEquals(1, results.getFlows().size());
        assertEquals(1, results.getInterfaces().size());
    }

    @Test
    void cap_results_at_max_per_type() {
        List<Document> headers = new ArrayList<>();
        for (int i = 0; i < SearchStore.MAX_RESULTS_PER_TYPE + 10; i++) {
            headers.add(architectureHeader(i, "Match " + i, "desc"));
        }

        // One document per architecture now, so the cap has to be applied across documents
        // rather than within a single document's array.
        mockCollectionFind(architectureCollection, headers);
        mockEmptyCollections(patternCollection, flowCollection, standardCollection,
                interfaceCollection, controlCollection, adrCollection);

        GroupedSearchResults results = searchStore.search("match");

        assertEquals(SearchStore.MAX_RESULTS_PER_TYPE, results.getArchitectures().size());
    }

    /**
     * Regression test for PR #2366: namespace-based access filter must run
     * <em>before</em> the per-type cap so that a user with limited namespace
     * grants still receives authorised results that may live beyond the
     * unfiltered cap.
     */
    @Test
    void filter_namespaced_results_by_readable_namespaces_before_cap() {
        // MAX+10 headers in "secret-ns" the user is NOT allowed to read, then one allowed
        // match in "finos" — ordered last, so a cap applied before the namespace filter
        // would drop it.
        List<Document> headers = new ArrayList<>();
        for (int i = 0; i < SearchStore.MAX_RESULTS_PER_TYPE + 10; i++) {
            headers.add(architectureHeader("secret-ns", i, "Match " + i, "desc"));
        }
        headers.add(architectureHeader(999, "Allowed Match", "desc"));

        mockCollectionFind(architectureCollection, headers);
        mockEmptyCollections(patternCollection, flowCollection, standardCollection,
                interfaceCollection, controlCollection, adrCollection);

        GroupedSearchResults results = searchStore.search("match",
                Optional.of(Set.of("finos")), Optional.empty());

        assertEquals(1, results.getArchitectures().size(),
                "filter must apply before MAX cap so authorised results are not silently dropped");
        assertEquals("Allowed Match", results.getArchitectures().get(0).getName());
        assertEquals("finos", results.getArchitectures().get(0).getNamespace());
    }

    /**
     * Regression test for PR #2366: controls are scoped by domain, not namespace,
     * so the readable-namespaces filter must not be applied to them — otherwise
     * controls would always be filtered out for any authenticated user.
     */
    @Test
    void return_controls_regardless_of_readable_namespaces() {
        Document controlHeader = Document.createDocument("namespace", "api-threats")
                .put("controlId", 1)
                .put("name", "API Rate Limiting")
                .put("description", "Rate limit control");

        mockEmptyCollections(architectureCollection, patternCollection, flowCollection,
                standardCollection, interfaceCollection, adrCollection);
        mockCollectionFind(controlCollection, List.of(controlHeader));

        // The user has no namespace grants but controls must still be returned
        // because they are domain-scoped.
        GroupedSearchResults results = searchStore.search("rate", Optional.of(Set.of()), Optional.empty());

        assertEquals(1, results.getControls().size());
        assertEquals("api-threats", results.getControls().get(0).getNamespace());
    }

    @Test
    void filter_adrs_by_readable_namespaces() {
        mockEmptyCollections(architectureCollection, patternCollection, flowCollection,
                standardCollection, interfaceCollection, controlCollection);
        mockCollectionFind(adrCollection, List.of(
                Document.createDocument("namespace", "finos").put("adrId", 1).put("name", "Allowed ADR"),
                Document.createDocument("namespace", "secret-ns").put("adrId", 2).put("name", "Allowed ADR")));

        GroupedSearchResults results = searchStore.search("ADR",
                Optional.of(Set.of("finos")), Optional.empty());

        assertEquals(1, results.getAdrs().size());
        assertEquals("Allowed ADR", results.getAdrs().get(0).getName());
    }

    private void mockCollectionFind(NitriteCollection collection, List<Document> documents) {
        DocumentCursor cursor = mock(DocumentCursor.class);
        when(collection.find()).thenReturn(cursor);

        @SuppressWarnings("unchecked")
        Iterator<Document> iterator = mock(Iterator.class);
        when(cursor.iterator()).thenReturn(iterator);

        if (documents.isEmpty()) {
            when(iterator.hasNext()).thenReturn(false);
        } else {
            Boolean[] hasNextValues = new Boolean[documents.size() + 1];
            for (int i = 0; i < documents.size(); i++) {
                hasNextValues[i] = true;
            }
            hasNextValues[documents.size()] = false;

            when(iterator.hasNext()).thenReturn(hasNextValues[0],
                    java.util.Arrays.copyOfRange(hasNextValues, 1, hasNextValues.length));
            when(iterator.next()).thenReturn(documents.get(0),
                    documents.subList(1, documents.size()).toArray(new Document[0]));
        }
    }

    private void mockEmptyCollections(NitriteCollection... collections) {
        for (NitriteCollection collection : collections) {
            mockCollectionFind(collection, List.of());
        }
    }

    private static Document archived(Document header) {
        return header.put("metadata", Document.createDocument("status", "ARCHIVED"));
    }

    @Test
    void leave_out_archived_documents_unless_asked() {
        mockCollectionFind(architectureCollection, List.of(
                architectureHeader(1, "Payment Architecture", "Visible"),
                archived(architectureHeader(2, "Payment Archive", "Archived"))));
        mockCollectionFind(controlCollection, List.of(
                archived(Document.createDocument("namespace", "security").put("controlId", 3).put("name", "Payment control"))));
        mockCollectionFind(adrCollection, List.of(
                Document.createDocument("namespace", "finos").put("adrId", 4).put("name", "Payment ADR"),
                archived(Document.createDocument("namespace", "finos").put("adrId", 5).put("name", "Payment old ADR"))));
        mockEmptyCollections(patternCollection, flowCollection, standardCollection, interfaceCollection);

        GroupedSearchResults hidden = searchStore.search("payment", Optional.empty(), Optional.empty(), false);

        assertEquals(List.of("1"), hidden.getArchitectures().stream().map(SearchResult::getId).toList());
        assertEquals(0, hidden.getControls().size());
        assertEquals(List.of("4"), hidden.getAdrs().stream().map(SearchResult::getId).toList());
    }

    @Test
    void return_archived_documents_when_asked_and_by_the_older_signature() {
        mockCollectionFind(architectureCollection, List.of(
                architectureHeader(1, "Payment Architecture", "Visible"),
                archived(architectureHeader(2, "Payment Archive", "Archived"))));
        mockEmptyCollections(patternCollection, flowCollection, standardCollection, interfaceCollection,
                controlCollection, adrCollection);

        assertEquals(2, searchStore.search("payment", Optional.empty(), Optional.empty(), true).getArchitectures().size());
        mockCollectionFind(architectureCollection, List.of(
                architectureHeader(1, "Payment Architecture", "Visible"),
                archived(architectureHeader(2, "Payment Archive", "Archived"))));
        assertEquals(2, searchStore.search("payment").getArchitectures().size());
    }

    @Test
    void show_a_document_whose_metadata_has_no_status() {
        mockCollectionFind(architectureCollection, List.of(
                architectureHeader(1, "Payment Architecture", "Visible").put("metadata", Document.createDocument())));
        mockEmptyCollections(patternCollection, flowCollection, standardCollection, interfaceCollection,
                controlCollection, adrCollection);

        assertEquals(1, searchStore.search("payment", Optional.empty(), Optional.empty(), false).getArchitectures().size());
    }
}
