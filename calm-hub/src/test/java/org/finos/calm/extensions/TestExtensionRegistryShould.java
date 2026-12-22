package org.finos.calm.extensions;

import io.smallrye.config.EnvConfigSource;
import io.smallrye.config.PropertiesConfigSource;
import io.smallrye.config.SmallRyeConfig;
import io.smallrye.config.SmallRyeConfigBuilder;
import io.vertx.core.json.JsonArray;
import io.vertx.core.json.JsonObject;
import org.finos.calm.config.ExtensionsConfig;
import org.finos.calm.domain.extensions.ChatProvider;
import org.finos.calm.domain.extensions.ExtensionManifest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.finos.calm.extensions.TestExtensionManifestLoaderShould.captureWarnings;
import static org.finos.calm.extensions.TestExtensionManifestLoaderShould.route;
import static org.finos.calm.extensions.TestExtensionManifestLoaderShould.valid;
import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.not;
import static org.junit.jupiter.api.Assertions.assertThrows;

class TestExtensionRegistryShould {

    private static final String BUILTIN_BASE = "extensions-test/builtin/";
    private static final String NO_BUILTINS = "extensions-test/none/";

    @TempDir
    Path tempDir;

    private final Map<String, String> properties = new HashMap<>();
    private final Map<String, String> environment = new HashMap<>();

    @Test
    void warn_about_settings_for_unknown_extensions() {
        properties.put("calm.extensions.\"missing\".enabled", "false");
        properties.put("calm.extensions.other.order", "2");

        List<String> warnings = captureWarnings(ExtensionRegistry.class, () -> registry(Optional.empty(), NO_BUILTINS));

        assertThat(warnings, hasItem(containsString("unknown extension id 'missing'")));
        assertThat(warnings, hasItem(containsString("unknown extension id 'other'")));
    }

    @Test
    void warn_about_any_per_id_setting_for_an_unknown_extension() {
        properties.put("calm.extensions.\"typo\".allow-http", "true");
        properties.put("calm.extensions.other.max-request-bytes", "10");
        properties.put("calm.extensions.\"third\".max-concurrent-calls", "2");

        List<String> warnings = captureWarnings(ExtensionRegistry.class, () -> registry(Optional.empty(), NO_BUILTINS));

        assertThat(warnings, hasItem(containsString("unknown extension id 'typo'")));
        assertThat(warnings, hasItem(containsString("unknown extension id 'other'")));
        assertThat(warnings, hasItem(containsString("unknown extension id 'third'")));
    }

    @Test
    void warn_about_an_environment_variable_for_an_unknown_extension() {
        environment.put("CALM_EXTENSIONS__TEAM_SERVCES__BACKEND_URL", "https://services.internal");
        environment.put("CALM_EXTENSIONS_OTHER_MAX_RESPONSE_BYTES", "10");

        List<String> warnings = captureWarnings(ExtensionRegistry.class, () -> registry(Optional.empty(), NO_BUILTINS));

        assertThat(warnings, hasItem(containsString("unknown extension id 'team-servces'")));
        assertThat(warnings, hasItem(containsString("unknown extension id 'other'")));
    }

    @Test
    void find_the_id_in_each_form_of_a_per_id_setting() {
        assertThat(ExtensionRegistry.settingId("calm.extensions.\"team-services\".request-timeout-seconds"),
                equalTo(Optional.of("team-services")));
        assertThat(ExtensionRegistry.settingId("calm.extensions.team-services.enabled"), equalTo(Optional.of("team-services")));
        assertThat(ExtensionRegistry.settingId("CALM_EXTENSIONS__TEAM_SERVICES__CONNECT_TIMEOUT_SECONDS"),
                equalTo(Optional.of("team-services")));
        assertThat(ExtensionRegistry.settingId("CALM_EXTENSIONS_TEAM_SERVICES_ALLOW_HTTP"), equalTo(Optional.of("team-services")));
        assertThat(ExtensionRegistry.settingId("CALM_EXTENSIONS_TEAM_SERVICES_MAX_CONCURRENT_STREAMS_PER_USER"),
                equalTo(Optional.of("team-services")));
        assertThat(ExtensionRegistry.settingId("calm.extensions.\"team-services\".max-concurrent-chat-streams"),
                equalTo(Optional.of("team-services")));
        assertThat(ExtensionRegistry.settingId("calm.extensions.dir"), equalTo(Optional.empty()));
        assertThat(ExtensionRegistry.settingId("CALM_EXTENSIONS_IDENTITY_TTL_SECONDS"), equalTo(Optional.empty()));
        assertThat(ExtensionRegistry.settingId("calm.extensions.\"team-services\".colour"), equalTo(Optional.empty()));
    }

    @Test
    void not_warn_about_known_extensions_or_shared_settings() {
        properties.put("calm.extensions.\"builtin-views\".enabled", "false");
        properties.put("calm.extensions.http.connect-timeout-seconds", "5");
        properties.put("calm.extensions.http.max-concurrent-calls", "5");
        properties.put("calm.extensions.identity.ttl-seconds", "30");
        environment.put("CALM_EXTENSIONS__BUILTIN_VIEWS__MAX_REQUEST_BYTES", "10");
        environment.put("CALM_EXTENSIONS_HTTP_MAX_REQUEST_BYTES", "10");

        List<String> warnings = captureWarnings(ExtensionRegistry.class, () -> registry(Optional.empty(), BUILTIN_BASE));

        assertThat(warnings, empty());
    }

