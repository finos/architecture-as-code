package org.finos.calm.store.github.sync;

import org.eclipse.jgit.api.Git;
import org.eclipse.jgit.api.errors.GitAPIException;
import org.eclipse.jgit.api.errors.JGitInternalException;
import org.finos.calm.observability.GitHubMetrics;
import org.finos.calm.store.github.config.GitHubStoreConfig;
import org.finos.calm.store.github.registry.ResourceRegistry;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.Set;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasKey;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.nullValue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@MockitoSettings(strictness = Strictness.LENIENT)
@ExtendWith(MockitoExtension.class)
class TestGitHubCloneManagerShould {

    @Mock
    private GitHubRepoSync repoSync;

    @Mock
    private GitHubStoreConfig config;

    private GitHubCloneManager cloneManager;

    @BeforeEach
    void setup() {
        when(config.getCloneDirectory()).thenReturn(Path.of("/tmp/test-clones"));
        when(config.getServiceToken()).thenReturn("test-token");
        cloneManager = new GitHubCloneManager(repoSync, config);
    }

    @Test
    void start_in_initializing_state() {
        assertThat(cloneManager.getState(), equalTo(GitHubCloneManager.State.INITIALIZING));
    }

    @Test
    void transition_to_ready_when_no_namespaces_registered() {
        cloneManager.cloneAll();
        assertThat(cloneManager.getState(), equalTo(GitHubCloneManager.State.READY));
    }

    @Test
    void transition_to_ready_when_all_clones_succeed() {
        cloneManager.registerNamespace("finos", "finos/architecture-as-code", "main", Set.of());
        when(repoSync.isValidRepo(any())).thenReturn(false);
        when(repoSync.cloneRepo(eq("finos/architecture-as-code"), eq("main"), any(), eq("test-token")))
                .thenReturn(true);

        cloneManager.cloneAll();

        assertThat(cloneManager.getState(), equalTo(GitHubCloneManager.State.READY));
    }

    @Test
    void transition_to_failed_when_all_clones_fail() {
        cloneManager.registerNamespace("finos", "finos/architecture-as-code", "main", Set.of());
        when(repoSync.isValidRepo(any())).thenReturn(false);
        when(repoSync.cloneRepo(any(), any(), any(), any())).thenReturn(false);

        cloneManager.cloneAll();

        assertThat(cloneManager.getState(), equalTo(GitHubCloneManager.State.FAILED));
    }

    @Test
    void transition_to_degraded_when_some_clones_fail() {
        cloneManager.registerNamespace("ns1", "org/repo1", "main", Set.of());
        cloneManager.registerNamespace("ns2", "org/repo2", "main", Set.of());
        when(repoSync.isValidRepo(any())).thenReturn(false);
        when(repoSync.cloneRepo(eq("org/repo1"), eq("main"), any(), any())).thenReturn(true);
        when(repoSync.cloneRepo(eq("org/repo2"), eq("main"), any(), any())).thenReturn(false);

        cloneManager.cloneAll();

        assertThat(cloneManager.getState(), equalTo(GitHubCloneManager.State.DEGRADED));
    }

    @Test
    void pull_instead_of_clone_when_repo_already_exists() {
        cloneManager.registerNamespace("finos", "finos/architecture-as-code", "main", Set.of());
        when(repoSync.isValidRepo(any())).thenReturn(true);
        when(repoSync.pullRepo(any(), any(), any(), eq("test-token"))).thenReturn(true);

        cloneManager.cloneAll();

        verify(repoSync).pullRepo(Path.of("/tmp/test-clones/finos"), "finos/architecture-as-code", "main", "test-token");
        assertThat(cloneManager.getState(), equalTo(GitHubCloneManager.State.READY));
    }

    @Test
    void pull_the_configured_branch_not_whatever_is_locally_checked_out() {
        // A namespace's clone directory can already exist on disk (e.g. from before its
        // configured branch changed) - cloneAll() must resync it to the CONFIGURED
        // branch, not silently keep whatever branch happens to be checked out locally.
        cloneManager.registerNamespace("finos", "finos/architecture-as-code", "release", Set.of());
        when(repoSync.isValidRepo(any())).thenReturn(true);
        when(repoSync.pullRepo(any(), any(), eq("release"), eq("test-token"))).thenReturn(true);

        cloneManager.cloneAll();

        verify(repoSync).pullRepo(Path.of("/tmp/test-clones/finos"), "finos/architecture-as-code", "release", "test-token");
        assertThat(cloneManager.getState(), equalTo(GitHubCloneManager.State.READY));
    }

