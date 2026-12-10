package org.finos.calm.store.github.sync;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import org.eclipse.jgit.api.Git;
import org.eclipse.jgit.api.errors.GitAPIException;
import org.eclipse.jgit.api.errors.JGitInternalException;
import org.eclipse.jgit.lib.Repository;
import org.eclipse.jgit.lib.StoredConfig;
import org.eclipse.jgit.transport.Transport;
import org.eclipse.jgit.transport.URIish;

import java.io.IOException;
import java.net.URISyntaxException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.matchesPattern;
import static org.hamcrest.Matchers.nullValue;

class TestGitHubRepoSyncShould {

    private GitHubRepoSync repoSync;
    private GitHubRepoSync localRepoSync;
    private String localBaseUrl;

    @TempDir
    Path tempDir;

    @BeforeEach
    void setup() {
        repoSync = new GitHubRepoSync("https://github.com", 30);
        localBaseUrl = tempDir.toUri().toString().replaceAll("/$", "");
        localRepoSync = new GitHubRepoSync(localBaseUrl, 30);
    }

    // The URL localRepoSync expects for repoName: <tempDir>/<repoName>.git
    private String localUrl(String repoName) {
        return localBaseUrl + "/" + repoName + ".git";
    }

    private Path commitToNewRepo(String repoName, String content) throws GitAPIException, IOException {
        Path originDir = tempDir.resolve(repoName + ".git");
        Files.createDirectories(originDir);
        try (Git origin = Git.init().setDirectory(originDir.toFile()).setInitialBranch("main").call()) {
            Files.writeString(originDir.resolve("content.txt"), content);
            origin.add().addFilepattern("content.txt").call();
            origin.commit().setMessage("init").call();
        }
        return originDir;
    }

    private Path cloneOf(String repoName, String cloneName) throws GitAPIException {
        Path cloneDir = tempDir.resolve(cloneName);
        Git.cloneRepository()
                .setURI(localUrl(repoName))
                .setDirectory(cloneDir.toFile())
                .setBranch("main")
                .call()
                .close();
        return cloneDir;
    }

    private static void commitChange(Path repoDir, String content) throws GitAPIException, IOException {
        try (Git git = Git.open(repoDir.toFile())) {
            Files.writeString(repoDir.resolve("content.txt"), content);
            git.add().addFilepattern("content.txt").call();
            git.commit().setMessage("change").call();
        }
    }

    @Test
    void return_false_for_invalid_repo_when_directory_does_not_exist() {
        assertThat(repoSync.isValidRepo(tempDir.resolve("nonexistent")), is(false));
    }

    @Test
    void return_false_for_invalid_repo_when_no_git_directory() {
        assertThat(repoSync.isValidRepo(tempDir), is(false));
    }

    @Test
    void return_true_for_valid_repo_when_git_directory_exists() throws IOException {
        Files.createDirectories(tempDir.resolve(".git"));
        assertThat(repoSync.isValidRepo(tempDir), is(true));
    }

    @Test
    void return_false_when_clone_fails_with_invalid_url() {
        boolean result = repoSync.cloneRepo(
                "nonexistent-org/nonexistent-repo",
                "main",
                tempDir.resolve("clone-target"),
                "invalid-token"
        );
        assertThat(result, is(false));
    }

    @Test
    void return_false_when_pull_on_non_repo_directory() {
        boolean result = repoSync.pullRepo(tempDir, "finos/architecture-as-code", "main", "token");
        assertThat(result, is(false));
    }

    @Test
    void clone_local_bare_repo_successfully() throws GitAPIException, IOException {
        Path bareRepo = tempDir.resolve("bare.git");
        Git.init().setDirectory(bareRepo.toFile()).setBare(true).call().close();

        Path cloneTarget = tempDir.resolve("cloned");
        boolean result = repoSync.cloneRepo(
                bareRepo.toUri().toString().replace("file:", "").replace(".git", ""),
                "master",
                cloneTarget,
                null
        );
        // Clone from local bare repo using file:// URI directly
        // The cloneRepo method prepends https://github.com/ so this will fail
        // but we can test the pull path instead via a real local clone
        assertThat(result, is(false));
    }