    @Test
    void have_no_extensions_with_no_dir_and_no_built_ins() {
        ExtensionRegistry registry = registry(Optional.empty(), NO_BUILTINS);

        assertThat(registry.enabled(), empty());
        assertThat(registry.available(), empty());
    }

    @Test
    void ignore_a_blank_dir() {
        ExtensionRegistry registry = registry(Optional.of(" "), NO_BUILTINS);

        assertThat(registry.enabled(), empty());
    }

    @Test
    void enable_a_manifest_by_default_and_keep_its_backend_url() throws IOException {
        write("team-services", valid());
        properties.put("calm.extensions.\"team-services\".backend-url", "https://services.internal:8443/api");

        ExtensionRegistry registry = registry(dir(), NO_BUILTINS);

        RegisteredExtension extension = registry.find("team-services").orElseThrow();
        assertThat(extension.backendUrl(), equalTo(Optional.of(URI.create("https://services.internal:8443/api"))));
        assertThat(extension.order(), equalTo(0));
        assertThat(registry.find("missing"), equalTo(Optional.empty()));
    }

    @Test
    void load_built_in_and_directory_manifests_together() throws IOException {
        write("team-services", valid());
        properties.put("calm.extensions.\"team-services\".backend-url", "http://localhost:8091");

        ExtensionRegistry registry = registry(dir(), BUILTIN_BASE);

        assertThat(ids(registry), contains("builtin-views", "team-services"));
    }

    @Test
    void sort_by_order_and_then_by_id() throws IOException {
        write("alpha", decoratorViewsOnly("alpha"));
        write("beta", decoratorViewsOnly("beta"));
        write("gamma", decoratorViewsOnly("gamma"));
        properties.put("calm.extensions.\"gamma\".order", "-1");
        properties.put("calm.extensions.\"alpha\".order", "5");

        ExtensionRegistry registry = registry(dir(), NO_BUILTINS);

        assertThat(ids(registry), contains("gamma", "beta", "alpha"));
    }

    @Test
    void leave_out_a_disabled_extension_and_not_need_its_backend_url() throws IOException {
        write("team-services", valid());
        write("alpha", decoratorViewsOnly("alpha"));
        properties.put("calm.extensions.\"team-services\".enabled", "false");

        ExtensionRegistry registry = registry(dir(), NO_BUILTINS);

        assertThat(ids(registry), contains("alpha"));
    }

    @Test
    void read_a_setting_without_quotes() throws IOException {
        write("alpha", decoratorViewsOnly("alpha"));
        properties.put("calm.extensions.alpha.enabled", "FALSE");

        assertThat(registry(dir(), NO_BUILTINS).enabled(), empty());
    }

    @Test
    void read_settings_from_environment_variables_for_an_id_with_a_dash() throws IOException {
        write("team-services", valid());
        write("alpha", decoratorViewsOnly("alpha"));
        environment.put("CALM_EXTENSIONS__TEAM_SERVICES__BACKEND_URL", "https://services.internal");
        environment.put("CALM_EXTENSIONS__TEAM_SERVICES__ORDER", "-5");
        environment.put("CALM_EXTENSIONS_ALPHA_ENABLED", "false");
        environment.put("CALM_EXTENSIONS_DIR", tempDir.toString());

        ExtensionRegistry registry = registry(Optional.empty(), NO_BUILTINS);

        assertThat(ids(registry), contains("team-services"));
        assertThat(registry.find("team-services").orElseThrow().order(), equalTo(-5));
        assertThat(registry.find("team-services").orElseThrow().backendUrl(),
                equalTo(Optional.of(URI.create("https://services.internal"))));
    }

    @Test
    void need_a_backend_url_for_an_enabled_extension_with_routes() throws IOException {
        write("team-services", valid());

        IllegalStateException e = assertThrows(IllegalStateException.class, () -> registry(dir(), NO_BUILTINS));

        assertThat(e.getMessage(), equalTo("Invalid calm.extensions configuration: calm.extensions.\"team-services\".backend-url "
                + "must be set, because extension 'team-services' is enabled and has routes"));
    }

    @Test
    void report_every_bad_setting() throws IOException {
        write("alpha", decoratorViewsOnly("alpha"));
        properties.put("calm.extensions.\"alpha\".enabled", "yes");
        properties.put("calm.extensions.\"alpha\".order", "first");
        properties.put("calm.extensions.\"alpha\".backend-url", "https://user:secret@example.com");

        IllegalStateException e = assertThrows(IllegalStateException.class, () -> registry(dir(), NO_BUILTINS));

        assertThat(e.getMessage(), containsString("calm.extensions.\"alpha\".enabled must be true or false, but was 'yes'"));
        assertThat(e.getMessage(), containsString("calm.extensions.\"alpha\".order must be an integer, but was 'first'"));
        assertThat(e.getMessage(), containsString("calm.extensions.\"alpha\".backend-url must be an absolute http or https URL"));
        assertThat(e.getMessage(), not(containsString("secret")));
    }

