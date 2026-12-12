package org.finos.calm.store.mongo;

import com.mongodb.MongoWriteException;
import com.mongodb.ServerAddress;
import com.mongodb.WriteError;
import com.mongodb.client.FindIterable;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.MongoDatabase;
import com.mongodb.client.model.UpdateOptions;
import com.mongodb.client.result.DeleteResult;
import com.mongodb.client.result.UpdateResult;
import io.quarkus.test.InjectMock;
import io.quarkus.test.junit.QuarkusTest;
import org.bson.BsonDocument;
import org.bson.Document;
import org.bson.conversions.Bson;
import org.bson.json.JsonParseException;
import org.finos.calm.domain.Standard;
import org.finos.calm.domain.exception.NamespaceNotFoundException;
import org.finos.calm.domain.exception.StandardNotFoundException;
import org.finos.calm.domain.exception.StandardVersionExistsException;
import org.finos.calm.domain.exception.StandardVersionNotFoundException;
import org.finos.calm.domain.exception.StorageWriteException;
import org.finos.calm.domain.standards.CreateStandardRequest;
import org.finos.calm.domain.namespaces.NamespaceResourceSummary;
import org.finos.calm.store.util.FixedWriteStamper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.Mockito;

import java.util.List;
import java.util.function.Consumer;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.is;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.doCallRealMethod;

/**
 * Store-level tests for the header/version shape. Document mechanics are covered by
 * {@code TestMongoVersionDocumentStoreShould}. Standard differs from Pattern and Flow in two
 * ways this class pins: version writes set name/description unconditionally, and there is no
 * update path at all.
 */
@QuarkusTest
public class TestMongoStandardStoreShould {

    @InjectMock
    MongoDatabase mongoDatabase;

    @InjectMock
    MongoCounterStore counterStore;

    @InjectMock
    MongoNamespaceStore namespaceStore;

    private interface DocumentMongoCollection extends MongoCollection<Document> {
    }

    private interface DocumentFindIterable extends FindIterable<Document> {
    }

    private MongoCollection<Document> headerCollection;
    private MongoCollection<Document> versionCollection;
    private MongoStandardStore store;

    private static final String NAMESPACE = "finos";
    private static final int STANDARD_ID = 42;
    private static final String VALID_JSON = "{\"test\": \"test\"}";

    @BeforeEach
    void setup() throws NamespaceNotFoundException {
        doCallRealMethod().when(namespaceStore).requireNamespace(anyString());
        headerCollection = Mockito.mock(DocumentMongoCollection.class);
        versionCollection = Mockito.mock(DocumentMongoCollection.class);

        when(mongoDatabase.getCollection("standards")).thenReturn(headerCollection);
        when(mongoDatabase.getCollection("standardVersions")).thenReturn(versionCollection);
        when(namespaceStore.namespaceExists(anyString())).thenReturn(true);

        store = new MongoStandardStore(mongoDatabase, counterStore, namespaceStore, FixedWriteStamper.STAMPER);
    }

    private void stubFind(MongoCollection<Document> collection, List<Document> documents) {
        FindIterable<Document> iterable = Mockito.mock(DocumentFindIterable.class);
        when(collection.find(any(Bson.class))).thenReturn(iterable);
        when(iterable.projection(any())).thenReturn(iterable);
        when(iterable.sort(any())).thenReturn(iterable);
        when(iterable.skip(anyInt())).thenReturn(iterable);
        when(iterable.limit(anyInt())).thenReturn(iterable);
        when(iterable.first()).thenReturn(documents.isEmpty() ? null : documents.get(0));
        doAnswer(invocation -> {
            Consumer<Document> consumer = invocation.getArgument(0);
            documents.forEach(consumer);
            return null;
        }).when(iterable).forEach(any());
    }

    private void standardExists() {
        stubFind(headerCollection, List.of(new Document("standardId", STANDARD_ID)));
        when(headerCollection.updateOne(any(Bson.class), any(Bson.class)))
                .thenReturn(UpdateResult.acknowledged(1, 1L, null));
    }

    private void standardDoesNotExist() {
        stubFind(headerCollection, List.of());
    }

    private static MongoWriteException writeError(int code, String message) {
        return new MongoWriteException(new WriteError(code, message, new BsonDocument()), new ServerAddress(), List.of());
    }

    private static CreateStandardRequest createRequest() {
        return new CreateStandardRequest("standard-name", "standard-description", VALID_JSON);
    }

    // --- getStandardsForNamespace ---

    @Test
    void throw_a_namespace_exception_when_listing_standards_for_a_missing_namespace() {
        when(namespaceStore.namespaceExists(NAMESPACE)).thenReturn(false);

        assertThrows(NamespaceNotFoundException.class, () -> store.getStandardsForNamespace(NAMESPACE));
    }

