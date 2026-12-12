package org.finos.calm.store.github;

import org.finos.calm.domain.GitHubResourceId;
import org.finos.calm.domain.NumericResourceId;
import org.finos.calm.domain.WriteStamps;
import org.finos.calm.domain.conventions.ConventionType;
import org.finos.calm.domain.exception.ControlNotFoundException;
import org.finos.calm.domain.exception.ConventionNotFoundException;
import org.finos.calm.store.github.api.FileCommit;
import org.finos.calm.store.github.api.GitHubFileHistoryClient;
import org.finos.calm.store.github.registry.RegistryEntry;
import org.finos.calm.store.github.registry.RegistryResourceType;
import org.finos.calm.store.github.registry.ResourceRegistry;
import org.finos.calm.store.github.sync.GitHubCloneManager;
import org.finos.calm.store.util.StampedFamily;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

import java.nio.file.Path;
import java.util.List;
import java.util.Optional;
import java.util.Map;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.anEmptyMap;
import static org.hamcrest.Matchers.is;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class TestGitHubWriteStampStoreShould {

    private static final GitHubResourceId ID = new GitHubResourceId("api", null, null);
    private static final List<FileCommit> HISTORY = List.of(
            new FileCommit("aaaaaaa", "Git User", "2026-11-29T10:00:00.000Z"),
            new FileCommit("bbbbbbb", "octocat", "2026-11-30T11:15:30.000Z"));
    private static final WriteStamps SECOND =
            new WriteStamps("2026-11-30T11:15:30.000Z", "octocat", "2026-11-30T11:15:30.000Z", "octocat");

    private ResourceRegistry registry;
    private GitHubCloneManager cloneManager;
    private GitHubFileHistoryClient historyClient;
    private GitHubConventionStore conventionStore;
    private GitHubControlStore controlStore;
    private GitHubWriteStampStore store;
    private RegistryEntry entry;

    @BeforeEach
    void setup() {
        registry = mock(ResourceRegistry.class);
        cloneManager = mock(GitHubCloneManager.class);
        historyClient = mock(GitHubFileHistoryClient.class);
        conventionStore = mock(GitHubConventionStore.class);
        controlStore = mock(GitHubControlStore.class);
        store = new GitHubWriteStampStore(registry, cloneManager, historyClient, conventionStore, controlStore);
        entry = mock(RegistryEntry.class);
        when(entry.filePath()).thenReturn(Path.of("architectures/api.json"));
        when(cloneManager.getRepoForNamespace(any())).thenReturn("org/repo");
        when(cloneManager.getBranchForNamespace(any())).thenReturn("main");
        when(historyClient.getFileHistory("org/repo", "main", "architectures/api.json")).thenReturn(HISTORY);
    }

    @Test
    void stamp_each_version_with_its_commit_author_and_time() {
        when(registry.find("finos", RegistryResourceType.ARCHITECTURE, "api", null, null)).thenReturn(List.of(entry));

        Map<String, WriteStamps> stamps = store.getVersionStamps(StampedFamily.ARCHITECTURE, null, "finos", ID);

        assertThat(List.copyOf(stamps.keySet()), is(List.of("aaaaaaa", "bbbbbbb")));
        assertThat(stamps.get("bbbbbbb"), is(SECOND));
    }

    @Test
    void read_last_modified_from_the_cached_history_only() {
        when(registry.find("finos", RegistryResourceType.ARCHITECTURE, "api", null, null)).thenReturn(List.of(entry));
        when(historyClient.getCachedFileHistory("org/repo", "main", "architectures/api.json"))
                .thenReturn(Optional.of(HISTORY));

        assertThat(store.getCachedVersionStamps(StampedFamily.ARCHITECTURE, null, "finos", ID, "bbbbbbb"), is(SECOND));
        verify(historyClient, never()).getFileHistory(any(), any(), any());
    }

    @Test
    void give_no_last_modified_when_the_history_is_not_cached() {
        when(registry.find("finos", RegistryResourceType.ARCHITECTURE, "api", null, null)).thenReturn(List.of(entry));
        when(historyClient.getCachedFileHistory(any(), any(), any())).thenReturn(Optional.empty());

        assertThat(store.getCachedVersionStamps(StampedFamily.ARCHITECTURE, null, "finos", ID, "bbbbbbb"),
                is(WriteStamps.NONE));
        verify(historyClient, never()).getFileHistory(any(), any(), any());
    }

    @Test
    void match_a_full_sha_to_its_abbreviated_version() {
        when(registry.find("finos", RegistryResourceType.ARCHITECTURE, "api", null, null)).thenReturn(List.of(entry));

        assertThat(store.getVersionStamps(StampedFamily.ARCHITECTURE, null, "finos", ID, "bbbbbbb0123456789"), is(SECOND));
        assertThat(store.getVersionStamps(StampedFamily.ARCHITECTURE, null, "finos", ID, "ccccccc"), is(WriteStamps.NONE));
        assertThat(store.getVersionStamps(StampedFamily.ARCHITECTURE, null, "finos", ID, null), is(WriteStamps.NONE));
    }

    @ParameterizedTest
    @EnumSource(value = StampedFamily.class, names = {"PATTERN", "FLOW", "STANDARD", "INTERFACE", "TIMELINE"})
    void find_the_file_of_each_registry_type(StampedFamily family) {
        when(registry.find(any(), any(), any(), any(), any())).thenReturn(List.of(entry));

        assertThat(store.getVersionStamps(family, null, "finos", ID).get("bbbbbbb"), is(SECOND));
    }

    @Test
    void find_a_convention_through_its_store() throws Exception {
        when(conventionStore.entry("finos", ConventionType.C4_MAPPING, ID)).thenReturn(entry);

        assertThat(store.getVersionStamps(StampedFamily.CONVENTION, "c4-mapping", "finos", ID).get("bbbbbbb"), is(SECOND));
        assertThat(store.getVersionStamps(StampedFamily.CONVENTION, "unknown", "finos", ID), is(anEmptyMap()));
    }

    @Test
    void find_a_control_in_the_namespace_that_holds_it() throws Exception {
        when(controlStore.findControlEntry("security", ID)).thenReturn(entry);
        when(controlStore.findNamespaceForControl(entry)).thenReturn("finos");

        assertThat(store.getVersionStamps(StampedFamily.CONTROL_REQUIREMENT, null, "security", ID).get("bbbbbbb"),
                is(SECOND));
    }

    @Test
    void give_no_stamps_when_the_file_cannot_be_found() throws Exception {
        when(registry.find(any(), any(), any(), any(), any())).thenReturn(List.of());
        when(conventionStore.entry(any(), any(), any())).thenThrow(new ConventionNotFoundException());
        when(controlStore.findControlEntry(any(), any())).thenThrow(new ControlNotFoundException());

        assertThat(store.getVersionStamps(StampedFamily.ARCHITECTURE, null, "finos", ID), is(anEmptyMap()));
        assertThat(store.getVersionStamps(StampedFamily.ARCHITECTURE, null, "finos", new GitHubResourceId(" ", null, null)),
                is(anEmptyMap()));
        assertThat(store.getVersionStamps(StampedFamily.CONVENTION, "c4-mapping", "finos", ID), is(anEmptyMap()));
        assertThat(store.getVersionStamps(StampedFamily.CONTROL_REQUIREMENT, null, "security", ID), is(anEmptyMap()));
    }

    @Test
    void give_no_stamps_for_a_control_with_no_namespace() throws Exception {
        when(controlStore.findControlEntry("security", ID)).thenReturn(entry);
        when(controlStore.findNamespaceForControl(entry)).thenReturn(null);

        assertThat(store.getVersionStamps(StampedFamily.CONTROL_REQUIREMENT, null, "security", ID), is(anEmptyMap()));
    }

    @ParameterizedTest
    @EnumSource(value = StampedFamily.class, names = {"ADR", "DOCUMENT", "CONTROL_CONFIGURATION"})
    void give_no_stamps_for_a_type_that_github_mode_does_not_serve(StampedFamily family) {
        assertThat(store.getVersionStamps(family, null, "finos", ID), is(anEmptyMap()));
    }

    @Test
    void give_no_stamps_for_a_numeric_id_or_a_namespace_with_no_repository() {
        when(registry.find(any(), any(), any(), any(), any())).thenReturn(List.of(entry));
        when(cloneManager.getRepoForNamespace("other")).thenReturn(null);

        assertThat(store.getVersionStamps(StampedFamily.ARCHITECTURE, null, "finos", new NumericResourceId(1)),
                is(anEmptyMap()));
        assertThat(store.getVersionStamps(StampedFamily.ARCHITECTURE, null, "other", ID), is(anEmptyMap()));
    }
}