    @Test
    void reject_a_backend_url_that_is_not_http() throws IOException {
        for (String url : List.of("file:///etc/passwd", "localhost:8091", "https://example.com/?q=1", "https://example.com/#x", "http://[bad")) {
            write("alpha", decoratorViewsOnly("alpha"));
            properties.put("calm.extensions.\"alpha\".backend-url", url);

            IllegalStateException e = assertThrows(IllegalStateException.class, () -> registry(dir(), NO_BUILTINS), url);

            assertThat(url, e.getMessage(), containsString("backend-url must be an absolute http or https URL"));
        }
    }

    @Test
    void reject_an_id_in_the_directory_and_the_built_ins() throws IOException {
        write("builtin-views", decoratorViewsOnly("builtin-views"));

        IllegalStateException e = assertThrows(IllegalStateException.class, () -> registry(dir(), BUILTIN_BASE));

        assertThat(e.getMessage(), containsString("extension id 'builtin-views' is declared by more than one manifest"));
    }

    @Test
    void reject_a_decorator_view_id_that_two_enabled_extensions_declare() throws IOException {
        write("scanner", decoratorViewsOnly("scanner", "deployment"));

        IllegalStateException e = assertThrows(IllegalStateException.class, () -> registry(dir(), BUILTIN_BASE));

        assertThat(e.getMessage(), containsString(
                "decorator view id 'deployment' is declared by extensions 'builtin-views' and 'scanner'"));
    }

    @Test
    void reject_a_diagram_lens_id_that_two_enabled_extensions_declare() throws IOException {
        Path c4 = Path.of("../calm-hub-extensions/c4");
        for (String id : List.of("c4", "c4-copy")) {
            Path dir = Files.createDirectories(tempDir.resolve(id));
            Files.writeString(dir.resolve("extension.json"),
                    new JsonObject(Files.readString(c4.resolve("extension.json"))).put("id", id).encodePrettily());
            Files.copy(c4.resolve("notation.json"), dir.resolve("notation.json"));
            properties.put("calm.extensions.\"" + id + "\".backend-url", "http://localhost:8093");
        }

        IllegalStateException e = assertThrows(IllegalStateException.class, () -> registry(dir(), NO_BUILTINS));

        assertThat(e.getMessage(), containsString("diagram lens id 'c4' is declared by extensions 'c4' and 'c4-copy'"));
    }

    @Test
    void allow_a_decorator_view_id_of_a_disabled_extension() throws IOException {
        write("scanner", decoratorViewsOnly("scanner", "deployment"));
        properties.put("calm.extensions.\"builtin-views\".enabled", "false");

        assertThat(ids(registry(dir(), BUILTIN_BASE)), contains("scanner"));
    }

    @Test
    void stop_on_an_invalid_manifest() throws IOException {
        write("team-services", valid().put("hubApi", 2));

        IllegalStateException e = assertThrows(IllegalStateException.class, () -> registry(dir(), NO_BUILTINS));

        assertThat(e.getMessage(), containsString("hubApi must be one of [0], but was 2"));
    }

    @Test
    void list_every_route_on_a_hub_that_can_write() throws IOException {
        write("team-services", withReadOnlySearch());
        properties.put("calm.extensions.\"team-services\".backend-url", "http://localhost:8091");

        ExtensionManifest manifest = registry(dir(), NO_BUILTINS).available().getFirst();

        assertThat(manifest.routes().stream().map(ExtensionManifest.Route::id).toList(),
                contains("screen", "services", "domain-services", "add-service", "search", "replace"));
        assertThat(manifest.commands().keySet(), contains("add", "list-services"));
    }

    @Test
    void leave_out_write_routes_and_their_commands_and_contributions_on_a_read_only_hub() throws IOException {
        write("team-services", withReadOnlySearch());
        properties.put("calm.extensions.\"team-services\".backend-url", "http://localhost:8091");
        properties.put("calm.readonly", "true");

        ExtensionRegistry registry = registry(dir(), NO_BUILTINS);
        ExtensionManifest manifest = registry.available().getFirst();
        assertThat(registry.isReadOnly(), equalTo(true));

        assertThat(manifest.routes().stream().map(ExtensionManifest.Route::id).toList(),
                contains("screen", "services", "domain-services", "search"));
        assertThat(manifest.commands().keySet(), contains("list-services"));
        assertThat(manifest.contributes().action(), empty());
        assertThat(manifest.contributes().screen().getFirst().id(), equalTo("services"));
        assertThat(manifest.contributes().searchProvider().getFirst().route(), equalTo("search"));
        assertThat(manifest.contributes().decoratorViews().getFirst().id(), equalTo("control-evaluation"));
        assertThat(manifest.contributes().chat(), equalTo(null));
        // The proxy (ADR 0011) still sees every route, and refuses the write routes itself.
        assertThat(registry.enabled().getFirst().manifest().routes().size(), equalTo(6));
    }