    @Test
    void return_an_empty_list_when_a_namespace_has_no_standards() throws NamespaceNotFoundException {
        stubFind(headerCollection, List.of());

        assertThat(store.getStandardsForNamespace(NAMESPACE), is(empty()));
    }

    @Test
    void return_a_summary_per_header_document() throws NamespaceNotFoundException {
        stubFind(headerCollection, List.of(
                new Document("standardId", 1).append("name", "First").append("description", "d1")
                        .append("versionCount", 2),
                new Document("standardId", 2).append("name", "Second").append("description", "d2")
                        .append("versionCount", 0)));

        assertThat(store.getStandardsForNamespace(NAMESPACE), contains(
                new NamespaceResourceSummary("First", "d1", 1, 2),
                new NamespaceResourceSummary("Second", "d2", 2, 0)));
    }

    // --- createStandardForNamespace ---

    @Test
    void throw_a_namespace_exception_when_creating_a_standard_in_a_missing_namespace() {
        when(namespaceStore.namespaceExists(NAMESPACE)).thenReturn(false);

        assertThrows(NamespaceNotFoundException.class,
                () -> store.createStandardForNamespace(createRequest(), NAMESPACE, "1.0.0"));
    }

    @Test
    void reject_invalid_json_before_drawing_an_id_or_writing_anything() {
        CreateStandardRequest invalid = new CreateStandardRequest("n", "d", "{invalid json}");

        assertThrows(JsonParseException.class, () -> store.createStandardForNamespace(invalid, NAMESPACE, "1.0.0"));

        verify(counterStore, never()).getNextStandardSequenceValue();
        verify(headerCollection, never()).insertOne(any(Document.class));
    }

    @Test
    void create_a_header_and_an_initial_version() throws NamespaceNotFoundException {
        when(counterStore.getNextStandardSequenceValue()).thenReturn(99);
        when(headerCollection.updateOne(any(Bson.class), any(Bson.class)))
                .thenReturn(UpdateResult.acknowledged(1, 1L, null));

        Standard created = store.createStandardForNamespace(createRequest(), NAMESPACE, "1.0.0");

        assertThat(created.getId(), is(99));
        assertThat(created.getVersion(), is("1.0.0"));

        ArgumentCaptor<Document> versionCaptor = ArgumentCaptor.forClass(Document.class);
        verify(versionCollection).insertOne(versionCaptor.capture());
        assertThat(versionCaptor.getValue().getString("version"), is("1.0.0"));
    }

    @Test
    void thread_the_requested_first_version_through_to_the_stored_version() throws NamespaceNotFoundException {
        // A brand-new resource may start at a snapshot rather than always 1.0.0.
        when(counterStore.getNextStandardSequenceValue()).thenReturn(99);
        when(headerCollection.updateOne(any(Bson.class), any(Bson.class)))
                .thenReturn(UpdateResult.acknowledged(1, 1L, null));

        Standard created = store.createStandardForNamespace(createRequest(), NAMESPACE, "1.0.0-SNAPSHOT");

        assertThat(created.getVersion(), is("1.0.0-SNAPSHOT"));

        ArgumentCaptor<Document> versionCaptor = ArgumentCaptor.forClass(Document.class);
        verify(versionCollection).insertOne(versionCaptor.capture());
        assertThat(versionCaptor.getValue().getString("version"), is("1.0.0-SNAPSHOT"));
    }

    @Test
    void remove_the_header_again_when_the_first_version_write_fails() {
        when(counterStore.getNextStandardSequenceValue()).thenReturn(99);
        doAnswer(invocation -> {
            throw writeError(10334, "object to insert too large");
        }).when(versionCollection).insertOne(any(Document.class));

        assertThrows(StorageWriteException.class,
                () -> store.createStandardForNamespace(createRequest(), NAMESPACE, "1.0.0"));

        verify(headerCollection).deleteOne(any(Bson.class));
    }

    // --- getStandardVersions ---

    @Test
    void throw_a_standard_exception_when_listing_versions_for_a_missing_standard() {
        standardDoesNotExist();

        assertThrows(StandardNotFoundException.class, () -> store.getStandardVersions(NAMESPACE, STANDARD_ID));
    }

    @Test
    void list_versions_in_semantic_order() throws NamespaceNotFoundException, StandardNotFoundException {
        stubFind(headerCollection, List.of(new Document("standardId", STANDARD_ID)));
        stubFind(versionCollection, List.of(
                new Document("version", "1.10.0"),
                new Document("version", "1.9.0"),
                new Document("version", "1.0.0")));

        assertThat(store.getStandardVersions(NAMESPACE, STANDARD_ID), contains("1.0.0", "1.9.0", "1.10.0"));
    }