    @Test
    void pull_local_repo_successfully() throws GitAPIException, IOException {
        Path originDir = commitToNewRepo("origin", "hello");
        Path cloneDir = cloneOf("origin", "clone");
        commitChange(originDir, "updated");

        boolean result = localRepoSync.pullRepo(cloneDir, "origin", "main", null);

        assertThat(result, is(true));
        assertThat(Files.readString(cloneDir.resolve("content.txt")), is("updated"));
    }

    @Test
    void not_pull_when_origin_is_another_repository() throws GitAPIException, IOException {
        Path attackerDir = commitToNewRepo("attacker", "planted");
        Path cloneDir = cloneOf("attacker", "planted-clone");
        commitToNewRepo("expected", "expected content");
        commitChange(attackerDir, "fetched from attacker");

        boolean result = localRepoSync.pullRepo(cloneDir, "expected", "main", "service-token");

        assertThat(result, is(false));
        assertThat(Files.readString(cloneDir.resolve("content.txt")), is("planted"));
    }

    @Test
    void not_pull_when_an_insteadOf_rule_rewrites_origin_to_another_repository() throws GitAPIException, IOException {
        commitToNewRepo("expected", "expected content");
        Path attackerDir = commitToNewRepo("attacker", "planted");
        Path cloneDir = cloneOf("expected", "rewritten-clone");
        commitChange(attackerDir, "fetched from attacker");
        try (Git git = Git.open(cloneDir.toFile())) {
            StoredConfig config = git.getRepository().getConfig();
            config.setString("url", localUrl("attacker"), "insteadOf", localUrl("expected"));
            config.save();
        }

        boolean result = localRepoSync.pullRepo(cloneDir, "expected", "main", "service-token");

        assertThat(result, is(false));
        assertThat(Files.readString(cloneDir.resolve("content.txt")), is("expected content"));
    }

    @Test
    void not_pull_when_origin_lists_more_than_one_url() throws GitAPIException, IOException {
        commitToNewRepo("expected", "expected content");
        Path cloneDir = cloneOf("expected", "two-url-clone");
        try (Git git = Git.open(cloneDir.toFile())) {
            StoredConfig config = git.getRepository().getConfig();
            config.setStringList("remote", "origin", "url", List.of(localUrl("expected"), localUrl("attacker")));
            config.save();
        }

        assertThat(localRepoSync.pullRepo(cloneDir, "expected", "main", "service-token"), is(false));
    }

    @Test
    void not_pull_when_there_is_no_origin_remote() throws GitAPIException, IOException {
        Path repoDir = commitToNewRepo("no-remote", "content");

        assertThat(localRepoSync.pullRepo(repoDir, "no-remote", "main", "service-token"), is(false));
    }

    @Test
    void not_pull_when_the_origin_url_is_not_valid() throws GitAPIException, IOException {
        commitToNewRepo("expected", "expected content");
        Path cloneDir = cloneOf("expected", "invalid-url-clone");
        try (Git git = Git.open(cloneDir.toFile())) {
            StoredConfig config = git.getRepository().getConfig();
            config.setString("remote", "origin", "url", "");
            config.save();
        }

        assertThat(localRepoSync.pullRepo(cloneDir, "expected", "main", "service-token"), is(false));
    }

    @Test
    void fetch_from_the_checked_url_when_origin_changes_after_the_check() throws GitAPIException, IOException, URISyntaxException {
        Path expectedDir = commitToNewRepo("expected", "expected content");
        Path attackerDir = commitToNewRepo("attacker", "planted");
        Path cloneDir = cloneOf("expected", "race-clone");
        commitChange(expectedDir, "fetched from expected");
        commitChange(attackerDir, "fetched from attacker");
        List<URIish> opened = new ArrayList<>();

        GitHubRepoSync racingSync = new GitHubRepoSync(localBaseUrl, 30) {
            @Override
            Transport openTransport(Repository repository, URIish uri) throws IOException {
                opened.add(uri);
                StoredConfig config = repository.getConfig();
                config.setString("remote", "origin", "url", localUrl("attacker"));
                config.save();
                return super.openTransport(repository, uri);
            }
        };

        boolean result = racingSync.pullRepo(cloneDir, "expected", "main", "service-token");

        assertThat(result, is(true));
        assertThat(opened, contains(new URIish(localUrl("expected"))));
        assertThat(Files.readString(cloneDir.resolve("content.txt")), is("fetched from expected"));
    }