    @Test
    void use_the_default_limits_unless_the_extension_sets_its_own() throws IOException {
        write("team-services", valid());
        properties.put("calm.extensions.\"team-services\".backend-url", "https://services.internal");
        properties.put("calm.extensions.http.connect-timeout-seconds", "7");
        properties.put("calm.extensions.\"team-services\".request-timeout-seconds", "30");
        properties.put("calm.extensions.\"team-services\".max-response-bytes", "2048");
        properties.put("calm.extensions.\"team-services\".max-concurrent-calls", "4");

        ExtensionLimits limits = registry(dir(), NO_BUILTINS).find("team-services").orElseThrow().limits();

        assertThat(limits, equalTo(new ExtensionLimits(Duration.ofSeconds(7), Duration.ofSeconds(30), 1048576, 2048, 4)));

        properties.remove("calm.extensions.\"team-services\".max-concurrent-calls");
        assertThat(registry(dir(), NO_BUILTINS).find("team-services").orElseThrow().limits().maxConcurrentCalls(),
                equalTo(32));
    }

    @Test
    void give_a_file_field_with_no_max_bytes_the_most_that_max_request_bytes_carries_as_base64() throws IOException {
        JsonObject manifest = TestExtensionFormsShould.withFile(TestExtensionFormsShould.withForm(TestExtensionFormsShould.reviewForm()));
        write("team-services", manifest);
        properties.put("calm.extensions.\"team-services\".backend-url", "https://services.internal");

        ExtensionManifest.FormField file = registry(dir(), NO_BUILTINS).available().getFirst().form("request-review")
                .orElseThrow().fields().get(5);

        // (1 MiB - the reserve: 8 KiB, 3 bytes for each character of the choice, multiline and text fields, 1 KiB for the file) / 4 * 3
        assertThat(file.maxBytes(), is((1048576 - (8192 + 3 * 8 + 3 * 50 + 3 * 1000 + 1024)) / 4 * 3));

        manifest.getJsonObject("contributes").getJsonArray("form").getJsonObject(0).getJsonArray("fields").getJsonObject(5)
                .put("multiple", true);
        manifest.getJsonObject("contributes").getJsonArray("form").getJsonObject(0).getJsonArray("fields").add(new JsonObject()
                .put("id", "diagram").put("type", "file").put("label", "Diagram").put("accept", new JsonArray().add("image/png"))
                .put("maxBytes", 300000));
        write("team-services", manifest);
        List<ExtensionManifest.FormField> fields = registry(dir(), NO_BUILTINS).available().getFirst().form("request-review")
                .orElseThrow().fields();
        // The room that the declared field leaves, shared by the 5 files that the other field takes.
        assertThat(fields.get(5).maxBytes(), is((1048576 - (8192 + 3 * 8 + 3 * 50 + 3 * 1000 + 6 * 1024) - 400000) / 5 / 4 * 3));
        assertThat(fields.get(6).maxBytes(), is(300000));
    }

    @Test
    void refuse_a_file_type_that_calm_extensions_file_types_does_not_allow() throws IOException {
        write("team-services", TestExtensionFormsShould.withFile(TestExtensionFormsShould.withForm(TestExtensionFormsShould.reviewForm())));
        properties.put("calm.extensions.\"team-services\".backend-url", "https://services.internal");
        properties.put("calm.extensions.file-types", "application/pdf");

        IllegalStateException e = assertThrows(IllegalStateException.class, () -> registry(dir(), NO_BUILTINS));
        assertThat(e.getMessage(), containsString("extension 'team-services' form 'request-review' field 'evidence' accepts "
                + "'image/png', which calm.extensions.file-types does not allow"));
        assertThat(e.getMessage(), not(containsString("'application/pdf'")));

        environment.put("CALM_EXTENSIONS_FILE_TYPES", "application/pdf,image/png");
        assertThat(ids(registry(dir(), NO_BUILTINS)), contains("team-services"));
    }

    private static JsonObject withChatAttachments(JsonObject attachments) {
        JsonObject manifest = TestExtensionManifestLoaderShould.withChat();
        manifest.getJsonObject("contributes").getJsonArray("chat").getJsonObject(0).put("attachments", attachments);
        return manifest;
    }

    @Test
    void refuse_a_chat_attachment_type_that_calm_extensions_file_types_does_not_allow() throws IOException {
        write("team-services", withChatAttachments(new JsonObject().put("accept", new JsonArray().add("application/pdf").add("image/png"))));
        properties.put("calm.extensions.\"team-services\".backend-url", "https://services.internal");
        properties.put("calm.extensions.file-types", "application/pdf");

        IllegalStateException e = assertThrows(IllegalStateException.class, () -> registry(dir(), NO_BUILTINS));
        assertThat(e.getMessage(), containsString("extension 'team-services' chat 'atlas' attachments accept 'image/png', "
                + "which calm.extensions.file-types does not allow"));

        properties.put("calm.extensions.file-types", "application/pdf,image/png");
        assertThat(ids(registry(dir(), NO_BUILTINS)), contains("team-services"));
    }

