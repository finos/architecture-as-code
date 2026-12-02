package org.finos.calm.store.github;

import org.finos.calm.domain.GitHubResourceId;
import org.finos.calm.domain.exception.GitHubWriteNotSupportedException;
import org.finos.calm.domain.metadata.ArchiveStatus;
import org.finos.calm.domain.metadata.MetadataPatch;
import org.finos.calm.store.util.StampedFamily;
import org.junit.jupiter.api.Test;

import java.util.Map;
import java.util.Set;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertThrows;

class TestGitHubResourceMetadataStoreShould {

    private static final GitHubResourceId ID = new GitHubResourceId("api", null, null);
    private final GitHubResourceMetadataStore store = new GitHubResourceMetadataStore();

    @Test
    void report_every_item_as_active_with_no_user_data() {
        assertThat(store.getDocumentMetadata(StampedFamily.ARCHITECTURE, null, "finos", ID).status(), is(ArchiveStatus.ACTIVE));
        assertThat(store.getVersionMetadata(StampedFamily.ARCHITECTURE, null, "finos", ID, "abc1234").user(), is(Map.of()));
        assertThat(store.getVersionMetadata(StampedFamily.ARCHITECTURE, null, "finos", ID, "abc1234").archivedDateTime(),
                is(nullValue()));
    }

    @Test
    void refuse_a_patch_because_github_mode_is_read_only() {
        MetadataPatch patch = MetadataPatch.parse(Map.of("status", "ARCHIVED"));

        assertThrows(GitHubWriteNotSupportedException.class,
                () -> store.patchDocumentMetadata(StampedFamily.ARCHITECTURE, null, "finos", ID, patch));
        assertThrows(GitHubWriteNotSupportedException.class,
                () -> store.patchVersionMetadata(StampedFamily.ARCHITECTURE, null, "finos", ID, "abc1234", patch));
    }

    @Test
    void archive_nothing() {
        assertThat(store.archivedDocumentIds(StampedFamily.ARCHITECTURE, null, "finos"), is(Set.of()));
        assertThat(store.hiddenVersions(StampedFamily.ARCHITECTURE, null, "finos", ID), is(Set.of()));
    }
}
