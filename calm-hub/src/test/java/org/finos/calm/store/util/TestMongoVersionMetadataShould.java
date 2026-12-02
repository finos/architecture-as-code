package org.finos.calm.store.util;

import com.mongodb.MongoWriteException;
import com.mongodb.ServerAddress;
import com.mongodb.WriteError;
import com.mongodb.client.FindIterable;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.result.UpdateResult;
import org.bson.BsonDocument;
import org.bson.Document;
import org.bson.conversions.Bson;
import org.finos.calm.domain.exception.MetadataConflictException;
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
import java.util.function.Consumer;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class TestMongoVersionMetadataShould {

    private static final String NAMESPACE = "finos";
    private static final int RESOURCE_ID = 42;
    private static final String ID_FIELD = "architectureId";
    private static final WriteStamp STAMP = new WriteStamp("2026-12-01T10:00:00.000Z", "alice");
    private static final String EARLIER = "2026-11-01T10:00:00.000Z";

    private interface DocumentMongoCollection extends MongoCollection<Document> {
    }

    private interface DocumentFindIterable extends FindIterable<Document> {
    }

    private MongoCollection<Document> headerCollection;
    private MongoCollection<Document> versionCollection;
    private MongoVersionDocumentStore store;

    @BeforeEach
    void setup() {
        headerCollection = mock(DocumentMongoCollection.class);
        versionCollection = mock(DocumentMongoCollection.class);
        store = new MongoVersionDocumentStore(headerCollection, versionCollection, ID_FIELD, "Architecture", () -> STAMP);
    }

    private FindIterable<Document> stubFind(MongoCollection<Document> collection, List<Document> documents) {
        FindIterable<Document> iterable = mock(DocumentFindIterable.class);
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
        return iterable;
    }

    private static String asJson(Bson bson) {
        return bson.toBsonDocument().toJson();
    }

    private static UpdateResult matched(int count) {
        return UpdateResult.acknowledged(count, (long) count, null);
    }

    private static MetadataPatch patch(Object... keysAndValues) {
        return MetadataPatch.parse(TestMaps.of(keysAndValues));
    }

    private static Document withMetadata(Document metadata) {
        return new Document(ID_FIELD, RESOURCE_ID).append("metadata", metadata);
    }

    private static Document archivedMetadata(String time, String by) {
        return new Document("status", "ARCHIVED").append("calm", new Document("archivedDateTime", time).append("archivedBy", by));
    }

    private String captureUpdate(MongoCollection<Document> collection) {
        ArgumentCaptor<Bson> update = ArgumentCaptor.forClass(Bson.class);
        verify(collection).updateOne(any(Bson.class), update.capture());
        return asJson(update.getValue());
    }

    @Test
    void give_no_header_metadata_for_a_missing_document() {
        stubFind(headerCollection, List.of());

        assertThat(store.getHeaderMetadata(NAMESPACE, RESOURCE_ID), is(nullValue()));
    }

    @Test
    void read_the_stored_metadata_of_a_document() {
        stubFind(headerCollection, List.of(withMetadata(archivedMetadata(STAMP.dateTime(), "bob")
                .append("user", new Document("owner", "team")))));

        ItemMetadata metadata = store.getHeaderMetadata(NAMESPACE, RESOURCE_ID);

        assertThat(metadata.status(), is(ArchiveStatus.ARCHIVED));
        assertThat(metadata.archivedDateTime(), is(STAMP.dateTime()));
        assertThat(metadata.archivedBy(), is("bob"));
        assertThat(metadata.user(), is(Map.of("owner", "team")));
        assertThat(metadata.archivedVia(), is(nullValue()));
    }

    @Test
    void read_a_document_with_no_metadata_as_active() {
        stubFind(headerCollection, List.of(new Document(ID_FIELD, RESOURCE_ID)));

        ItemMetadata metadata = store.getHeaderMetadata(NAMESPACE, RESOURCE_ID);

        assertThat(metadata.status(), is(ArchiveStatus.ACTIVE));
        assertThat(metadata.user(), is(Map.of()));
        assertThat(metadata.archivedDateTime(), is(nullValue()));
    }

    @Test
    void give_no_version_metadata_for_a_missing_version() {
        stubFind(versionCollection, List.of());

        assertThat(store.getVersionMetadata(NAMESPACE, RESOURCE_ID, "1.0.0"), is(nullValue()));
    }

    @Test
    void show_the_document_archive_on_a_version_that_is_not_archived_itself() {
        stubFind(versionCollection, List.of(withMetadata(new Document())));
        stubFind(headerCollection, List.of(withMetadata(archivedMetadata(EARLIER, "carol"))));

        ItemMetadata metadata = store.getVersionMetadata(NAMESPACE, RESOURCE_ID, "1.0.0");

        assertThat(metadata.status(), is(ArchiveStatus.ACTIVE));
        assertThat(metadata.archivedDateTime(), is(EARLIER));
        assertThat(metadata.archivedBy(), is("carol"));
        assertThat(metadata.archivedVia(), is(ItemMetadata.VIA_DOCUMENT));
    }

    @Test
    void read_a_version_whose_document_is_missing_as_not_archived_through_it() {
        stubFind(versionCollection, List.of(withMetadata(archivedMetadata(STAMP.dateTime(), "bob"))));
        stubFind(headerCollection, List.of());

        ItemMetadata metadata = store.getVersionMetadata(NAMESPACE, RESOURCE_ID, "1.0.0");

        assertThat(metadata.archivedVia(), is(ItemMetadata.VIA_VERSION));
        assertThat(metadata.archivedBy(), is("bob"));
    }

    @Test
    void archive_a_document_and_record_the_time_and_user_without_touching_the_update_stamp() {
        stubFind(headerCollection, List.of(withMetadata(new Document())));
        when(headerCollection.updateOne(any(Bson.class), any(Bson.class))).thenReturn(matched(1));

        assertThat(store.patchHeaderMetadata(NAMESPACE, RESOURCE_ID, patch("status", "ARCHIVED")), is(true));

        String update = captureUpdate(headerCollection);
        assertThat(update, containsString("\"metadata.status\": \"ARCHIVED\""));
        assertThat(update, containsString("\"metadata.calm.archivedDateTime\": \"" + STAMP.dateTime() + "\""));
        assertThat(update, containsString("\"metadata.calm.archivedBy\": \"alice\""));
        assertThat(update, containsString("\"metadata.calm.revision\": 1"));
        assertThat(update, not(containsString("updateDateTime")));
        assertThat(update, not(containsString("updatedBy")));
    }

    @Test
    void unarchive_by_removing_the_status_and_the_archive_fields() {
        stubFind(headerCollection, List.of(withMetadata(archivedMetadata(EARLIER, "bob"))));
        when(headerCollection.updateOne(any(Bson.class), any(Bson.class))).thenReturn(matched(1));

        store.patchHeaderMetadata(NAMESPACE, RESOURCE_ID, patch("status", null));

        String update = captureUpdate(headerCollection);
        assertThat(update, containsString("\"$unset\""));
        assertThat(update, containsString("\"metadata.status\": \"\""));
        assertThat(update, containsString("\"metadata.calm.archivedDateTime\": \"\""));
        assertThat(update, containsString("\"metadata.calm.archivedBy\": \"\""));
    }

    @Test
    void write_and_remove_user_data() {
        stubFind(headerCollection, List.of(withMetadata(new Document("user", new Document("old", 1)))));
        when(headerCollection.updateOne(any(Bson.class), any(Bson.class))).thenReturn(matched(1));

        store.patchHeaderMetadata(NAMESPACE, RESOURCE_ID, patch("user", Map.of("owner", "team")));

        assertThat(captureUpdate(headerCollection), containsString("\"metadata.user\": {\"old\": 1, \"owner\": \"team\"}"));
    }

    @Test
    void remove_the_user_data_when_the_merge_leaves_none() {
        stubFind(headerCollection, List.of(withMetadata(new Document("user", new Document("old", 1)))));
        when(headerCollection.updateOne(any(Bson.class), any(Bson.class))).thenReturn(matched(1));

        store.patchHeaderMetadata(NAMESPACE, RESOURCE_ID, patch("user", null));

        assertThat(captureUpdate(headerCollection), containsString("\"metadata.user\": \"\""));
    }

    @Test
    void match_the_revision_that_it_read() {
        Document stored = withMetadata(new Document("calm", new Document("revision", 3)));
        stubFind(headerCollection, List.of(stored));
        when(headerCollection.updateOne(any(Bson.class), any(Bson.class))).thenReturn(matched(1));

        store.patchHeaderMetadata(NAMESPACE, RESOURCE_ID, patch("status", "ARCHIVED"));

        ArgumentCaptor<Bson> filter = ArgumentCaptor.forClass(Bson.class);
        verify(headerCollection).updateOne(filter.capture(), any(Bson.class));
        assertThat(asJson(filter.getValue()), containsString("\"metadata.calm.revision\": 3"));
    }

    @Test
    void match_a_document_that_has_no_revision_yet() {
        stubFind(headerCollection, List.of(withMetadata(new Document())));
        when(headerCollection.updateOne(any(Bson.class), any(Bson.class))).thenReturn(matched(1));

        store.patchHeaderMetadata(NAMESPACE, RESOURCE_ID, patch("status", "ARCHIVED"));

        ArgumentCaptor<Bson> filter = ArgumentCaptor.forClass(Bson.class);
        verify(headerCollection).updateOne(filter.capture(), any(Bson.class));
        assertThat(asJson(filter.getValue()), containsString("\"metadata.calm.revision\": {\"$exists\": false}"));
    }

    @Test
    void patch_nothing_for_a_missing_document() {
        stubFind(headerCollection, List.of());

        assertThat(store.patchHeaderMetadata(NAMESPACE, RESOURCE_ID, patch("status", "ARCHIVED")), is(false));
        verify(headerCollection, never()).updateOne(any(Bson.class), any(Bson.class));
    }

    @Test
    void read_again_and_retry_when_another_patch_wins_the_race() {
        stubFind(headerCollection, List.of(withMetadata(new Document())));
        when(headerCollection.updateOne(any(Bson.class), any(Bson.class))).thenReturn(matched(0)).thenReturn(matched(1));

        assertThat(store.patchHeaderMetadata(NAMESPACE, RESOURCE_ID, patch("status", "ARCHIVED")), is(true));
        verify(headerCollection, times(2)).updateOne(any(Bson.class), any(Bson.class));
    }

    @Test
    void report_a_conflict_after_the_last_lost_race() {
        stubFind(headerCollection, List.of(withMetadata(new Document())));
        when(headerCollection.updateOne(any(Bson.class), any(Bson.class))).thenReturn(matched(0));

        assertThrows(MetadataConflictException.class,
                () -> store.patchHeaderMetadata(NAMESPACE, RESOURCE_ID, patch("status", "ARCHIVED")));
        verify(headerCollection, times(5)).updateOne(any(Bson.class), any(Bson.class));
    }

    @Test
    void translate_a_driver_write_failure() {
        stubFind(headerCollection, List.of(withMetadata(new Document())));
        when(headerCollection.updateOne(any(Bson.class), any(Bson.class))).thenThrow(
                new MongoWriteException(new WriteError(2, "boom", new BsonDocument()), new ServerAddress(), List.of()));

        assertThrows(StorageWriteException.class,
                () -> store.patchHeaderMetadata(NAMESPACE, RESOURCE_ID, patch("status", "ARCHIVED")));
    }

    @Test
    void patch_a_version_by_its_canonical_version() {
        stubFind(versionCollection, List.of(withMetadata(new Document())));
        when(versionCollection.updateOne(any(Bson.class), any(Bson.class))).thenReturn(matched(1));

        assertThat(store.patchVersionMetadata(NAMESPACE, RESOURCE_ID, "1-0-0", patch("status", "ARCHIVED")), is(true));

        ArgumentCaptor<Bson> filter = ArgumentCaptor.forClass(Bson.class);
        verify(versionCollection).updateOne(filter.capture(), any(Bson.class));
        assertThat(asJson(filter.getValue()), containsString("\"version\": \"1.0.0\""));
        verify(headerCollection, never()).updateOne(any(Bson.class), any(Bson.class));
    }

    @Test
    void list_versions_without_the_archived_ones_unless_asked() {
        stubFind(headerCollection, List.of(withMetadata(new Document())));
        FindIterable<Document> versions = stubFind(versionCollection, List.of(new Document("version", "1.0.0")));

        assertThat(store.listVersions(NAMESPACE, RESOURCE_ID, false), is(List.of("1.0.0")));

        ArgumentCaptor<Bson> filter = ArgumentCaptor.forClass(Bson.class);
        verify(versionCollection).find(filter.capture());
        assertThat(asJson(filter.getValue()), containsString("\"metadata.status\": {\"$ne\": \"ARCHIVED\"}"));
        assertThat(store.listVersions(NAMESPACE, RESOURCE_ID, true), is(List.of("1.0.0")));
        assertThat(store.listVersions(NAMESPACE, RESOURCE_ID), is(List.of("1.0.0")));
        verify(versions, times(3)).forEach(any());
    }

    @Test
    void list_no_versions_of_an_archived_document_unless_asked() {
        stubFind(headerCollection, List.of(withMetadata(archivedMetadata(EARLIER, "bob"))));
        stubFind(versionCollection, List.of(new Document("version", "1.0.0")));

        assertThat(store.listVersions(NAMESPACE, RESOURCE_ID, false), is(empty()));
        verify(versionCollection, never()).find(any(Bson.class));
        assertThat(store.listVersions(NAMESPACE, RESOURCE_ID, true), is(List.of("1.0.0")));
    }

    @Test
    void count_and_list_documents_without_the_archived_ones_unless_asked() {
        when(headerCollection.countDocuments(any(Bson.class))).thenReturn(3L);
        stubFind(headerCollection, List.of(new Document(ID_FIELD, RESOURCE_ID).append("name", "Doc")));

        assertThat(store.countHeaders(NAMESPACE, false), is(3));
        ArgumentCaptor<Bson> counted = ArgumentCaptor.forClass(Bson.class);
        verify(headerCollection).countDocuments(counted.capture());
        assertThat(asJson(counted.getValue()), containsString("\"metadata.status\": {\"$ne\": \"ARCHIVED\"}"));
        assertThat(store.countHeaders(NAMESPACE, true), is(3));

        assertThat(store.listSummariesPaged(NAMESPACE, new PageRequest(null, null), false).size(), is(1));
        ArgumentCaptor<Bson> listed = ArgumentCaptor.forClass(Bson.class);
        verify(headerCollection).find(listed.capture());
        assertThat(asJson(listed.getValue()), containsString("\"metadata.status\": {\"$ne\": \"ARCHIVED\"}"));
    }

    @Test
    void give_the_ids_of_the_archived_documents_of_a_namespace() {
        stubFind(headerCollection, List.of(new Document(ID_FIELD, 3), new Document(ID_FIELD, 5), new Document("name", "no id")));

        assertThat(store.archivedHeaderIds(NAMESPACE), is(java.util.Set.of(3, 5)));
        ArgumentCaptor<Bson> filter = ArgumentCaptor.forClass(Bson.class);
        verify(headerCollection).find(filter.capture());
        assertThat(asJson(filter.getValue()), containsString("\"metadata.status\": \"ARCHIVED\""));
    }
}