    @Test
    void give_chat_attachments_the_max_bytes_that_fit_and_refuse_attachments_that_do_not() throws IOException {
        write("team-services", withChatAttachments(new JsonObject().put("accept", new JsonArray().add("image/png")).put("max", 2)));
        properties.put("calm.extensions.\"team-services\".backend-url", "https://services.internal");

        int maxBytes = registry(dir(), NO_BUILTINS).available().getFirst().contributes().chat().getFirst().attachments()
                .maxBytes();
        // The largest message that the UI can send: the longest ids, text that JSON escapes, and both files at maxBytes
        // with the longest names.
        JsonObject file = new JsonObject().put("name", "€".repeat(255)).put("type", "image/png").put("size", maxBytes)
                .put("content", "A".repeat((maxBytes + 2) / 3 * 4));
        JsonObject question = new JsonObject().put("role", "user").put("content", "\u001b".repeat(16000))
                .put("attachments", new JsonArray().add(file).add(file.copy()));
        JsonObject request = new JsonObject().put("hubApi", 0).put("conversationId", "c".repeat(64))
                .put("messageId", "m".repeat(64)).put("messages", new JsonArray().add(question));
        assertThat(request.encode().getBytes(java.nio.charset.StandardCharsets.UTF_8).length <= 1048576, is(true));
        assertThat(maxBytes > 350_000, is(true));

        write("team-services", withChatAttachments(new JsonObject().put("accept", new JsonArray().add("image/png"))
                .put("max", 2).put("maxBytes", 524288)));
        IllegalStateException e = assertThrows(IllegalStateException.class, () -> registry(dir(), NO_BUILTINS));
        assertThat(e.getMessage(), containsString("chat 'atlas' takes more attachments than "
                + "calm.extensions.\"team-services\".max-request-bytes (1048576) can carry"));
    }

    @Test
    void refuse_a_file_type_in_calm_extensions_file_types_that_hub_cannot_detect() {
        properties.put("calm.extensions.file-types", "application/pdf,application/zip");

        IllegalStateException e = assertThrows(IllegalStateException.class, () -> registry(dir(), NO_BUILTINS));
        assertThat(e.getMessage(), containsString("calm.extensions.file-types lists 'application/zip', which CALM Hub cannot "
                + "detect from the bytes"));
    }

    @Test
    void refuse_a_form_whose_files_do_not_fit_in_max_request_bytes() throws IOException {
        JsonObject manifest = TestExtensionFormsShould.withFile(TestExtensionFormsShould.withForm(TestExtensionFormsShould.reviewForm()));
        manifest.getJsonObject("contributes").getJsonArray("form").getJsonObject(0).getJsonArray("fields").getJsonObject(5)
                .put("maxBytes", 5242880);
        write("team-services", manifest);
        properties.put("calm.extensions.\"team-services\".backend-url", "https://services.internal");

        IllegalStateException e = assertThrows(IllegalStateException.class, () -> registry(dir(), NO_BUILTINS));
        assertThat(e.getMessage(), containsString("form 'request-review' takes more files than "
                + "calm.extensions.\"team-services\".max-request-bytes (1048576) can carry"));

        properties.put("calm.extensions.\"team-services\".max-request-bytes", "7100000");
        assertThat(registry(dir(), NO_BUILTINS).available().getFirst().form("request-review").orElseThrow().fields().get(5)
                .maxBytes(), is(5242880));

        // No room is left for a file with no maxBytes.
        manifest.getJsonObject("contributes").getJsonArray("form").getJsonObject(0).getJsonArray("fields").getJsonObject(5)
                .remove("maxBytes");
        write("team-services", manifest);
        properties.put("calm.extensions.\"team-services\".max-request-bytes", "12000");
        e = assertThrows(IllegalStateException.class, () -> registry(dir(), NO_BUILTINS));
        assertThat(e.getMessage(), containsString("form 'request-review' takes more files than"));
    }

    @Test
    void read_the_stream_limits_with_their_defaults() throws IOException {
        write("team-services", valid());
        properties.put("calm.extensions.\"team-services\".backend-url", "https://services.internal");
        properties.put("calm.extensions.\"team-services\".max-concurrent-streams", "2");
        properties.put("calm.extensions.http.stream-idle-timeout-seconds", "12");

        ExtensionLimits limits = registry(dir(), NO_BUILTINS).find("team-services").orElseThrow().limits();

        assertThat(limits.maxConcurrentStreams(), equalTo(2));
        assertThat(limits.maxConcurrentChatStreams(), equalTo(8));
        assertThat(limits.maxConcurrentStreamsPerUser(), equalTo(2));
        assertThat(limits.streamIdleTimeout(), equalTo(Duration.ofSeconds(12)));
        assertThat(limits.maxStreamDuration(), equalTo(Duration.ofSeconds(300)));
    }

    @Test
    void read_the_chat_stream_pool_and_the_per_user_stream_limit() throws IOException {
        write("team-services", valid());
        properties.put("calm.extensions.\"team-services\".backend-url", "https://services.internal");
        properties.put("calm.extensions.\"team-services\".max-concurrent-chat-streams", "4");
        properties.put("calm.extensions.http.max-concurrent-streams-per-user", "3");

        ExtensionLimits limits = registry(dir(), NO_BUILTINS).find("team-services").orElseThrow().limits();

        assertThat(limits.maxConcurrentChatStreams(), equalTo(4));
        assertThat(limits.maxConcurrentStreamsPerUser(), equalTo(3));
        assertThat(limits.maxConcurrentStreams(), equalTo(8));
    }

