package org.finos.calm.store.github.sync;

import io.quarkus.arc.lookup.LookupIfProperty;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import org.eclipse.jgit.api.CloneCommand;
import org.eclipse.jgit.api.Git;
import org.eclipse.jgit.api.ResetCommand;
import org.eclipse.jgit.api.errors.GitAPIException;
import org.eclipse.jgit.lib.NullProgressMonitor;
import org.eclipse.jgit.lib.ObjectId;
import org.eclipse.jgit.lib.Repository;
import org.eclipse.jgit.transport.RefSpec;
import org.eclipse.jgit.transport.RemoteConfig;
import org.eclipse.jgit.transport.Transport;
import org.eclipse.jgit.transport.URIish;
import org.eclipse.jgit.transport.UsernamePasswordCredentialsProvider;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.net.URISyntaxException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

/**
 * Handles git clone and sync operations for a single repository.
 * Uses fetch + reset instead of pull to handle upstream force-pushes gracefully.
 *
 * <p>Both {@link #cloneRepo} and {@link #pullRepo} set an explicit JGit transport timeout
 * ({@code calm.github.git.timeout-seconds}) — without one, an unresponsive remote hangs the
 * command indefinitely. That matters more here than a plain slow request: {@code pullRepo}
 * runs from {@link GitHubSyncScheduler}, which is {@code @Scheduled(concurrentExecution =
 * SKIP)} — a hung fetch doesn't just block one tick, it blocks every future tick from ever
 * starting (SKIP only prevents overlap, it doesn't time out a stuck execution), so the
 * namespace silently stops updating until the process is restarted.
 */
@LookupIfProperty(name = "calm.database.mode", stringValue = "github")
@ApplicationScoped
public class GitHubRepoSync {

    private static final Logger LOG = LoggerFactory.getLogger(GitHubRepoSync.class);

    private final String githubBaseUrl;
    private final int gitTimeoutSeconds;

    @Inject
    public GitHubRepoSync(@ConfigProperty(name = "calm.github.oauth.base-url", defaultValue = "https://github.com") String githubBaseUrl,
                           @ConfigProperty(name = "calm.github.git.timeout-seconds", defaultValue = "30") int gitTimeoutSeconds) {
        this.githubBaseUrl = githubBaseUrl;
        this.gitTimeoutSeconds = gitTimeoutSeconds;
    }

    static boolean isValidBranchName(String branch) {
        return branch != null
                && !branch.isEmpty()
                && Repository.isValidRefName("refs/heads/" + branch);
    }

    public boolean cloneRepo(String repoFullName, String branch, Path targetDir, String token) {
        if (!isValidBranchName(branch)) {
            LOG.error("Not cloning {}: invalid branch name '{}'", repoFullName, branch);
            return false;
        }
        String url = repoUrl(repoFullName);
        try {
            Files.createDirectories(targetDir);
            CloneCommand clone = Git.cloneRepository()
                    .setURI(url)
                    .setDirectory(targetDir.toFile())
                    .setBranch(branch)
                    .setDepth(1)
                    .setTimeout(gitTimeoutSeconds);

            if (token != null && !token.isBlank()) {
                clone.setCredentialsProvider(
                        new UsernamePasswordCredentialsProvider(token, ""));
            }

            try (Git git = clone.call()) {
                LOG.info("Cloned {} (branch: {}) to {}", repoFullName, branch, targetDir);
                return true;
            }
        } catch (GitAPIException | IOException | RuntimeException e) {
            LOG.error("Failed to clone {}: {}", repoFullName, e.getMessage());
            return false;
        }
    }

    /**
     * Fetches and hard-resets {@code repoDir} to {@code origin/<branch>}. {@code branch}
     * is the configured branch, deliberately not whatever the local checkout currently
     * happens to be on: if an operator changes a namespace's configured branch without
     * wiping its clone directory, {@code isValidRepo} still sees a valid repo and this
     * runs instead of a fresh clone - resetting to the configured branch (rather than the
     * stale local one) is what makes that change actually take effect, instead of leaving
     * the working tree permanently pointed at the old branch while
     * {@code GitHubFileHistoryClient} queries version history against the new one.
     *
     * <p>The fetch sends the service token, so it runs only when {@code origin} is the
     * repository configured for the namespace. A directory that {@link #cloneRepo} did
     * not create can name any remote. The fetch goes to the URL that was checked, not to
     * {@code origin} again: JGit reads the remote config again for each lookup.
     */
    public boolean pullRepo(Path repoDir, String repoFullName, String branch, String token) {
        if (!isValidBranchName(branch)) {
            LOG.error("Not syncing {}: invalid branch name '{}'", repoDir.getFileName(), branch);
            return false;
        }
        try (Git git = Git.open(repoDir.toFile())) {
            URIish expected;
            try {
                expected = new URIish(repoUrl(repoFullName));
                if (!List.of(expected).equals(new RemoteConfig(git.getRepository().getConfig(), "origin").getURIs())) {
                    LOG.error("Not syncing {}: its origin remote is not {}", repoDir.getFileName(), expected);
                    return false;
                }
            } catch (URISyntaxException e) {
                // The exception text holds the raw URL, which can hold credentials.
                LOG.error("Not syncing {}: a remote URL is not valid", repoDir.getFileName());
                return false;
            }

            try (Transport transport = openTransport(git.getRepository(), expected)) {
                transport.setTimeout(gitTimeoutSeconds);
                if (token != null && !token.isBlank()) {
                    transport.setCredentialsProvider(
                            new UsernamePasswordCredentialsProvider(token, ""));
                }
                transport.fetch(NullProgressMonitor.INSTANCE,
                        List.of(new RefSpec("+refs/heads/" + branch + ":refs/remotes/origin/" + branch)));
            }
            git.reset()
                    .setMode(ResetCommand.ResetType.HARD)
                    .setRef("origin/" + branch)
                    .call();

            LOG.debug("Fetched and reset {} to origin/{}", repoDir.getFileName(), branch);
            return true;
        } catch (GitAPIException | IOException | RuntimeException e) {
            LOG.error("Failed to sync {}: {}", repoDir.getFileName(), e.getMessage());
            return false;
        }
    }

    // Opened by URL, so the remote config (and its insteadOf rules) cannot change the destination.
    Transport openTransport(Repository repository, URIish uri) throws IOException {
        return Transport.open(repository, uri);
    }

    private String repoUrl(String repoFullName) {
        return githubBaseUrl + "/" + repoFullName + ".git";
    }

    public boolean isValidRepo(Path repoDir) {
        return Files.isDirectory(repoDir.resolve(".git"));
    }

    /**
     * The commit SHA a clone directory's working tree currently holds, truncated to 7
     * characters to match the abbreviated SHAs {@code GitHubFileHistoryClient} returns from
     * the GitHub commits API — a version list mixing 7-char and 40-char entries would be
     * inconsistent. Every clone is {@code --depth 1} ({@link #cloneRepo}), so this is the
     * only version the local tree can honestly attest to; anything else requires the API.
     *
     * @return the abbreviated HEAD SHA, or {@code null} if {@code repoDir} isn't a valid
     * git repository (mirrors {@link #isValidRepo} rather than throwing).
     */
    public String headSha(Path repoDir) {
        if (!isValidRepo(repoDir)) {
            return null;
        }
        try (Git git = Git.open(repoDir.toFile())) {
            ObjectId head = git.getRepository().resolve("HEAD");
            return head == null ? null : head.abbreviate(7).name();
        } catch (IOException e) {
            LOG.error("Failed to resolve HEAD for {}: {}", repoDir.getFileName(), e.getMessage());
            return null;
        }
    }
}
