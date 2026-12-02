package org.finos.calm.store.mongo;

import com.mongodb.client.FindIterable;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.MongoDatabase;
import com.mongodb.client.result.UpdateResult;
import org.bson.Document;
import org.bson.conversions.Bson;
import org.finos.calm.domain.GitHubResourceId;
import org.finos.calm.domain.NumericResourceId;
import org.finos.calm.domain.metadata.ArchiveStatus;
import org.finos.calm.domain.metadata.ItemMetadata;
import org.finos.calm.domain.metadata.MetadataPatch;
import org.finos.calm.store.util.StampedFamily;
import org.finos.calm.store.util.WriteStamp;
import org.finos.calm.testutil.TestMaps;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class TestMongoResourceMetadataStoreShould {

    private interface DocumentMongoCollection extends MongoCollection<Document> {
    }

    private interface DocumentFindIterable extends FindIterable<Document> {
    }

    private static final WriteStamp STAMP = new WriteStamp("2026-12-01T10:00:00.000Z", "alice");
    private static final NumericResourceId ID = new NumericResourceId(1);

    private MongoCollection<Document> headers;
    private MongoCollection<Document> versions;
    private MongoCollection<Document> documentHeaders;
    private MongoResourceMetadataStore store;

    @BeforeEach
    void setup() {
        MongoDatabase database = mock(MongoDatabase.class);
        headers = mock(DocumentMongoCollection.class);
        versions = mock(DocumentMongoCollection.class);
        documentHeaders = mock(DocumentMongoCollection.class);
        when(database.getCollection("architectures")).thenReturn(headers);
        when(database.getCollection("architectureVersions")).thenReturn(versions);
        when(database.getCollection("documents")).thenReturn(documentHeaders);
        when(database.getCollection("documentVersions")).thenReturn(mock(DocumentMongoCollection.class));
        stubFind(headers, new Document("metadata", new Document("status", "ARCHIVED")));
        stubFind(versions, new Document("metadata", new Document()));
        stubFind(documentHeaders, new Document("metadata", new Document()));
        UpdateResult matched = UpdateResult.acknowledged(1, 1L, null);
        when(headers.updateOne(any(Bson.class), any(Bson.class))).thenReturn(matched);
        when(versions.updateOne(any(Bson.class), any(Bson.class))).thenReturn(matched);
        store = new MongoResourceMetadataStore(database, () -> STAMP);
    }

    private static void stubFind(MongoCollection<Document> collection, Document first) {
        FindIterable<Document> found = mock(DocumentFindIterable.class);
        when(collection.find(any(Bson.class))).thenReturn(found);
        when(found.projection(any())).thenReturn(found);
        when(found.first()).thenReturn(first);
    }

    private static MetadataPatch patch(Object... keysAndValues) {
        return MetadataPatch.parse(TestMaps.of(keysAndValues));
    }

    @Test
    void read_a_document_and_a_version_from_the_collections_of_the_family() {
        ItemMetadata document = store.getDocumentMetadata(StampedFamily.ARCHITECTURE, null, "finos", ID);
        ItemMetadata version = store.getVersionMetadata(StampedFamily.ARCHITECTURE, null, "finos", ID, "1.0.0");

        assertThat(document.status(), is(ArchiveStatus.ARCHIVED));
        assertThat(version.archivedVia(), is(nullValue()));
        assertThat(version.status(), is(ArchiveStatus.ACTIVE));
    }

    @Test
    void patch_a_document_in_its_header_and_a_version_in_its_version_collection() {
        assertThat(store.patchDocumentMetadata(StampedFamily.ARCHITECTURE, null, "finos", ID, patch("status", "ARCHIVED")), is(true));
        assertThat(store.patchVersionMetadata(StampedFamily.ARCHITECTURE, null, "finos", ID, "1.0.0",
                patch("user", Map.of("a", 1))), is(true));

        verify(headers).updateOne(any(Bson.class), any(Bson.class));
        verify(versions).updateOne(any(Bson.class), any(Bson.class));
    }

    @Test
    void use_the_discriminator_of_a_family_that_has_one() {
        assertThat(store.getDocumentMetadata(StampedFamily.DOCUMENT, "knowledge", "finos", ID).status(),
                is(ArchiveStatus.ACTIVE));
        verify(documentHeaders).find(any(Bson.class));
    }

    @Test
    void require_a_subtype_for_a_family_that_has_one() {
        assertThrows(IllegalArgumentException.class,
                () -> store.getDocumentMetadata(StampedFamily.DOCUMENT, null, "finos", ID));
    }

    @Test
    void find_nothing_for_an_id_that_is_not_numeric() {
        GitHubResourceId named = new GitHubResourceId("api", null, null);

        assertThat(store.getDocumentMetadata(StampedFamily.ARCHITECTURE, null, "finos", named), is(nullValue()));
        assertThat(store.getVersionMetadata(StampedFamily.ARCHITECTURE, null, "finos", named, "1.0.0"), is(nullValue()));
        assertThat(store.patchDocumentMetadata(StampedFamily.ARCHITECTURE, null, "finos", named, patch()), is(false));
        assertThat(store.patchVersionMetadata(StampedFamily.ARCHITECTURE, null, "finos", named, "1.0.0", patch()), is(false));
    }
}
