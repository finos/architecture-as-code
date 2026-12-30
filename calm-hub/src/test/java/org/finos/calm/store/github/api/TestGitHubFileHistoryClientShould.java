package org.finos.calm.store.github.api;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.finos.calm.store.github.config.GitHubStoreConfig;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.nullValue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Exercises {@link GitHubFileHistoryClient} entirely through its public API
 * ({@link GitHubFileHistoryClient#getFileVersions} / {@link GitHubFileHistoryClient#getFileAtVersion})
 * against a real local {@link HttpServer} rather than reaching into package-private
 * helpers — {@code extractShas}/{@code extractNextLink} are private, and every branch
 * they have is reachable from the public surface.
 */
@MockitoSettings(strictness = Strictness.LENIENT)
@ExtendWith(MockitoExtension.class)
class TestGitHubFileHistoryClientShould {

    private static final String COMMIT = "abc1234000000000000000000000000000000000";

    @Mock
    private GitHubApiResponseCache cache;

    private HttpServer server;
    private final List<String> requests = new CopyOnWriteArrayList<>();

    @AfterEach
    void teardown() {
        if (server != null) {
            server.stop(0);
        }
    }

    private GitHubFileHistoryClient clientFor(String apiUrl) {
        return clientFor(apiUrl, "test-token", 100);
    }

    private GitHubFileHistoryClient clientFor(String apiUrl, String serviceToken, int maxVersions) {
        GitHubStoreConfig storeConfig = new GitHubStoreConfig(serviceToken, "/tmp/calm-hub-clones", apiUrl);
        return new GitHubFileHistoryClient(cache, storeConfig, 10, 10, maxVersions);
    }

    private GitHubFileHistoryClient fastTimeoutClientFor(String apiUrl) {
        GitHubStoreConfig storeConfig = new GitHubStoreConfig("test-token", "/tmp/calm-hub-clones", apiUrl);
        // A closed local port can hang until the connect/request timeout rather than
        // refusing instantly - keep this test fast rather than waiting out the
        // production 10s/30s defaults.
        return new GitHubFileHistoryClient(cache, storeConfig, 1, 1, 100);
    }

    @Test
    void return_cached_versions_when_available() {
        List<String> cachedVersions = List.of("abc1234", "def5678");
        when(cache.getVersions("org/repo", "main", "path/file.json")).thenReturn(Optional.of(cachedVersions));

        GitHubFileHistoryClient client = clientFor("https://api.github.com");
        List<String> result = client.getFileVersions("org/repo", "main", "path/file.json");

        assertThat(result, equalTo(cachedVersions));
    }

    @Test
    void return_empty_list_when_the_commits_api_returns_no_commits() throws Exception {
        when(cache.getVersions(any(), any(), any())).thenReturn(Optional.empty());

        server = HttpServer.create(new InetSocketAddress(0), 0);
        server.createContext("/repos/org/repo/commits", exchange -> {
            byte[] body = "[]".getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();

        GitHubFileHistoryClient client = clientFor("http://localhost:" + server.getAddress().getPort());
        List<String> result = client.getFileVersions("org/repo", "main", "path/file.json");

        assertThat(result, is(empty()));
    }

    @Test
    void return_empty_list_for_a_malformed_commits_response() throws Exception {
        when(cache.getVersions(any(), any(), any())).thenReturn(Optional.empty());

        server = HttpServer.create(new InetSocketAddress(0), 0);
        server.createContext("/repos/org/repo/commits", exchange -> {
            byte[] body = "not valid json".getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();

        GitHubFileHistoryClient client = clientFor("http://localhost:" + server.getAddress().getPort());
        List<String> result = client.getFileVersions("org/repo", "main", "path/file.json");

        assertThat(result, is(empty()));
    }

    @Test
    void return_empty_list_when_the_commits_request_connection_fails() throws Exception {
        when(cache.getVersions(any(), any(), any())).thenReturn(Optional.empty());

        server = HttpServer.create(new InetSocketAddress(0), 0);
        int freedPort = server.getAddress().getPort();
        server.stop(0);
        server = null;

        GitHubFileHistoryClient client = fastTimeoutClientFor("http://localhost:" + freedPort);
        List<String> result = client.getFileVersions("org/repo", "main", "path/file.json");

        assertThat(result, is(empty()));
    }

    @Test
    void not_send_an_authorization_header_when_the_service_token_is_blank() throws Exception {
        when(cache.getVersions(any(), any(), any())).thenReturn(Optional.empty());

        AtomicReference<String> capturedAuthHeader = new AtomicReference<>("not-set");
        server = HttpServer.create(new InetSocketAddress(0), 0);
        server.createContext("/repos/org/repo/commits", exchange -> {
            capturedAuthHeader.set(exchange.getRequestHeaders().getFirst("Authorization"));
            byte[] body = "[]".getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();

        GitHubFileHistoryClient client = clientFor("http://localhost:" + server.getAddress().getPort(), "", 100);
        client.getFileVersions("org/repo", "main", "path/file.json");

        assertThat(capturedAuthHeader.get(), is(nullValue()));
    }

    @Test
    void send_a_bearer_authorization_header_when_the_service_token_is_present() throws Exception {
        when(cache.getVersions(any(), any(), any())).thenReturn(Optional.empty());

        AtomicReference<String> capturedAuthHeader = new AtomicReference<>();
        server = HttpServer.create(new InetSocketAddress(0), 0);
        server.createContext("/repos/org/repo/commits", exchange -> {
            capturedAuthHeader.set(exchange.getRequestHeaders().getFirst("Authorization"));
            byte[] body = "[]".getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();

        GitHubFileHistoryClient client = clientFor("http://localhost:" + server.getAddress().getPort(), "ghp_secret", 100);
        client.getFileVersions("org/repo", "main", "path/file.json");

        assertThat(capturedAuthHeader.get(), equalTo("Bearer ghp_secret"));
    }

    @Test
    void extract_abbreviated_seven_character_shas_from_the_commits_response() throws Exception {
        when(cache.getVersions(any(), any(), any())).thenReturn(Optional.empty());

        String sha1 = "abcdef1234567890abcdef1234567890abcdef12";
        String sha2 = "1234567890abcdef1234567890abcdef12345678";
        server = HttpServer.create(new InetSocketAddress(0), 0);
        server.createContext("/repos/org/repo/commits", exchange -> {
            byte[] body = ("[{\"sha\":\"" + sha1 + "\",\"commit\":{}},{\"sha\":\"" + sha2 + "\",\"commit\":{}}]")
                    .getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();

        GitHubFileHistoryClient client = clientFor("http://localhost:" + server.getAddress().getPort());
        List<String> result = client.getFileVersions("org/repo", "main", "path/file.json");

        assertThat(result, contains("1234567", "abcdef1"));
    }

    @Test
    void limit_to_the_configured_max_versions() throws Exception {
        when(cache.getVersions(any(), any(), any())).thenReturn(Optional.empty());

        StringBuilder json = new StringBuilder("[");
        for (int i = 0; i < 15; i++) {
            if (i > 0) json.append(",");
            json.append(String.format("{\"sha\":\"%040x\"}", i));
        }
        json.append("]");

        server = HttpServer.create(new InetSocketAddress(0), 0);
        server.createContext("/repos/org/repo/commits", exchange -> {
            byte[] body = json.toString().getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();

        GitHubFileHistoryClient client = clientFor("http://localhost:" + server.getAddress().getPort(), "test-token", 5);
        List<String> result = client.getFileVersions("org/repo", "main", "path/file.json");

        assertThat(result, hasSize(5));
    }

    @Test
    void follow_pagination_across_multiple_pages_on_the_same_host() throws Exception {
        when(cache.getVersions(any(), any(), any())).thenReturn(Optional.empty());

        AtomicInteger callCount = new AtomicInteger();
        server = HttpServer.create(new InetSocketAddress(0), 0);
        server.createContext("/repos/org/repo/commits", exchange -> {
            int call = callCount.incrementAndGet();
            byte[] body;
            if (call == 1) {
                body = "[{\"sha\":\"1111111111111111111111111111111111111111\"}]".getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().add("Link",
                        "<http://localhost:" + server.getAddress().getPort() + "/repos/org/repo/commits?page=2>; rel=\"next\"");
            } else {
                body = "[{\"sha\":\"2222222222222222222222222222222222222222\"}]".getBytes(StandardCharsets.UTF_8);
            }
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();

        GitHubFileHistoryClient client = clientFor("http://localhost:" + server.getAddress().getPort());
        List<String> result = client.getFileVersions("org/repo", "main", "path/file.json");

        assertThat(callCount.get(), equalTo(2));
        assertThat(result, contains("2222222", "1111111"));
    }

    @Test
    void stop_paginating_when_no_link_header_is_present() throws Exception {
        when(cache.getVersions(any(), any(), any())).thenReturn(Optional.empty());

        AtomicInteger callCount = new AtomicInteger();
        server = HttpServer.create(new InetSocketAddress(0), 0);
        server.createContext("/repos/org/repo/commits", exchange -> {
            callCount.incrementAndGet();
            byte[] body = "[{\"sha\":\"1111111111111111111111111111111111111111\"}]".getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();

        GitHubFileHistoryClient client = clientFor("http://localhost:" + server.getAddress().getPort());
        List<String> result = client.getFileVersions("org/repo", "main", "path/file.json");

        assertThat(callCount.get(), equalTo(1));
        assertThat(result, contains("1111111"));
    }

    @Test
    void stop_paginating_when_the_next_link_points_at_a_different_host() throws Exception {
        when(cache.getVersions(any(), any(), any())).thenReturn(Optional.empty());

        server = HttpServer.create(new InetSocketAddress(0), 0);
        AtomicInteger callCount = new AtomicInteger();
        server.createContext("/repos/org/repo/commits", exchange -> {
            callCount.incrementAndGet();
            byte[] body = "[{\"sha\":\"1111111111111111111111111111111111111111\"}]".getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Link", "<http://evil.example.com/repos/org/repo/commits?page=2>; rel=\"next\"");
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();

        GitHubFileHistoryClient client = clientFor("http://localhost:" + server.getAddress().getPort());
        List<String> result = client.getFileVersions("org/repo", "main", "path/file.json");

        assertThat(callCount.get(), equalTo(1));
        assertThat(result, contains("1111111"));
    }

    @Test
    void stop_paginating_when_the_next_link_is_unparsable() throws Exception {
        when(cache.getVersions(any(), any(), any())).thenReturn(Optional.empty());

        server = HttpServer.create(new InetSocketAddress(0), 0);
        AtomicInteger callCount = new AtomicInteger();
        server.createContext("/repos/org/repo/commits", exchange -> {
            callCount.incrementAndGet();
            byte[] body = "[{\"sha\":\"1111111111111111111111111111111111111111\"}]".getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Link", "<not a valid uri with spaces>; rel=\"next\"");
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();

        GitHubFileHistoryClient client = clientFor("http://localhost:" + server.getAddress().getPort());
        List<String> result = client.getFileVersions("org/repo", "main", "path/file.json");

        assertThat(callCount.get(), equalTo(1));
        assertThat(result, contains("1111111"));
    }

    @Test
    void return_cached_content_at_sha_when_available() {
        when(cache.getContentAtSha("org/repo", "main", "path/file.json", "abc1234"))
                .thenReturn(Optional.of("{\"cached\":true}"));

        GitHubFileHistoryClient client = clientFor("https://api.github.com");
        String content = client.getFileAtVersion("org/repo", "main", "path/file.json", "abc1234");

        assertThat(content, equalTo("{\"cached\":true}"));
    }

    @Test
    void return_null_when_api_returns_non_200_for_content_at_sha() throws Exception {
        when(cache.getContentAtSha(any(), any(), any(), any())).thenReturn(Optional.empty());

        serveFile(404, "", COMMIT);

        GitHubFileHistoryClient client = clientFor("http://localhost:" + server.getAddress().getPort());
        String content = client.getFileAtVersion("org/repo", "main", "path/file.json", "abc1234");

        assertThat(content, is(nullValue()));
    }

    @Test
    void return_file_content_and_cache_it_on_a_200_response() throws Exception {
        when(cache.getContentAtSha(any(), any(), any(), any())).thenReturn(Optional.empty());

        serveFile(200, "{\"milestones\":[]}", COMMIT);

        GitHubFileHistoryClient client = clientFor("http://localhost:" + server.getAddress().getPort());
        String content = client.getFileAtVersion("org/repo", "main", "path/file.json", "abc1234");

        assertThat(content, equalTo("{\"milestones\":[]}"));
        verify(cache).putContentAtSha("org/repo", "main", "path/file.json", "abc1234", content);
    }

    // GitHub returns the content of a commit in any fork, and anyone can create one.
    @Test
    void return_null_and_cache_nothing_for_a_commit_that_is_not_on_the_branch() throws Exception {
        when(cache.getContentAtSha(any(), any(), any(), any())).thenReturn(Optional.empty());
        serveFile(200, "{\"from\":\"a fork\"}", "9999999999999999999999999999999999999999");

        GitHubFileHistoryClient client = clientFor("http://localhost:" + server.getAddress().getPort());

        assertThat(client.getFileAtVersion("org/repo", "main", "path/file.json", "abc1234"), is(nullValue()));
        verify(cache, never()).putContentAtSha(any(), any(), any(), any(), any());
    }

    @Test
    void return_file_content_for_the_full_sha_of_a_commit_on_the_branch() throws Exception {
        when(cache.getContentAtSha(any(), any(), any(), any())).thenReturn(Optional.empty());
        serveFile(200, "{\"on\":\"the branch\"}", COMMIT);

        GitHubFileHistoryClient client = clientFor("http://localhost:" + server.getAddress().getPort());

        assertThat(client.getFileAtVersion("org/repo", "main", "path/file.json", COMMIT), equalTo("{\"on\":\"the branch\"}"));
    }

    @Test
    void return_null_for_a_full_sha_that_only_starts_like_a_commit_on_the_branch() throws Exception {
        when(cache.getContentAtSha(any(), any(), any(), any())).thenReturn(Optional.empty());
        serveFile(200, "{\"from\":\"a fork\"}", COMMIT);

        GitHubFileHistoryClient client = clientFor("http://localhost:" + server.getAddress().getPort());

        assertThat(client.getFileAtVersion("org/repo", "main", "path/file.json", "abc1234fffffffffffffffffffffffffffffffff"), is(nullValue()));
    }

    @Test
    void return_null_when_the_branch_check_fails() throws Exception {
        when(cache.getContentAtSha(any(), any(), any(), any())).thenReturn(Optional.empty());
        serveFile(200, "{}", null);

        GitHubFileHistoryClient client = clientFor("http://localhost:" + server.getAddress().getPort());

        assertThat(client.getFileAtVersion("org/repo", "main", "path/file.json", "abc1234"), is(nullValue()));
    }

    // Another commit can start with the same 7 characters.
    @Test
    void ask_for_the_content_with_the_full_sha_of_the_commit_on_the_branch() throws Exception {
        when(cache.getContentAtSha(any(), any(), any(), any())).thenReturn(Optional.empty());
        serveFile(200, "{}", COMMIT);

        GitHubFileHistoryClient client = clientFor("http://localhost:" + server.getAddress().getPort());
        client.getFileAtVersion("org/repo", "release/1.0", "path/file.json", "abc1234");

        assertThat(requests, contains(
                "/repos/org/repo/compare/release/1.0...abc1234",
                "/repos/org/repo/contents/path/file.json?ref=" + COMMIT));
    }

    @Test
    void return_null_when_content_fetch_throws() throws Exception {
        when(cache.getContentAtSha(any(), any(), any(), any())).thenReturn(Optional.empty());

        // Bind a server purely to claim a free port, then stop it immediately -
        // nothing is listening there any more, so the request throws a connection
        // exception, exercising the catch (Exception e) path rather than the
        // non-200 branch above.
        server = HttpServer.create(new InetSocketAddress(0), 0);
        int freedPort = server.getAddress().getPort();
        server.stop(0);
        server = null;

        GitHubFileHistoryClient client = fastTimeoutClientFor("http://localhost:" + freedPort);
        String content = client.getFileAtVersion("org/repo", "main", "path/file.json", "abc1234");

        assertThat(content, is(nullValue()));
    }

    /** @param mergeBase the merge base of the branch and the requested commit, or null if GitHub cannot compare them */
    private void serveFile(int status, String content, String mergeBase) throws Exception {
        server = HttpServer.create(new InetSocketAddress(0), 0);
        server.createContext("/repos/org/repo/compare/", exchange -> reply(exchange, mergeBase == null ? 404 : 200,
                "{\"merge_base_commit\":{\"sha\":\"" + mergeBase + "\"}}"));
        server.createContext("/repos/org/repo/contents/path/file.json", exchange -> reply(exchange, status, content));
        server.start();
    }

    private void reply(HttpExchange exchange, int status, String content) throws IOException {
        requests.add(exchange.getRequestURI().toString());
        byte[] body = content.getBytes(StandardCharsets.UTF_8);
        exchange.sendResponseHeaders(status, body.length == 0 ? -1 : body.length);
        if (body.length > 0) {
            exchange.getResponseBody().write(body);
        }
        exchange.close();
    }

    private void serveCommits(String json) throws Exception {
        server = HttpServer.create(new InetSocketAddress(0), 0);
        server.createContext("/repos/org/repo/commits", exchange -> {
            byte[] body = json.getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();
    }

    @Test
    void read_the_author_and_time_of_each_commit_oldest_first() throws Exception {
        when(cache.getHistory(any(), any(), any())).thenReturn(Optional.empty());
        serveCommits("[{\"sha\":\"bbbbbbb222\",\"author\":{\"login\":\"octocat\"},"
                + "\"commit\":{\"author\":{\"name\":\"Mona\",\"date\":\"2026-11-30T11:15:30Z\"}}},"
                + "{\"sha\":\"aaaaaaa111\",\"author\":null,"
                + "\"commit\":{\"author\":{\"name\":\"Git User\",\"date\":\"2026-11-29T10:00:00Z\"}}}]");

        List<FileCommit> history = clientFor("http://localhost:" + server.getAddress().getPort())
                .getFileHistory("org/repo", "main", "path/file.json");

        assertThat(history, contains(
                new FileCommit("aaaaaaa", "Git User", "2026-11-29T10:00:00.000Z"),
                new FileCommit("bbbbbbb", "octocat", "2026-11-30T11:15:30.000Z")));
        verify(cache).putHistory("org/repo", "main", "path/file.json", history);
        verify(cache).putVersions("org/repo", "main", "path/file.json", List.of("aaaaaaa", "bbbbbbb"));
    }

    @Test
    void leave_out_an_author_or_time_that_a_commit_does_not_have() throws Exception {
        when(cache.getHistory(any(), any(), any())).thenReturn(Optional.empty());
        serveCommits("[{\"sha\":\"ccccccc333\",\"commit\":{\"author\":{\"name\":\" \",\"date\":\"not a date\"}}},"
                + "{\"sha\":\"ddddddd444\",\"commit\":{}}]");

        List<FileCommit> history = clientFor("http://localhost:" + server.getAddress().getPort())
                .getFileHistory("org/repo", "main", "path/file.json");

        assertThat(history, contains(new FileCommit("ddddddd", null, null), new FileCommit("ccccccc", null, null)));
    }

    @Test
    void return_a_cached_history_without_a_request() {
        List<FileCommit> cached = List.of(new FileCommit("abc1234", "octocat", "2026-11-30T10:00:00.000Z"));
        when(cache.getHistory("org/repo", "main", "path/file.json")).thenReturn(Optional.of(cached));

        assertThat(clientFor("http://localhost:1").getFileHistory("org/repo", "main", "path/file.json"), is(cached));
    }

    @Test
    void give_no_history_from_the_cache_when_it_holds_none() {
        when(cache.getHistory(any(), any(), any())).thenReturn(Optional.empty());

        assertThat(clientFor("http://localhost:1").getCachedFileHistory("org/repo", "main", "path/file.json"),
                is(Optional.empty()));
    }

    @Test
    void give_the_versions_from_a_cached_history_when_the_version_list_is_not_cached() {
        when(cache.getVersions(any(), any(), any())).thenReturn(Optional.empty());
        when(cache.getHistory("org/repo", "main", "path/file.json"))
                .thenReturn(Optional.of(List.of(new FileCommit("abc1234", null, null))));

        assertThat(clientFor("http://localhost:1").getFileVersions("org/repo", "main", "path/file.json"),
                contains("abc1234"));
    }
}