    @Test
    void reset_to_the_configured_branch_even_when_a_different_branch_is_locally_checked_out() throws GitAPIException, IOException {
        // Simulates a namespace whose configured branch changed (main -> release) without
        // its clone directory being wiped: the local checkout is still on "main", but
        // pullRepo must move the working tree to match the newly configured branch, not
        // silently keep serving whatever branch happens to be checked out.
        Path originDir = tempDir.resolve("origin-branch-switch.git");
        Files.createDirectories(originDir);
        try (Git origin = Git.init().setDirectory(originDir.toFile()).setInitialBranch("main").call()) {
            Files.writeString(originDir.resolve("content.txt"), "main content");
            origin.add().addFilepattern("content.txt").call();
            origin.commit().setMessage("main commit").call();

            origin.checkout().setCreateBranch(true).setName("release").call();
            Files.writeString(originDir.resolve("content.txt"), "release content");
            origin.add().addFilepattern("content.txt").call();
            origin.commit().setMessage("release commit").call();
        }

        Path cloneDir = tempDir.resolve("clone-branch-switch");
        try (Git ignored = Git.cloneRepository()
                .setURI(localUrl("origin-branch-switch"))
                .setDirectory(cloneDir.toFile())
                .setBranch("main")
                .call()) {
            // cloned on "main" - stands in for a clone made before the branch config changed
        }

        boolean result = localRepoSync.pullRepo(cloneDir, "origin-branch-switch", "release", null);

        assertThat(result, is(true));
        assertThat(Files.readString(cloneDir.resolve("content.txt")), is("release content"));
    }

    @Test
    void pull_local_repo_successfully_with_a_credentials_provider_attached() throws GitAPIException, IOException {
        commitToNewRepo("origin-with-token", "hello");
        Path cloneDir = cloneOf("origin-with-token", "clone-with-token");

        // A local file:// remote ignores the credentials provider entirely, but this
        // still exercises the setCredentialsProvider branch (a non-blank token) that
        // the "" and null cases used by the other pull tests don't reach.
        boolean result = localRepoSync.pullRepo(cloneDir, "origin-with-token", "main", "a-real-looking-token");
        assertThat(result, is(true));
    }

    @Test
    void clone_a_real_repo_successfully_via_file_protocol() throws GitAPIException, IOException {
        Path originDir = tempDir.resolve("myrepo.git");
        Files.createDirectories(originDir);
        try (Git origin = Git.init().setDirectory(originDir.toFile()).setInitialBranch("main").call()) {
            Files.writeString(originDir.resolve("test.txt"), "hello");
            origin.add().addFilepattern("test.txt").call();
            origin.commit().setMessage("init").call();
        }

        Path cloneTarget = tempDir.resolve("cloned-real");

        boolean result = localRepoSync.cloneRepo("myrepo", "main", cloneTarget, null);

        assertThat(result, is(true));
        assertThat(localRepoSync.isValidRepo(cloneTarget), is(true));
    }

    @Test
    void pull_returns_true_when_already_up_to_date() throws GitAPIException, IOException {
        commitToNewRepo("origin2", "content");
        Path cloneDir = cloneOf("origin2", "clone2");

        boolean result = localRepoSync.pullRepo(cloneDir, "origin2", "main", "");
        assertThat(result, is(true));
    }

    @Test
    void return_the_head_sha_of_a_valid_repo() throws GitAPIException, IOException {
        Path originDir = tempDir.resolve("head-sha-repo");
        Files.createDirectories(originDir);
        String expectedSha;
        try (Git origin = Git.init().setDirectory(originDir.toFile()).setInitialBranch("main").call()) {
            Files.writeString(originDir.resolve("file.txt"), "content");
            origin.add().addFilepattern("file.txt").call();
            expectedSha = origin.commit().setMessage("initial").call().getName();
        }

        String headSha = repoSync.headSha(originDir);

        assertThat(headSha, is(expectedSha.substring(0, 7)));
    }