    @Test
    void skip_pull_all_when_still_cloning() {
        cloneManager.registerNamespace("finos", "finos/repo", "main", Set.of());
        // State is INITIALIZING, pullAll should be a no-op
        cloneManager.pullAll();
        assertThat(cloneManager.getState(), equalTo(GitHubCloneManager.State.INITIALIZING));
    }

    @Test
    void pull_all_repos_and_stay_ready() {
        cloneManager.registerNamespace("finos", "finos/repo", "main", Set.of());
        when(repoSync.isValidRepo(any())).thenReturn(false);
        when(repoSync.cloneRepo(any(), any(), any(), any())).thenReturn(true);
        cloneManager.cloneAll();

        when(repoSync.isValidRepo(any())).thenReturn(true);
        when(repoSync.pullRepo(any(), any(), any(), any())).thenReturn(true);
        cloneManager.pullAll();

        verify(repoSync).pullRepo(Path.of("/tmp/test-clones/finos"), "finos/repo", "main", "test-token");
        assertThat(cloneManager.getState(), equalTo(GitHubCloneManager.State.READY));
    }

    @Test
    void transition_to_failed_on_pull_all_when_all_fail() {
        cloneManager.registerNamespace("ns1", "org/repo1", "main", Set.of());
        when(repoSync.isValidRepo(any())).thenReturn(false);
        when(repoSync.cloneRepo(any(), any(), any(), any())).thenReturn(true);
        cloneManager.cloneAll();

        // pullAll falls back to cloneRepo when the dir is still invalid, same as cloneAll -
        // this only fails when that retry itself fails, not merely because the dir was invalid.
        when(repoSync.isValidRepo(any())).thenReturn(false);
        when(repoSync.cloneRepo(any(), any(), any(), any())).thenReturn(false);
        cloneManager.pullAll();

        assertThat(cloneManager.getState(), equalTo(GitHubCloneManager.State.FAILED));
    }

    @Test
    void recover_via_clone_fallback_on_pull_all_when_the_clone_dir_is_invalid() {
        cloneManager.registerNamespace("ns1", "org/repo1", "main", Set.of());
        when(repoSync.isValidRepo(any())).thenReturn(false);
        when(repoSync.cloneRepo(any(), any(), any(), any())).thenReturn(true);
        cloneManager.cloneAll();

        // A namespace whose initial clone left an invalid dir must be able to recover on the
        // very next pullAll tick, without a restart, by falling back to cloneRepo again.
        when(repoSync.isValidRepo(any())).thenReturn(false);
        when(repoSync.cloneRepo(any(), any(), any(), any())).thenReturn(true);
        cloneManager.pullAll();

        assertThat(cloneManager.getState(), equalTo(GitHubCloneManager.State.READY));
    }

    @Test
    void return_namespace_clone_paths() {
        cloneManager.registerNamespace("finos", "finos/repo", "main", Set.of());
        cloneManager.registerNamespace("team", "org/team-repo", "main", Set.of());

        Map<String, Path> paths = cloneManager.getNamespaceClonePaths();

        assertThat(paths, hasKey("finos"));
        assertThat(paths, hasKey("team"));
        assertThat(paths.get("finos"), equalTo(Path.of("/tmp/test-clones/finos")));
    }

    @Test
    void report_has_namespaces_correctly() {
        assertThat(cloneManager.hasNamespaces(), is(false));
        cloneManager.registerNamespace("finos", "finos/repo", "main", Set.of());
        assertThat(cloneManager.hasNamespaces(), is(true));
    }

    @Test
    void register_namespace_with_access_groups() {
        cloneManager.registerNamespace("finos", "finos/repo", "main", Set.of("group-a", "group-b"));
        assertThat(cloneManager.getAccessGroupsForNamespace("finos"), equalTo(Set.of("group-a", "group-b")));
    }

    @Test
    void return_empty_access_groups_for_unknown_namespace() {
        assertThat(cloneManager.getAccessGroupsForNamespace("unknown"), is(empty()));
    }

    @Test
    void return_repo_for_registered_namespace() {
        cloneManager.registerNamespace("finos", "finos/repo", "main", Set.of());
        assertThat(cloneManager.getRepoForNamespace("finos"), equalTo("finos/repo"));
    }

