package integration;

import com.mongodb.client.MongoClient;
import com.mongodb.client.MongoClients;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.MongoDatabase;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;
import jakarta.inject.Inject;
import org.bson.Document;
import org.finos.calm.domain.metadata.ArchiveStatus;
import org.finos.calm.domain.metadata.ItemMetadata;
import org.finos.calm.domain.metadata.MetadataPatch;
import org.finos.calm.store.PageRequest;
import org.finos.calm.store.util.MongoVersionDocumentStore;
import org.finos.calm.store.util.WriteStamp;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.nullValue;

/**
 * The metadata and archive operations of the Mongo version helper against a real database (#2856): the update
 * operators, the revision check and the list filters cannot be shown with a mock collection.
 */
@QuarkusTest
@TestProfile(IntegrationTestProfile.class)
public class MongoVersionMetadataIntegration {

    private static final String NAMESPACE = "metadata-it";
    private static final int ID = 7;
    private static final String CONTENT_ID_FIELD = "architectureId";

    @Inject
    MongoTestConnection mongoTestConnection;

    private MongoClient client;
    private MongoCollection<Document> headers;
    private MongoCollection<Document> versions;
    private MongoVersionDocumentStore store;
    private WriteStamp stamp = new WriteStamp("2026-12-01T10:00:00.000Z", "alice");

    @BeforeEach
    void setup() {
        client = MongoClients.create(mongoTestConnection.connectionString());
        MongoDatabase database = client.getDatabase(mongoTestConnection.database());
        headers = database.getCollection("metadataItHeaders");
        versions = database.getCollection("metadataItVersions");
        headers.drop();
        versions.drop();
        store = new MongoVersionDocumentStore(headers, versions, CONTENT_ID_FIELD, "Architecture", () -> stamp);
        store.createHeader(NAMESPACE, ID, "Doc", "A document");
        store.createFirstVersion(NAMESPACE, ID, new Document("title", "v1"));
        store.createVersion(NAMESPACE, ID, "2.0.0", new Document("title", "v2"));
    }

    @AfterEach
    void close() {
        headers.drop();
        versions.drop();
        client.close();
    }

    private static MetadataPatch patch(Object... keysAndValues) {
        if (keysAndValues.length % 2 != 0) {
            throw new IllegalArgumentException("Keys and values must come in pairs");
        }
        Map<String, Object> body = new HashMap<>();
        for (int i = 0; i + 1 < keysAndValues.length; i += 2) {
            body.put((String) keysAndValues[i], keysAndValues[i + 1]);
        }
        return MetadataPatch.parse(body);
    }

    @Test
    void archive_and_unarchive_a_document_without_changing_its_update_stamp() {
        Document before = headers.find(new Document(CONTENT_ID_FIELD, ID)).first();

        assertThat(store.patchHeaderMetadata(NAMESPACE, ID, patch("status", "ARCHIVED")), is(true));

        ItemMetadata archived = store.getHeaderMetadata(NAMESPACE, ID);
        assertThat(archived.status(), is(ArchiveStatus.ARCHIVED));
        assertThat(archived.archivedDateTime(), is("2026-12-01T10:00:00.000Z"));
        assertThat(archived.archivedBy(), is("alice"));
        Document after = headers.find(new Document(CONTENT_ID_FIELD, ID)).first();
        assertThat(after.getString("updateDateTime"), is(before.getString("updateDateTime")));
        assertThat(after.getString("updatedBy"), is(before.getString("updatedBy")));

        stamp = new WriteStamp("2026-12-02T10:00:00.000Z", "bob");
        store.patchHeaderMetadata(NAMESPACE, ID, patch("status", "ARCHIVED"));
        assertThat(store.getHeaderMetadata(NAMESPACE, ID).archivedBy(), is("alice"));

        store.patchHeaderMetadata(NAMESPACE, ID, patch("status", null));
        ItemMetadata active = store.getHeaderMetadata(NAMESPACE, ID);
        assertThat(active.status(), is(ArchiveStatus.ACTIVE));
        assertThat(active.archivedDateTime(), is(nullValue()));
        Document metadata = headers.find(new Document(CONTENT_ID_FIELD, ID)).first().get("metadata", Document.class);
        assertThat(metadata.containsKey("status"), is(false));
        assertThat(metadata.get("calm", Document.class).containsKey("archivedDateTime"), is(false));
    }