    @Test
    void check_existence_against_the_standard_id_not_just_the_namespace() throws Exception {
        // The old store carried a FIXME: it looked up only the namespace and ignored the id,
        // which happened to work while a namespace held a single standard.
        standardDoesNotExist();

        assertThrows(StandardNotFoundException.class,
                () -> store.getStandardVersions(NAMESPACE, 999));
    }

    // --- getStandardForVersion ---

    @Test
    void throw_a_version_exception_when_the_version_is_not_stored() {
        stubFind(headerCollection, List.of(new Document("standardId", STANDARD_ID)));
        stubFind(versionCollection, List.of());

        assertThrows(StandardVersionNotFoundException.class,
                () -> store.getStandardForVersion(NAMESPACE, STANDARD_ID, "9.0.0"));
    }

    @Test
    void return_the_content_of_a_stored_version() throws Exception {
        stubFind(headerCollection, List.of(new Document("standardId", STANDARD_ID)));
        stubFind(versionCollection, List.of(new Document("content", new Document("test", "test"))));

        assertThat(store.getStandardForVersion(NAMESPACE, STANDARD_ID, "1.0.0"), containsString("\"test\""));
    }

    // --- createStandardForVersion ---

    @Test
    void throw_a_standard_exception_when_creating_a_version_for_a_missing_standard() {
        standardDoesNotExist();

        assertThrows(StandardNotFoundException.class,
                () -> store.createStandardForVersion(createRequest(), NAMESPACE, STANDARD_ID, "1.0.1"));
    }

    @Test
    void throw_a_version_exists_exception_when_the_version_is_already_stored() {
        standardExists();
        doAnswer(invocation -> {
            throw writeError(11000, "duplicate key");
        }).when(versionCollection).insertOne(any(Document.class));

        assertThrows(StandardVersionExistsException.class,
                () -> store.createStandardForVersion(createRequest(), NAMESPACE, STANDARD_ID, "1.0.1"));
    }

    @Test
    void write_the_version_and_then_the_header_details() throws Exception {
        standardExists();

        store.createStandardForVersion(createRequest(), NAMESPACE, STANDARD_ID, "1.0.1");

        ArgumentCaptor<Document> versionCaptor = ArgumentCaptor.forClass(Document.class);
        verify(versionCollection).insertOne(versionCaptor.capture());
        assertThat(versionCaptor.getValue().getString("version"), is("1.0.1"));
        // Two header writes: the versionCount increment and the name/description update.
        verify(headerCollection, Mockito.times(2)).updateOne(any(Bson.class), any(Bson.class));
    }

    @Test
    void overwrite_the_header_details_even_when_blank() throws Exception {
        standardExists();

        store.createStandardForVersion(new CreateStandardRequest(null, null, VALID_JSON),
                NAMESPACE, STANDARD_ID, "1.0.1");

        // Standard's old shape $set both fields unconditionally, unlike Pattern and Flow
        // which guarded them. Preserved rather than harmonised — see the store's javadoc.
        verify(headerCollection, Mockito.times(2)).updateOne(any(Bson.class), any(Bson.class));
    }

    // --- updateStandardForVersion ---

    @Test
    void throw_a_namespace_exception_when_updating_a_version_in_a_missing_namespace() {
        when(namespaceStore.namespaceExists(NAMESPACE)).thenReturn(false);

        assertThrows(NamespaceNotFoundException.class,
                () -> store.updateStandardForVersion(createRequest(), NAMESPACE, STANDARD_ID, "1.0.0-SNAPSHOT"));
    }

    @Test
    void throw_a_standard_exception_when_updating_a_version_for_a_missing_standard() {
        standardDoesNotExist();

        assertThrows(StandardNotFoundException.class,
                () -> store.updateStandardForVersion(createRequest(), NAMESPACE, STANDARD_ID, "1.0.0-SNAPSHOT"));
    }

    @Test
    void overwrite_the_content_of_an_existing_version() throws Exception {
        standardExists();
        when(versionCollection.updateOne(any(Bson.class), any(Bson.class), any(UpdateOptions.class)))
                .thenReturn(UpdateResult.acknowledged(1, 1L, null));
        CreateStandardRequest request = new CreateStandardRequest("Name", "desc", "{\"marker\":\"OVERWRITTEN\"}");

        store.updateStandardForVersion(request, NAMESPACE, STANDARD_ID, "1.0.0-SNAPSHOT");

        ArgumentCaptor<Bson> updateCaptor = ArgumentCaptor.forClass(Bson.class);
        verify(versionCollection).updateOne(any(Bson.class), updateCaptor.capture(), any(UpdateOptions.class));
        assertThat(updateCaptor.getValue().toBsonDocument().toJson(), containsString("OVERWRITTEN"));
    }

