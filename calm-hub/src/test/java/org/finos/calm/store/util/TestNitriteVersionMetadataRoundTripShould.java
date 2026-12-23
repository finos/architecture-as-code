package org.finos.calm.store.util;

import org.dizitart.no2.Nitrite;
import org.dizitart.no2.collection.NitriteCollection;
import org.finos.calm.domain.metadata.ArchiveStatus;
import org.finos.calm.domain.metadata.ItemMetadata;
import org.finos.calm.domain.metadata.MetadataPatch;
import org.finos.calm.testutil.TestMaps;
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
        return MetadataPatch.parse(TestMaps.of(keysAndValues));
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

    @Test
    void record_a_proposal_with_the_version_and_drop_it_when_a_later_write_replaces_the_content() {
        ProposalWrites.Proposal proposal = new ProposalWrites.Proposal("importer", true);
        ProposalWrites.run(proposal, () -> store.createVersion(NAMESPACE, ID, "3.0.0-SNAPSHOT", "{\"title\":\"v3\"}"));
        store.patchVersionMetadata(NAMESPACE, ID, "3.0.0-SNAPSHOT", patch("user", Map.of("owner", "team")));

        assertThat(store.getVersionMetadata(NAMESPACE, ID, "3.0.0-SNAPSHOT").proposal(), is(proposal.asMap()));
        assertThat(store.getVersionMetadata(NAMESPACE, ID, "2.0.0").proposal(), is(nullValue()));

        store.upsertVersion(NAMESPACE, ID, "3.0.0-SNAPSHOT", "{\"title\":\"v3 by hand\"}");

        ItemMetadata after = store.getVersionMetadata(NAMESPACE, ID, "3.0.0-SNAPSHOT");
        assertThat(after.proposal(), is(nullValue()));
        assertThat(after.user(), is(Map.of("owner", "team")));
    }

    @Test
    void record_a_later_proposal_on_a_snapshot_that_was_written_by_hand() {
        store.createVersion(NAMESPACE, ID, "3.0.0-SNAPSHOT", "{\"title\":\"v3\"}");
        ProposalWrites.Proposal proposal = new ProposalWrites.Proposal("importer", false);

        ProposalWrites.run(proposal, () -> {
            store.upsertVersion(NAMESPACE, ID, "3.0.0-SNAPSHOT", "{\"title\":\"v3 proposed\"}");
            return null;
        });

        assertThat(store.getVersionMetadata(NAMESPACE, ID, "3.0.0-SNAPSHOT").proposal(), is(proposal.asMap()));
    }

    @Test
    void drop_the_conversation_of_an_applied_change_when_a_reviewed_proposal_saves_over_it() {
        ProposalWrites.run(new ProposalWrites.Proposal("assistant", false, "c1"),
                () -> store.createVersion(NAMESPACE, ID, "3.0.0-SNAPSHOT", "{\"title\":\"v3\"}"));
        ProposalWrites.Proposal reviewed = new ProposalWrites.Proposal("assistant", true);

        ProposalWrites.run(reviewed, () -> {
            store.upsertVersion(NAMESPACE, ID, "3.0.0-SNAPSHOT", "{\"title\":\"v3 reviewed\"}");
            return null;
        });

        assertThat(store.getVersionMetadata(NAMESPACE, ID, "3.0.0-SNAPSHOT").proposal(), is(reviewed.asMap()));
    }
}