    @Test
    void refuse_a_per_user_stream_limit_over_either_pool_and_a_chat_pool_under_1() throws IOException {
        write("team-services", valid());
        properties.put("calm.extensions.\"team-services\".backend-url", "https://services.internal");
        properties.put("calm.extensions.\"team-services\".max-concurrent-chat-streams", "3");
        properties.put("calm.extensions.\"team-services\".max-concurrent-streams-per-user", "4");

        assertThat(assertThrows(IllegalStateException.class, () -> registry(dir(), NO_BUILTINS)).getMessage(),
                containsString("calm.extensions.\"team-services\".max-concurrent-streams-per-user must not be more than "
                        + "max-concurrent-streams (8) or max-concurrent-chat-streams (3), but was 4"));

        properties.put("calm.extensions.\"team-services\".max-concurrent-chat-streams", "8");
        properties.put("calm.extensions.\"team-services\".max-concurrent-streams", "3");
        assertThat(assertThrows(IllegalStateException.class, () -> registry(dir(), NO_BUILTINS)).getMessage(),
                containsString("max-concurrent-streams (3) or max-concurrent-chat-streams (8), but was 4"));

        properties.put("calm.extensions.\"team-services\".max-concurrent-streams-per-user", "3");
        properties.put("calm.extensions.\"team-services\".max-concurrent-chat-streams", "0");
        assertThat(assertThrows(IllegalStateException.class, () -> registry(dir(), NO_BUILTINS)).getMessage(),
                containsString("calm.extensions.\"team-services\".max-concurrent-chat-streams must be at least 1, but was 0"));
    }

    @Test
    void have_no_chat_until_the_operator_chooses_one() throws IOException {
        write("team-services", TestExtensionManifestLoaderShould.withChat());
        properties.put("calm.extensions.\"team-services\".backend-url", "https://services.internal");

        assertThat(registry(dir(), NO_BUILTINS).chatProvider(), equalTo(Optional.empty()));
    }

    @Test
    void choose_the_chat_by_extension_id_or_by_extension_and_entry_id() throws IOException {
        JsonObject manifest = TestExtensionManifestLoaderShould.withChat();
        write("team-services", manifest);
        properties.put("calm.extensions.\"team-services\".backend-url", "https://services.internal");
        properties.put("calm.extensions.chat-provider", "team-services");

        assertThat(registry(dir(), NO_BUILTINS).chatProvider().orElseThrow(),
                equalTo(new ChatProvider("team-services", "atlas")));

        manifest.getJsonArray("routes").add(TestExtensionManifestLoaderShould.route("chat-2", "POST", "/chat-2", "authenticated")
                .put("readOnly", true));
        manifest.getJsonObject("contributes").getJsonArray("chat").add(TestExtensionManifestLoaderShould.contribution("ops", "chat-2"));
        write("team-services", manifest);
        properties.put("calm.extensions.chat-provider", "team-services/ops");

        assertThat(registry(dir(), NO_BUILTINS).chatProvider().orElseThrow(), equalTo(new ChatProvider("team-services", "ops")));
    }

    @Test
    void tell_the_ui_that_hub_applies_the_proposals_of_the_chat_only_when_the_operator_allows_it_and_hub_can_write()
            throws IOException {
        write("team-services", TestExtensionManifestLoaderShould.withChat());
        properties.put("calm.extensions.\"team-services\".backend-url", "https://services.internal");
        properties.put("calm.extensions.chat-provider", "team-services");

        assertThat(registry(dir(), NO_BUILTINS).find("team-services").orElseThrow().appliesProposals(), is(false));
        assertThat(registry(dir(), NO_BUILTINS).chatProvider().orElseThrow().applyProposals(), is((String) null));

        properties.put("calm.extensions.\"team-services\".apply-proposals", "snapshot");
        assertThat(registry(dir(), NO_BUILTINS).find("team-services").orElseThrow().appliesProposals(), is(true));
        assertThat(registry(dir(), NO_BUILTINS).chatProvider().orElseThrow(),
                equalTo(new ChatProvider("team-services", "atlas", "snapshot")));

        properties.put("calm.readonly", "true");
        assertThat(registry(dir(), NO_BUILTINS).chatProvider().orElseThrow().applyProposals(), is((String) null));
    }

    @Test
    void refuse_an_apply_proposals_setting_other_than_snapshot() throws IOException {
        write("team-services", TestExtensionManifestLoaderShould.withChat());
        properties.put("calm.extensions.\"team-services\".backend-url", "https://services.internal");
        properties.put("calm.extensions.\"team-services\".apply-proposals", "release");

        IllegalStateException e = assertThrows(IllegalStateException.class, () -> registry(dir(), NO_BUILTINS));
        assertThat(e.getMessage(), containsString("calm.extensions.\"team-services\".apply-proposals must be snapshot, but was 'release'"));
    }