    @Test
    void return_null_for_unknown_namespace_repo() {
        assertThat(cloneManager.getRepoForNamespace("unknown"), is(nullValue()));
    }

    @Test
    void transition_to_degraded_on_pull_all_when_some_fail() {
        cloneManager.registerNamespace("ns1", "org/repo1", "main", Set.of());
        cloneManager.registerNamespace("ns2", "org/repo2", "main", Set.of());
        when(repoSync.isValidRepo(any())).thenReturn(false);
        when(repoSync.cloneRepo(any(), any(), any(), any())).thenReturn(true);
        cloneManager.cloneAll();

        when(repoSync.isValidRepo(Path.of("/tmp/test-clones/ns1"))).thenReturn(true);
        when(repoSync.isValidRepo(Path.of("/tmp/test-clones/ns2"))).thenReturn(true);
        when(repoSync.pullRepo(Path.of("/tmp/test-clones/ns1"), "org/repo1", "main", "test-token")).thenReturn(true);
        when(repoSync.pullRepo(Path.of("/tmp/test-clones/ns2"), "org/repo2", "main", "test-token")).thenReturn(false);
        cloneManager.pullAll();

        assertThat(cloneManager.getState(), equalTo(GitHubCloneManager.State.DEGRADED));
    }

    @Test
    void delegate_head_sha_to_repo_sync_for_a_registered_namespace() {
        cloneManager.registerNamespace("finos", "finos/repo", "main", Set.of());
        when(repoSync.headSha(Path.of("/tmp/test-clones/finos"))).thenReturn("abc1234");

        assertThat(cloneManager.headSha("finos"), equalTo("abc1234"));
    }

    @Test
    void return_null_head_sha_for_an_unregistered_namespace() {
        assertThat(cloneManager.headSha("unknown"), is(nullValue()));
    }

    @Test
    void continue_cloning_other_namespaces_when_one_throws_a_runtime_exception() {
        cloneManager.registerNamespace("ns1", "org/repo1", "main", Set.of());
        cloneManager.registerNamespace("ns2", "org/repo2", "main", Set.of());
        when(repoSync.isValidRepo(any())).thenReturn(false);
        when(repoSync.cloneRepo(eq("org/repo1"), eq("main"), any(), any()))
                .thenThrow(new JGitInternalException("Invalid ref name"));
        when(repoSync.cloneRepo(eq("org/repo2"), eq("main"), any(), any())).thenReturn(true);

        cloneManager.cloneAll();

        verify(repoSync).cloneRepo(eq("org/repo2"), eq("main"), any(), eq("test-token"));
        assertThat(cloneManager.getState(), equalTo(GitHubCloneManager.State.DEGRADED));
    }

    @Test
    void continue_pulling_other_namespaces_when_one_throws_a_runtime_exception() {
        cloneManager.registerNamespace("ns1", "org/repo1", "main", Set.of());
        cloneManager.registerNamespace("ns2", "org/repo2", "main", Set.of());
        when(repoSync.isValidRepo(any())).thenReturn(false);
        when(repoSync.cloneRepo(any(), any(), any(), any())).thenReturn(true);
        cloneManager.cloneAll();

        when(repoSync.isValidRepo(any())).thenReturn(true);
        when(repoSync.pullRepo(eq(Path.of("/tmp/test-clones/ns1")), eq("org/repo1"), eq("main"), eq("test-token")))
                .thenThrow(new IllegalArgumentException("Invalid RefSpec"));
        when(repoSync.pullRepo(eq(Path.of("/tmp/test-clones/ns2")), eq("org/repo2"), eq("main"), eq("test-token")))
                .thenReturn(true);

        cloneManager.pullAll();

        verify(repoSync).pullRepo(Path.of("/tmp/test-clones/ns2"), "org/repo2", "main", "test-token");
        assertThat(cloneManager.getState(), equalTo(GitHubCloneManager.State.DEGRADED));
    }