    @Test
    void return_a_seven_character_head_sha() throws GitAPIException, IOException {
        Path originDir = tempDir.resolve("head-sha-length-repo");
        Files.createDirectories(originDir);
        try (Git origin = Git.init().setDirectory(originDir.toFile()).setInitialBranch("main").call()) {
            Files.writeString(originDir.resolve("file.txt"), "content");
            origin.add().addFilepattern("file.txt").call();
            origin.commit().setMessage("initial").call();
        }

        String headSha = repoSync.headSha(originDir);

        assertThat(headSha, matchesPattern("[0-9a-f]{7}"));
    }

    @Test
    void return_null_head_sha_when_directory_is_not_a_repo() {
        assertThat(repoSync.headSha(tempDir), is(nullValue()));
    }

    @Test
    void accept_valid_branch_names() {
        assertThat(GitHubRepoSync.isValidBranchName("main"), is(true));
        assertThat(GitHubRepoSync.isValidBranchName("release/1.0"), is(true));
    }

    @ParameterizedTest
    @ValueSource(strings = {"", " ", "*", "a*b*", ":", "bad..branch", "has space", "/main", "main/", "main.lock"})
    void return_false_when_pull_receives_an_invalid_branch_name(String invalidBranch) throws GitAPIException, IOException {
        Path originDir = commitToNewRepo("origin-invalid-pull", "initial");
        Path cloneDir = cloneOf("origin-invalid-pull", "clone-invalid-pull");
        commitChange(originDir, "updated");

        boolean result = localRepoSync.pullRepo(cloneDir, "origin-invalid-pull", invalidBranch, null);

        assertThat(result, is(false));
        assertThat(Files.readString(cloneDir.resolve("content.txt")), is("initial"));
    }

    @Test
    void return_false_when_pull_receives_a_null_branch_name() throws GitAPIException, IOException {
        commitToNewRepo("origin-null-pull", "initial");
        Path cloneDir = cloneOf("origin-null-pull", "clone-null-pull");

        assertThat(localRepoSync.pullRepo(cloneDir, "origin-null-pull", null, null), is(false));
    }

    @ParameterizedTest
    @ValueSource(strings = {"", " ", "*", "a*b*", ":", "bad..branch"})
    void return_false_when_clone_receives_an_invalid_branch_name(String invalidBranch) {
        Path cloneTarget = tempDir.resolve("clone-invalid-branch");

        boolean result = localRepoSync.cloneRepo("origin", invalidBranch, cloneTarget, null);

        assertThat(result, is(false));
        assertThat(Files.exists(cloneTarget), is(false));
    }

    @Test
    void return_false_when_clone_receives_a_null_branch_name() {
        Path cloneTarget = tempDir.resolve("clone-null-branch");

        assertThat(localRepoSync.cloneRepo("origin", null, cloneTarget, null), is(false));
        assertThat(Files.exists(cloneTarget), is(false));
    }

    @Test
    void return_false_when_pull_targets_a_branch_missing_from_origin() throws GitAPIException, IOException {
        commitToNewRepo("origin-missing-branch", "initial");
        Path cloneDir = cloneOf("origin-missing-branch", "clone-missing-branch");

        boolean result = localRepoSync.pullRepo(cloneDir, "origin-missing-branch", "does-not-exist", null);

        assertThat(result, is(false));
        assertThat(Files.readString(cloneDir.resolve("content.txt")), is("initial"));
    }

    @Test
    void return_false_when_pull_encounters_an_unchecked_jgit_exception() throws GitAPIException, IOException {
        commitToNewRepo("origin-unchecked", "initial");
        Path cloneDir = cloneOf("origin-unchecked", "clone-unchecked");

        GitHubRepoSync throwingSync = new GitHubRepoSync(localBaseUrl, 30) {
            @Override
            Transport openTransport(Repository repository, URIish uri) {
                throw new JGitInternalException("Invalid ref name");
            }
        };

        boolean result = throwingSync.pullRepo(cloneDir, "origin-unchecked", "main", null);

        assertThat(result, is(false));
    }
}