    @Test
    void refuse_a_chat_provider_that_names_no_chat_entry_of_an_enabled_extension() throws IOException {
        JsonObject manifest = TestExtensionManifestLoaderShould.withChat();
        manifest.getJsonArray("routes").add(TestExtensionManifestLoaderShould.route("chat-2", "POST", "/chat-2", "authenticated")
                .put("readOnly", true));
        manifest.getJsonObject("contributes").getJsonArray("chat").add(TestExtensionManifestLoaderShould.contribution("ops", "chat-2"));
        write("team-services", manifest);
        write("alpha", decoratorViewsOnly("alpha"));
        properties.put("calm.extensions.\"team-services\".backend-url", "https://services.internal");

        Map<String, String> refusals = Map.of(
                "missing", "must name an enabled extension with a chat entry",
                "alpha", "must name an enabled extension with a chat entry",
                "team-services/atlas/x", "must name an enabled extension with a chat entry",
                "team-services", "must name a chat entry of extension 'team-services', which has more than one",
                "team-services/unknown", "names a chat entry that extension 'team-services' does not declare");
        for (Map.Entry<String, String> refusal : refusals.entrySet()) {
            properties.put("calm.extensions.chat-provider", refusal.getKey());
            IllegalStateException e = assertThrows(IllegalStateException.class, () -> registry(dir(), NO_BUILTINS));
            assertThat(refusal.getKey(), e.getMessage(), containsString(refusal.getValue()));
        }

        properties.put("calm.extensions.chat-provider", "team-services/atlas");
        properties.put("calm.extensions.\"team-services\".enabled", "false");
        assertThat(assertThrows(IllegalStateException.class, () -> registry(dir(), NO_BUILTINS)).getMessage(),
                containsString("calm.extensions.chat-provider must name an enabled extension with a chat entry"));
    }

    @Test
    void reject_a_limit_under_1() throws IOException {
        write("alpha", decoratorViewsOnly("alpha"));
        properties.put("calm.extensions.\"alpha\".max-request-bytes", "0");
        properties.put("calm.extensions.\"alpha\".connect-timeout-seconds", "soon");

        IllegalStateException e = assertThrows(IllegalStateException.class, () -> registry(dir(), NO_BUILTINS));

        assertThat(e.getMessage(), containsString("calm.extensions.\"alpha\".max-request-bytes must be at least 1, but was 0"));
        assertThat(e.getMessage(), containsString("calm.extensions.\"alpha\".connect-timeout-seconds must be an integer"));
    }

    @Test
    void need_https_for_a_backend_that_is_not_on_loopback() throws IOException {
        write("team-services", valid());
        properties.put("calm.extensions.\"team-services\".backend-url", "http://services.internal:8080");

        IllegalStateException e = assertThrows(IllegalStateException.class, () -> registry(dir(), NO_BUILTINS));

        assertThat(e.getMessage(), containsString("calm.extensions.\"team-services\".backend-url must use https. "
                + "Plain http is allowed only for a loopback host, or with calm.extensions.\"team-services\".allow-http=true"));
    }

    @Test
    void allow_http_on_loopback_or_with_the_operator_setting() throws IOException {
        write("team-services", valid());
        for (String url : List.of("http://localhost:8091", "http://127.0.0.1:8091", "http://[::1]:8091", "HTTP://LOCALHOST")) {
            properties.put("calm.extensions.\"team-services\".backend-url", url);

            assertThat(url, ids(registry(dir(), NO_BUILTINS)), contains("team-services"));
        }

        properties.put("calm.extensions.\"team-services\".backend-url", "http://services.internal:8080");
        properties.put("calm.extensions.\"team-services\".allow-http", "true");

        assertThat(ids(registry(dir(), NO_BUILTINS)), contains("team-services"));
    }

    @Test
    void not_count_a_name_that_starts_like_loopback_as_loopback() throws IOException {
        write("team-services", valid());
        for (String url : List.of("http://localhost.evil.example.com", "http://127.0.0.1.evil.example.com")) {
            properties.put("calm.extensions.\"team-services\".backend-url", url);

            assertThrows(IllegalStateException.class, () -> registry(dir(), NO_BUILTINS), url);
        }
    }

    @Test
    void refuse_extensions_with_routes_when_auth_is_off() throws IOException {
        write("team-services", valid());
        properties.put("calm.extensions.\"team-services\".backend-url", "http://localhost:8091");
        properties.put("calm.auth.enabled", "false");

        IllegalStateException e = assertThrows(IllegalStateException.class, () -> registry(dir(), NO_BUILTINS));

        assertThat(e.getMessage(), containsString("an enabled extension has routes, but calm.auth.enabled is false"));
    }

    @Test
    void allow_extensions_with_auth_off_when_the_operator_opts_in_or_there_are_no_routes() throws IOException {
        write("alpha", decoratorViewsOnly("alpha"));
        properties.put("calm.auth.enabled", "false");

        assertThat(ids(registry(dir(), NO_BUILTINS)), contains("alpha"));

        write("team-services", valid());
        properties.put("calm.extensions.\"team-services\".backend-url", "http://localhost:8091");
        properties.put("calm.extensions.allow-without-auth", "true");

        assertThat(ids(registry(dir(), NO_BUILTINS)), contains("alpha", "team-services"));
    }

