package integration;

import io.quarkus.test.common.QuarkusTestResourceLifecycleManager;
import org.eclipse.jgit.api.Git;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;

/**
 * Provisions two local, plain (non-bare) git repos - cloned over the file:// transport
 * exactly as {@code TestGitHubRepoSyncShould} proves works for a unit test - standing
 * in for two separate GitHub-hosted repos. "finos-repo" carries a control under the
 * "security" domain; "other-repo" carries one under "finance". Namespace "finos" is
 * configured with access group "group1", "other" with "group2" - see
 * {@link IntegrationTestGithubProfile} for how these feed calm.github.namespaces, and
 * GitHubUserAccessDomainReadIntegration for what this fixture is proving.
 *
 * <p>"finos-repo" also carries a {@code standard-nodes/rate-limit-policy.json} file -
 * see {@link GitHubReworkBehaviorIntegration} for what that proves (the Building
 * Block-to-Standard alias, and the "latest" removal, end to end against a real local clone
 * rather than a mock). Each repo also carries one {@code standards/searchable-*.json} file so
 * the namespace scoping of search can be proven.
 */
public class GitHubFixtureResource implements QuarkusTestResourceLifecycleManager {

    private static final Logger LOG = LoggerFactory.getLogger(GitHubFixtureResource.class);

    private Path originRoot;
    private Path cloneDirectory;

    @Override
    public Map<String, String> start() {
        try {
            originRoot = Files.createTempDirectory("calm-github-it-origin");
            cloneDirectory = Files.createTempDirectory("calm-github-it-clones");

            createRepo(originRoot.resolve("finos-repo.git"), Map.ofEntries(
                    Map.entry("controls/security/access-control.json", "{}"),
                    Map.entry("standard-nodes/rate-limit-policy.json", "{\"name\":\"Rate Limit Policy\"}"),
                    Map.entry("standards/searchable-standard.json", "{\"name\":\"Searchable Standard\"}"),
                    Map.entry("architectures/api.json", "{\"unique-id\":\"api\"}"),
                    Map.entry("flows/payments.json", "{\"unique-id\":\"payments\"}"),
                    Map.entry("timelines/roadmap.json", "{\"unique-id\":\"roadmap\"}"),
                    Map.entry("timelines/team/roadmap.json", "{\"unique-id\":\"team-roadmap\"}"),
                    Map.entry("patterns/foo.json", "{\"unique-id\":\"foo\"}"),
                    Map.entry("patterns/foo.dev.json", "{\"unique-id\":\"foo-dev\"}"),
                    Map.entry("conventions/c4-mapping/team-a/acme.json", "{\"unique-id\":\"acme\",\"node-types\":{}}"),
                    Map.entry("conventions/c4-mapping/team-b/acme.json", "{\"unique-id\":\"acme\",\"node-types\":{}}"),
                    Map.entry("adrs/0001-use-oauth2.json", "{\"title\":\"Use OAuth2\",\"status\":\"accepted\","
                            + "\"context-and-problem-statement\":\"We need auth\","
                            + "\"considered-options\":[{\"name\":\"OAuth2\",\"description\":\"Standard\"}],"
                            + "\"decision-outcome\":{\"chosen-option\":\"OAuth2\",\"rationale\":\"Common\"}}"),
                    Map.entry("adrs/kafka.json", "{\"slug\":\"event-streaming\",\"title\":\"Use Kafka\",\"status\":\"proposed\","
                            + "\"contextAndProblemStatement\":\"We need events\"}")
            ));
            createRepo(originRoot.resolve("other-repo.git"), Map.of(
                    "controls/finance/other-control.json", "{}",
                    "standards/searchable-other.json", "{\"name\":\"Searchable Other\"}"
            ));

            LOG.info("GitHub fixture repos created under {}", originRoot);
        } catch (Exception e) {
            throw new RuntimeException("Failed to set up GitHub fixture repos", e);
        }

        String baseUrl = originRoot.toUri().toString().replaceAll("/$", "");

        Map<String, String> config = Map.of(
                "calm.database.mode", "github",
                "calm.auth.enabled", "true",
                "calm.github.oauth.base-url", baseUrl,
                // Nothing listens on port 1: the commits-API call for version history fails fast
                // and the stores fall back to the clone's HEAD SHA, instead of reaching the real
                // api.github.com from a test.
                "calm.github.api-url", "http://127.0.0.1:1",
                "calm.github.clone-directory", cloneDirectory.toString(),
                "calm.github.namespaces", "finos|finos-repo|main|group1,other|other-repo|main|group2"
        );

        // Belt-and-braces alongside the returned Map above, mirroring EndToEndResource and
        // KeycloakTestResource - the Map alone has been unreliable across Quarkus versions
        // for propagating test resource config into @ConfigProperty-injected values
        // (quarkusio/quarkus#52919). Without this, GitHubStartupInitializer's onStart() sees
        // calm.database.mode still resolve to the %test. default ("mongo") and returns before
        // registering any namespace, leaving the registry permanently empty for the test.
        config.forEach(System::setProperty);

        return config;
    }

    private void createRepo(Path repoDir, Map<String, String> filesByRelativePath) throws Exception {
        Files.createDirectories(repoDir);
        try (Git git = Git.init().setDirectory(repoDir.toFile()).setInitialBranch("main").call()) {
            for (Map.Entry<String, String> file : filesByRelativePath.entrySet()) {
                Path target = repoDir.resolve(file.getKey());
                Files.createDirectories(target.getParent());
                Files.writeString(target, file.getValue());
            }
            git.add().addFilepattern(".").call();
            git.commit().setMessage("seed fixture content").call();
        }
    }

    @Override
    public void stop() {
        deleteRecursively(originRoot);
        deleteRecursively(cloneDirectory);
        for (String key : new String[]{"calm.database.mode", "calm.auth.enabled", "calm.github.oauth.base-url",
                "calm.github.api-url", "calm.github.clone-directory", "calm.github.namespaces"}) {
            System.clearProperty(key);
        }
    }

    private void deleteRecursively(Path root) {
        if (root == null) {
            return;
        }
        try (var paths = Files.walk(root)) {
            paths.sorted(java.util.Comparator.reverseOrder()).forEach(p -> {
                try {
                    Files.deleteIfExists(p);
                } catch (IOException ignored) {
                    // best-effort cleanup
                }
            });
        } catch (IOException ignored) {
            // best-effort cleanup
        }
    }
}