    @Test
    void merge_user_data_and_keep_it_when_the_archive_state_changes() {
        store.patchHeaderMetadata(NAMESPACE, ID, patch("user", Map.of("owner", "team", "tags", List.of("a"))));
        store.patchHeaderMetadata(NAMESPACE, ID, patch("user", mapWithNull("owner")));
        store.patchHeaderMetadata(NAMESPACE, ID, patch("status", "ARCHIVED"));

        assertThat(store.getHeaderMetadata(NAMESPACE, ID).user(), is(Map.of("tags", List.of("a"))));

        store.patchHeaderMetadata(NAMESPACE, ID, patch("user", null));
        assertThat(store.getHeaderMetadata(NAMESPACE, ID).user(), is(Map.of()));
    }

    @Test
    void show_a_document_archive_on_each_of_its_versions_and_the_earlier_date_when_both_are_archived() {
        store.patchVersionMetadata(NAMESPACE, ID, "2.0.0", patch("status", "ARCHIVED"));
        stamp = new WriteStamp("2026-12-03T10:00:00.000Z", "carol");
        store.patchHeaderMetadata(NAMESPACE, ID, patch("status", "ARCHIVED"));

        ItemMetadata first = store.getVersionMetadata(NAMESPACE, ID, "1.0.0");
        assertThat(first.status(), is(ArchiveStatus.ACTIVE));
        assertThat(first.archivedVia(), is(ItemMetadata.VIA_DOCUMENT));
        assertThat(first.archivedBy(), is("carol"));
        ItemMetadata second = store.getVersionMetadata(NAMESPACE, ID, "2.0.0");
        assertThat(second.archivedVia(), is(ItemMetadata.VIA_VERSION));
        assertThat(second.archivedBy(), is("alice"));
    }

    @Test
    void leave_out_archived_documents_and_versions_unless_asked() {
        store.createHeader(NAMESPACE, ID + 1, "Other", "Another document");
        store.patchVersionMetadata(NAMESPACE, ID, "2.0.0", patch("status", "ARCHIVED"));

        assertThat(store.listVersions(NAMESPACE, ID, false), is(List.of("1.0.0")));
        assertThat(store.listVersions(NAMESPACE, ID, true), is(List.of("1.0.0", "2.0.0")));

        store.patchHeaderMetadata(NAMESPACE, ID, patch("status", "ARCHIVED"));

        assertThat(store.listVersions(NAMESPACE, ID, false), is(List.of()));
        assertThat(store.countHeaders(NAMESPACE, false), is(1));
        assertThat(store.countHeaders(NAMESPACE, true), is(2));
        assertThat(store.listSummariesPaged(NAMESPACE, new PageRequest(null, null), false).size(), is(1));
        assertThat(store.listSummariesPaged(NAMESPACE, new PageRequest(null, null), true).size(), is(2));
    }

    @Test
    void lose_no_change_when_patches_of_one_document_run_at_the_same_time() throws Exception {
        int writers = 4;
        ExecutorService pool = Executors.newFixedThreadPool(writers);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<Boolean>> results = new ArrayList<>();
        for (int i = 0; i < writers; i++) {
            String key = "key" + i;
            results.add(pool.submit(() -> {
                start.await();
                return store.patchHeaderMetadata(NAMESPACE, ID, patch("user", Map.of(key, true)));
            }));
        }
        start.countDown();
        for (Future<Boolean> result : results) {
            assertThat(result.get(), is(true));
        }
        pool.shutdown();

        Map<String, Object> user = store.getHeaderMetadata(NAMESPACE, ID).user();
        for (int i = 0; i < writers; i++) {
            assertThat("key" + i, user.get("key" + i), is(true));
        }
    }

    @Test
    void patch_nothing_for_a_document_or_version_that_does_not_exist() {
        assertThat(store.patchHeaderMetadata(NAMESPACE, 999, patch("status", "ARCHIVED")), is(false));
        assertThat(store.patchVersionMetadata(NAMESPACE, ID, "9.0.0", patch("status", "ARCHIVED")), is(false));
        assertThat(store.getVersionMetadata(NAMESPACE, ID, "9.0.0"), is(nullValue()));
        assertThat(store.getHeaderMetadata(NAMESPACE, 999), is(nullValue()));
    }

    private static Map<String, Object> mapWithNull(String key) {
        Map<String, Object> map = new HashMap<>();
        map.put(key, null);
        return map;
    }
}