    @Test
    void send_no_identity_only_to_an_extension_whose_routes_change_nothing() throws IOException {
        JsonObject manifest = valid();
        write("team-services", manifest);
        properties.put("calm.extensions.\"team-services\".backend-url", "https://services.example.com");

        assertThat(registry(dir(), NO_BUILTINS).find("team-services").orElseThrow().sendsIdentity(), is(true));

        properties.put("calm.extensions.\"team-services\".send-identity", "false");
        IllegalStateException e = assertThrows(IllegalStateException.class, () -> registry(dir(), NO_BUILTINS));
        assertThat(e.getMessage(), containsString("calm.extensions.\"team-services\".send-identity=false is allowed only "
                + "when every route of extension 'team-services' is a GET or readOnly route"));

        manifest.getJsonArray("routes").getJsonObject(3).put("readOnly", true);
        write("team-services", manifest);
        assertThat(registry(dir(), NO_BUILTINS).find("team-services").orElseThrow().sendsIdentity(), is(false));
    }

    @Test
    void refuse_send_identity_false_for_an_extension_with_a_route_that_asks_for_caller_permissions() throws IOException {
        JsonObject manifest = valid();
        manifest.getJsonArray("routes").getJsonObject(3).put("readOnly", true);
        manifest.getJsonArray("routes").getJsonObject(1).put("callerPermissions", true);
        write("team-services", manifest);
        properties.put("calm.extensions.\"team-services\".backend-url", "https://services.example.com");
        properties.put("calm.extensions.\"team-services\".send-identity", "false");

        IllegalStateException e = assertThrows(IllegalStateException.class, () -> registry(dir(), NO_BUILTINS));

        assertThat(e.getMessage(), containsString("calm.extensions.\"team-services\".send-identity=false is not allowed, "
                + "because a route of extension 'team-services' has callerPermissions"));
    }

    @Test
    void refuse_send_identity_false_for_an_extension_with_a_menu_route() throws IOException {
        JsonObject manifest = TestExtensionManifestLoaderShould.withCallerMenu(valid());
        manifest.getJsonArray("routes").getJsonObject(3).put("readOnly", true);
        write("team-services", manifest);
        properties.put("calm.extensions.\"team-services\".backend-url", "https://services.example.com");
        properties.put("calm.extensions.\"team-services\".send-identity", "false");

        IllegalStateException e = assertThrows(IllegalStateException.class, () -> registry(dir(), NO_BUILTINS));

        assertThat(e.getMessage(), containsString("calm.extensions.\"team-services\".send-identity=false is not allowed, "
                + "because extension 'team-services' has a menuRoute"));
    }

    private static JsonObject withReadOnlySearch() {
        JsonObject manifest = valid();
        manifest.getJsonArray("routes")
                .add(route("search", "POST", "/search", "authenticated").put("readOnly", true))
                .add(route("replace", "PUT", "/namespaces/{namespace}/services", "write"));
        manifest.getJsonObject("commands").put("add", new JsonObject()
                .put("route", "add-service")
                .put("description", "Add a service")
                .put("input", new JsonObject()
                        .put("type", "object")
                        .put("properties", new JsonObject().put("namespace", new JsonObject().put("type", "string")))
                        .put("required", new JsonArray().add("namespace"))));
        manifest.getJsonObject("contributes").put("search-provider", new JsonArray()
                .add(TestExtensionManifestLoaderShould.contribution("services", "search")));
        return manifest;
    }

    private static JsonObject decoratorViewsOnly(String id) {
        return decoratorViewsOnly(id, id + "-view");
    }

    private static JsonObject decoratorViewsOnly(String id, String viewId) {
        JsonObject manifest = valid().put("id", id);
        manifest.remove("routes");
        manifest.remove("commands");
        manifest.put("contributes", new JsonObject().put("decorator-views",
                new JsonArray().add(TestExtensionManifestLoaderShould.decoratorView(viewId))));
        return manifest;
    }

    private static List<String> ids(ExtensionRegistry registry) {
        return registry.enabled().stream().map(RegisteredExtension::id).toList();
    }

    private Optional<String> dir() {
        return Optional.of(tempDir.toString());
    }

    private void write(String folder, JsonObject manifest) throws IOException {
        Path dir = Files.createDirectories(tempDir.resolve(folder));
        Files.writeString(dir.resolve("extension.json"), manifest.encodePrettily());
    }

    private ExtensionRegistry registry(Optional<String> dir, String builtinBase) {
        dir.ifPresent(d -> properties.put("calm.extensions.dir", d));
        properties.putIfAbsent("calm.auth.enabled", "true");
        SmallRyeConfig source = new SmallRyeConfigBuilder()
                .withMapping(ExtensionsConfig.class)
                .withSources(new PropertiesConfigSource(Map.copyOf(properties), "test", 100))
                .withSources(new EnvConfigSource(Map.copyOf(environment), 300))
                .build();
        ExtensionRegistry registry = new ExtensionRegistry(source.getConfigMapping(ExtensionsConfig.class), source,
                getClass().getClassLoader(), builtinBase);
        registry.load();
        return registry;
    }
}