    @Test
    void write_the_header_details_once_after_overwriting_the_version() throws Exception {
        standardExists();
        when(versionCollection.updateOne(any(Bson.class), any(Bson.class), any(UpdateOptions.class)))
                .thenReturn(UpdateResult.acknowledged(1, 1L, null));

        store.updateStandardForVersion(createRequest(), NAMESPACE, STANDARD_ID, "1.0.0-SNAPSHOT");

        // Two header writes: the update stamp of the version write, then the name/description
        // update. Only the second writes the details.
        ArgumentCaptor<Bson> headerUpdates = ArgumentCaptor.forClass(Bson.class);
        verify(headerCollection, Mockito.times(2)).updateOne(any(Bson.class), headerUpdates.capture());
        assertThat(headerUpdates.getAllValues().stream()
                .filter(update -> update.toBsonDocument().containsKey("$set")
                        && update.toBsonDocument().getDocument("$set").containsKey("name"))
                .count(), is(1L));
    }

    @Test
    void never_touch_the_header_when_the_version_write_fails() {
        standardExists();
        when(versionCollection.updateOne(any(Bson.class), any(Bson.class), any(UpdateOptions.class)))
                .thenThrow(writeError(10334, "object to insert too large"));

        // updateHeaderDetails is documented to run only after the version write succeeds — a
        // rename must never land for a write that failed. Reordering the two calls would pass
        // every other assertion in this class but is caught here: the header write is stubbed
        // to succeed in standardExists(), so a header call happening anyway would go unnoticed
        // by anything except this "never" check.
        assertThrows(StorageWriteException.class,
                () -> store.updateStandardForVersion(createRequest(), NAMESPACE, STANDARD_ID, "1.0.0-SNAPSHOT"));

        verify(headerCollection, never()).updateOne(any(Bson.class), any(Bson.class));
    }

    @Test
    void refuse_to_update_a_version_of_a_standard_that_does_not_exist() {
        standardDoesNotExist();
        CreateStandardRequest request = new CreateStandardRequest("Name", "desc", "{\"a\":2}");

        assertThrows(StandardNotFoundException.class,
                () -> store.updateStandardForVersion(request, NAMESPACE, STANDARD_ID, "1.0.0-SNAPSHOT"));
    }

    // --- deleteStandard ---

    @Test
    void throw_a_namespace_exception_when_deleting_a_standard_in_a_missing_namespace() {
        when(namespaceStore.namespaceExists(NAMESPACE)).thenReturn(false);

        assertThrows(NamespaceNotFoundException.class, () -> store.deleteStandard(NAMESPACE, STANDARD_ID));
    }

    @Test
    void delete_the_header_and_all_versions_when_the_standard_exists() throws Exception {
        when(headerCollection.deleteOne(any(Bson.class))).thenReturn(DeleteResult.acknowledged(1));

        store.deleteStandard(NAMESPACE, STANDARD_ID);

        verify(versionCollection).deleteMany(any(Bson.class));
        verify(headerCollection).deleteOne(any(Bson.class));
    }

    @Test
    void throw_a_standard_exception_when_deleting_a_missing_standard() {
        when(headerCollection.deleteOne(any(Bson.class))).thenReturn(DeleteResult.acknowledged(0));

        assertThrows(StandardNotFoundException.class, () -> store.deleteStandard(NAMESPACE, STANDARD_ID));
    }

    // --- deleteStandardVersion ---

    @Test
    void throw_a_namespace_exception_when_deleting_a_version_in_a_missing_namespace() {
        when(namespaceStore.namespaceExists(NAMESPACE)).thenReturn(false);

        assertThrows(NamespaceNotFoundException.class,
                () -> store.deleteStandardVersion(NAMESPACE, STANDARD_ID, "1.0.0-SNAPSHOT"));
    }

    @Test
    void throw_a_standard_exception_when_deleting_a_version_of_a_missing_standard() {
        standardDoesNotExist();

        assertThrows(StandardNotFoundException.class,
                () -> store.deleteStandardVersion(NAMESPACE, STANDARD_ID, "1.0.0-SNAPSHOT"));
    }

    @Test
    void delete_the_version_document_when_the_snapshot_exists() throws Exception {
        standardExists();
        when(versionCollection.deleteOne(any(Bson.class))).thenReturn(DeleteResult.acknowledged(1));

        boolean deleted = store.deleteStandardVersion(NAMESPACE, STANDARD_ID, "1.0.0-SNAPSHOT");

        assertThat(deleted, is(true));
        verify(versionCollection).deleteOne(any(Bson.class));
    }

    @Test
    void return_false_when_the_version_to_delete_does_not_exist() throws Exception {
        standardExists();
        when(versionCollection.deleteOne(any(Bson.class))).thenReturn(DeleteResult.acknowledged(0));

        boolean deleted = store.deleteStandardVersion(NAMESPACE, STANDARD_ID, "1.0.0-SNAPSHOT");

        assertThat(deleted, is(false));
    }
}
