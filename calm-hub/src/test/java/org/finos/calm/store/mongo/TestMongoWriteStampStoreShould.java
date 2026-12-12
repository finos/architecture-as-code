package org.finos.calm.store.mongo;

import com.mongodb.client.FindIterable;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.MongoDatabase;
import org.bson.Document;
import org.bson.conversions.Bson;
import org.finos.calm.domain.NumericResourceId;
import org.finos.calm.domain.WriteStamps;
import org.finos.calm.store.util.StampedFamily;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.is;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class TestMongoWriteStampStoreShould {

    private interface DocumentMongoCollection extends MongoCollection<Document> {
    }

    private interface DocumentFindIterable extends FindIterable<Document> {
    }

    private static final Document STAMPED = new Document("version", "1.0.0")
            .append("creationDateTime", "2026-11-30T10:15:30.123Z").append("createdBy", "alice")
            .append("updateDateTime", "2026-11-30T11:15:30.123Z").append("updatedBy", "bob");

    private MongoDatabase database;
    private MongoCollection<Document> versions;
    private FindIterable<Document> found;
    private MongoWriteStampStore reader;

    @BeforeEach
    void setup() {
        database = mock(MongoDatabase.class);
        versions = mock(DocumentMongoCollection.class);
        found = mock(DocumentFindIterable.class);
        when(database.getCollection(any())).thenReturn(mock(DocumentMongoCollection.class));
        when(database.getCollection("architectureVersions")).thenReturn(versions);
        when(database.getCollection("documentVersions")).thenReturn(versions);
        when(versions.find(any(Bson.class))).thenReturn(found);
        when(found.projection(any())).thenReturn(found);
        reader = new MongoWriteStampStore(database);
    }

    @Test
    void read_the_stamps_of_one_version() {
        when(found.first()).thenReturn(STAMPED);

        WriteStamps stamps = reader.getVersionStamps(StampedFamily.ARCHITECTURE, null, "finos", new NumericResourceId(1), "1-0-0");

        assertThat(stamps, is(new WriteStamps("2026-11-30T10:15:30.123Z", "alice", "2026-11-30T11:15:30.123Z", "bob")));
        ArgumentCaptor<Bson> filter = ArgumentCaptor.forClass(Bson.class);
        verify(versions).find(filter.capture());
        assertThat(filter.getValue().toBsonDocument().toJson(), containsString("\"1.0.0\""));
    }

    @Test
    void give_the_stored_stamps_for_last_modified() {
        when(found.first()).thenReturn(STAMPED);

        WriteStamps stamps = reader.getCachedVersionStamps(StampedFamily.ARCHITECTURE, null, "finos",
                new NumericResourceId(1), "1-0-0");

        assertThat(stamps, is(new WriteStamps("2026-11-30T10:15:30.123Z", "alice", "2026-11-30T11:15:30.123Z", "bob")));
    }

    @Test
    void read_the_stamps_of_each_version_in_version_order() {
        doAnswer(invocation -> {
            Consumer<Document> consumer = invocation.getArgument(0);
            List.of(new Document("version", "1.10.0"), STAMPED).forEach(consumer);
            return null;
        }).when(found).forEach(any());

        Map<String, WriteStamps> stamps = reader.getVersionStamps(StampedFamily.ARCHITECTURE, null, "finos", new NumericResourceId(1));

        assertThat(List.copyOf(stamps.keySet()), is(List.of("1.0.0", "1.10.0")));
        assertThat(stamps.get("1.10.0"), is(WriteStamps.NONE));
    }

    @Test
    void filter_a_family_with_a_discriminator_by_its_subtype() {
        when(found.first()).thenReturn(null);

        WriteStamps stamps = reader.getVersionStamps(StampedFamily.DOCUMENT, "knowledge", "finos", new NumericResourceId(1), "1.0.0");

        assertThat(stamps, is(WriteStamps.NONE));
        ArgumentCaptor<Bson> filter = ArgumentCaptor.forClass(Bson.class);
        verify(versions).find(filter.capture());
        assertThat(filter.getValue().toBsonDocument().toJson(), containsString("\"documentType\": \"knowledge\""));
    }
}