    @Test
    void sync_other_namespaces_and_rebuild_registry_when_one_namespace_has_a_bad_branch(@TempDir Path tempDir)
            throws GitAPIException, IOException {
        Path originsDir = tempDir.resolve("origins");
        Path clonesDir = tempDir.resolve("clones");
        Files.createDirectories(originsDir);
        Files.createDirectories(clonesDir);

        initLocalRepo(originsDir.resolve("bad-missing-repo.git"), "bad-missing-initial");
        initLocalRepo(originsDir.resolve("bad-wildcard-repo.git"), "bad-wildcard-initial");
        Path goodAOrigin = initLocalRepo(originsDir.resolve("good-a-repo.git"), "good-a-initial");
        Path goodBOrigin = initLocalRepo(originsDir.resolve("good-b-repo.git"), "good-b-initial");

        String baseUrl = originsDir.toUri().toString().replaceAll("/$", "");
        GitHubRepoSync realRepoSync = new GitHubRepoSync(baseUrl, 30);
        GitHubStoreConfig realConfig = new GitHubStoreConfig("", clonesDir.toString(), "https://api.github.com");

        // Initial healthy clone of all namespaces on "main", leaving clone directories on disk.
        GitHubCloneManager initialManager = new GitHubCloneManager(realRepoSync, realConfig);
        initialManager.registerNamespace("bad-missing", "bad-missing-repo", "main", Set.of());
        initialManager.registerNamespace("bad-wildcard", "bad-wildcard-repo", "main", Set.of());
        initialManager.registerNamespace("good-a", "good-a-repo", "main", Set.of());
        initialManager.registerNamespace("good-b", "good-b-repo", "main", Set.of());
        initialManager.cloneAll();
        assertThat(initialManager.getState(), equalTo(GitHubCloneManager.State.READY));

        // Update both healthy upstream repos, then restart with two namespaces pointed at bad branches.
        commitFileChange(goodAOrigin, "good-a-updated");
        commitFileChange(goodBOrigin, "good-b-updated");

        GitHubCloneManager restartedManager = new GitHubCloneManager(realRepoSync, realConfig);
        restartedManager.registerNamespace("bad-missing", "bad-missing-repo", "missing-branch", Set.of());
        restartedManager.registerNamespace("bad-wildcard", "bad-wildcard-repo", "*", Set.of());
        restartedManager.registerNamespace("good-a", "good-a-repo", "main", Set.of());
        restartedManager.registerNamespace("good-b", "good-b-repo", "main", Set.of());
        restartedManager.cloneAll();

        assertThat(restartedManager.getState(), equalTo(GitHubCloneManager.State.DEGRADED));
        assertThat(Files.readString(clonesDir.resolve("good-a/content.txt")), is("good-a-updated"));
        assertThat(Files.readString(clonesDir.resolve("good-b/content.txt")), is("good-b-updated"));

        // Subsequent scheduled sync with new upstream commits still fetches all healthy namespaces and rebuilds.
        commitFileChange(goodAOrigin, "good-a-second-update");
        commitFileChange(goodBOrigin, "good-b-second-update");
        ResourceRegistry registry = mock(ResourceRegistry.class);
        GitHubMetrics metrics = mock(GitHubMetrics.class);
        GitHubSyncScheduler scheduler = new GitHubSyncScheduler(restartedManager, registry, metrics, "github");

        scheduler.sync();

        assertThat(restartedManager.getState(), equalTo(GitHubCloneManager.State.DEGRADED));
        assertThat(Files.readString(clonesDir.resolve("good-a/content.txt")), is("good-a-second-update"));
        assertThat(Files.readString(clonesDir.resolve("good-b/content.txt")), is("good-b-second-update"));
        verify(registry).rebuild(restartedManager.getNamespaceClonePaths());
        verify(metrics).recordSyncFailure(any());
        verify(metrics, never()).recordSyncSuccess(any());
    }

    private static Path initLocalRepo(Path repoDir, String content) throws GitAPIException, IOException {
        Files.createDirectories(repoDir);
        try (Git git = Git.init().setDirectory(repoDir.toFile()).setInitialBranch("main").call()) {
            Files.writeString(repoDir.resolve("content.txt"), content);
            git.add().addFilepattern("content.txt").call();
            git.commit().setSign(false).setMessage("init").call();
        }
        return repoDir;
    }

    private static void commitFileChange(Path repoDir, String content) throws GitAPIException, IOException {
        try (Git git = Git.open(repoDir.toFile())) {
            Files.writeString(repoDir.resolve("content.txt"), content);
            git.add().addFilepattern("content.txt").call();
            git.commit().setSign(false).setMessage("update").call();
        }
    }
}
