package org.finos.calm.extensions;

import io.vertx.core.json.JsonArray;
import io.vertx.core.json.JsonObject;
import jakarta.json.bind.Jsonb;
import jakarta.json.bind.JsonbBuilder;
import org.finos.calm.assets.ImageAsset;
import org.finos.calm.domain.extensions.ExtensionManifest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import java.util.function.Function;
import java.util.logging.Handler;
import java.util.logging.Level;
import java.util.logging.LogRecord;
import java.util.logging.Logger;
import java.util.stream.Stream;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.containsInAnyOrder;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.hasKey;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.lessThanOrEqualTo;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertThrows;

class TestExtensionManifestLoaderShould {

    private static final String ID = "team-services";
    private static final String BUILTIN_BASE = "extensions-test/builtin/";

    private final ExtensionManifestLoader loader = new ExtensionManifestLoader();

    @TempDir
    Path tempDir;

    static JsonObject valid() {
        return new JsonObject()
                .put("id", ID)
                .put("version", "1.2.0")
                .put("hubApi", 0)
                .put("name", "Team services")
                .put("description", "The services that a team owns")
                .put("provider", "Platform Engineering")
                .put("routes", new JsonArray()
                        .add(route("screen", "GET", "/screen", "authenticated"))
                        .add(route("services", "GET", "/namespaces/{namespace}/services", "read"))
                        .add(route("domain-services", "GET", "/domains/{domain}/services", "domain_read"))
                        .add(route("add-service", "POST", "/namespaces/{namespace}/services", "write")))
                .put("commands", new JsonObject()
                        .put("list-services", new JsonObject()
                                .put("route", "services")
                                .put("description", "List services")
                                .put("input", new JsonObject()
                                        .put("type", "object")
                                        .put("properties", new JsonObject().put("namespace", new JsonObject().put("type", "string")))
                                        .put("required", new JsonArray().add("namespace")))
                                .put("idempotent", true)))
                .put("contributes", new JsonObject()
                        .put("screen", new JsonArray().add(contribution("services", "screen")))
                        .put("action", new JsonArray().add(contribution("add", "add-service")))
                        .put("decorator-views", new JsonArray().add(decoratorView("control-evaluation"))));
    }

    static JsonObject route(String id, String method, String path, String scope) {
        return new JsonObject().put("id", id).put("method", method).put("path", path).put("scope", scope);
    }

    static JsonObject contribution(String id, String route) {
        return new JsonObject().put("id", id).put("title", "Title").put("route", route);
    }

    static JsonObject decoratorView(String id) {
        return new JsonObject()
                .put("id", id)
                .put("match", new JsonObject().put("type", "control-evaluation"))
                .put("label", "Control evaluations")
                .put("overlay", new JsonObject()
                        .put("status", "/status")
                        .put("map", new JsonObject().put("met", "ok").put("not-met", "error"))
                        .put("default", "info")
                        .put("label", "/control/unique-id"));
    }

    /** Adds a screen that the menu route shows for each caller. */
    static JsonObject withCallerMenu(JsonObject m) {
        m.getJsonArray("routes").add(route("menu", "GET", "/menu", "authenticated").put("readOnly", true));
        m.getJsonObject("contributes").getJsonArray("screen").add(contribution("admin", "screen").put("menu", "caller"));
        return m.put("menuRoute", "menu");
    }

    private static JsonObject routes(JsonObject m) {
        return m.getJsonArray("routes").getJsonObject(0);
    }

    private static JsonObject command(JsonObject m) {
        return m.getJsonObject("commands").getJsonObject("list-services");
    }

    private static JsonObject view(JsonObject m) {
        return m.getJsonObject("contributes").getJsonArray("decorator-views").getJsonObject(0);
    }

    @Test
    void accept_the_designer_tab_parameters_that_the_ui_fills() throws IOException {
        JsonArray shared = new JsonArray(Files.readString(Path.of("src/test/resources/extensions-test/designer-tab-params.json")));
        assertThat(ExtensionManifestLoader.DESIGNER_TAB_PARAMS, equalTo(shared.getList()));
    }

    @Test
    void read_a_valid_manifest_into_records() {
        ExtensionManifest manifest = loader.parse(valid().encode(), ID, "test");

        assertThat(manifest.id(), equalTo(ID));
        assertThat(manifest.hubApi(), equalTo(0));
        assertThat(manifest.routes(), hasSize(4));
        assertThat(manifest.routes().getFirst().readOnly(), equalTo(false));
        ExtensionManifest.Command command = manifest.commands().get("list-services");
        assertThat(command.route(), equalTo("services"));
        assertThat(command.idempotent(), equalTo(true));
        assertThat(command.destructive(), nullValue());
        assertThat(manifest.contributes().screen().getFirst().route(), equalTo("screen"));
        ExtensionManifest.DecoratorView view = manifest.contributes().decoratorViews().getFirst();
        assertThat(view.match().type(), equalTo("control-evaluation"));
        assertThat(view.overlay().defaultLevel(), equalTo("info"));
        assertThat(view.overlay().map(), equalTo(Map.of("met", "ok", "not-met", "error")));
    }

    @Test
    void read_a_screen_kept_out_of_the_menu_and_a_route_that_asks_for_caller_permissions() {
        JsonObject m = valid();
        m.getJsonObject("contributes").getJsonArray("screen").add(contribution("review", "screen").put("menu", false));
        m.getJsonArray("routes").getJsonObject(1).put("callerPermissions", true);

        ExtensionManifest manifest = loader.parse(m.encode(), ID, "test");

        assertThat(manifest.contributes().screen().get(0).menu(), nullValue());
        assertThat(manifest.contributes().screen().get(1).menu(), equalTo(false));
        assertThat(manifest.routes().get(0).callerPermissions(), equalTo(false));
        assertThat(manifest.routes().get(1).callerPermissions(), equalTo(true));
    }

    @Test
    void read_the_inspector_width_keep_it_in_copies_and_refuse_one_out_of_range() throws Exception {
        ExtensionManifest manifest = loader.parse(valid().put("inspectorWidth", 640).encode(), ID, "test");

        assertThat(manifest.inspectorWidth(), equalTo(640));
        assertThat(manifest.withRoutes(route -> true).withForms(List.of()).inspectorWidth(), equalTo(640));
        try (Jsonb jsonb = JsonbBuilder.create()) {
            assertThat(new JsonObject(jsonb.toJson(manifest)).getInteger("inspectorWidth"), equalTo(640));
        }
        assertThat(loader.parse(valid().encode(), ID, "test").inspectorWidth(), nullValue());
        for (Object width : List.of(319, 1601, 640.5, "640")) {
            assertThrows(IllegalStateException.class, () -> loader.parse(valid().put("inspectorWidth", width).encode(), ID, "test"),
                    String.valueOf(width));
        }
    }

    @Test
    void read_a_screen_that_the_menu_route_shows_for_each_caller() throws Exception {
        ExtensionManifest manifest = loader.parse(withCallerMenu(valid()).encode(), ID, "test");

        assertThat(manifest.menuRoute(), equalTo("menu"));
        assertThat(manifest.contributes().screen().get(0).menuByCaller(), equalTo(false));
        assertThat(manifest.contributes().screen().get(1).menuByCaller(), equalTo(true));
        assertThat(manifest.withRoutes(route -> true).menuRoute(), equalTo("menu"));
        // The registry sends the manifest with JSON-B, and the UI reads menu as true, false or "caller".
        try (Jsonb jsonb = JsonbBuilder.create()) {
            JsonObject sent = new JsonObject(jsonb.toJson(manifest));
            assertThat(sent.getString("menuRoute"), equalTo("menu"));
            assertThat(screen(sent, 1).getValue("menu"), equalTo("caller"));
            JsonObject hidden = new JsonObject(jsonb.toJson(loader.parse(withHiddenScreen(valid()).encode(), ID, "test")));
            assertThat(screen(hidden, 1).getValue("menu"), equalTo(false));
            assertThat(hidden.containsKey("menuRoute"), equalTo(false));
        }
    }

    private static JsonObject screen(JsonObject manifest, int index) {
        return manifest.getJsonObject("contributes").getJsonArray("screen").getJsonObject(index);
    }

    private static JsonObject withHiddenScreen(JsonObject m) {
        m.getJsonObject("contributes").getJsonArray("screen").add(contribution("review", "screen").put("menu", false));
        return m;
    }

    @Test
    void accept_a_manifest_with_only_decorator_views() {
        JsonObject m = valid();
        m.remove("routes");
        m.remove("commands");
        m.put("contributes", new JsonObject().put("decorator-views", new JsonArray().add(new JsonObject()
                .put("id", "deployments")
                .put("match", new JsonObject().put("schema", "https://calm.finos.org/standards/deployment.json"))
                .put("label", "Deployments"))));

        ExtensionManifest manifest = loader.parse(m.encode(), ID, "test");

        assertThat(manifest.routes(), empty());
        assertThat(manifest.commands().isEmpty(), equalTo(true));
        assertThat(manifest.contributes().decoratorViews().getFirst().overlay(), nullValue());
    }

    @Test
    void read_a_diagram_lens_with_its_route_params_and_notation_from_an_operator_manifest() throws IOException {
        write(ID, withLens(lens("c4")));
        Files.writeString(tempDir.resolve(ID).resolve("notation.json"), NOTATION.encode());

        ExtensionManifest.DiagramLens lens = loader.loadDirectory(tempDir).getFirst().contributes().diagramLens().getFirst();

        assertThat(lens.id(), equalTo("c4"));
        assertThat(lens.route(), equalTo("lens"));
        assertThat(lens.appliesTo().resourceTypes(), contains("architectures"));
        assertThat(lens.params().keySet(), contains("level", "scope"));
        assertThat(lens.params().get("level").defaultValue(), equalTo("context"));
        assertThat(lens.notation(), equalTo("notation.json"));
        assertThat(new JsonObject(lens.notationContent()), equalTo(NOTATION));
    }

    @Test
    void reject_a_diagram_lens_that_is_declared_twice() {
        IllegalStateException e = assertThrows(IllegalStateException.class,
                () -> loader.parse(withLens(lens("c4"), lens("c4")).encode(), ID, "test"));

        assertThat(e.getMessage(), containsString("diagram-lens 'c4' is declared more than once"));
    }

    @Test
    void reject_a_diagram_lens_whose_route_is_missing_not_a_get_or_has_a_path_parameter_the_ui_cannot_fill() {
        JsonObject m = withLens(lens("missing").put("route", "nope"), lens("post").put("route", "add-service"),
                lens("unfillable").put("route", "by-level"));
        m.getJsonArray("routes").add(route("by-level", "GET", "/lens/{namespace}/{level}", "read"));

        IllegalStateException e = assertThrows(IllegalStateException.class, () -> loader.parse(m.encode(), ID, "test"));

        assertThat(e.getMessage(), containsString("diagram-lens 'missing' names route 'nope', which is not declared"));
        assertThat(e.getMessage(), containsString("diagram-lens 'post' must name a GET route, or a route with hubData, but route 'add-service' is POST"));
        assertThat(e.getMessage(), containsString("diagram-lens 'unfillable' route 'by-level' has {level} in its path"));
    }

    @Test
    void accept_a_lens_on_a_read_only_post_route_that_takes_its_body_from_hub() {
        JsonObject m = withLens(lens("c4").put("route", "hub-lens"));
        m.getJsonArray("routes").add(route("hub-lens", "POST", "/hub-lens/{namespace}/{resourceType}/{resourceId}", "read")
                .put("readOnly", true).put("hubData", new JsonArray().add("document").add("detailed-architectures").add("c4-mapping")));

        ExtensionManifest manifest = loader.parse(m.encode(), ID, "test", files("notation.json", NOTATION.encode()));

        assertThat(manifest.route("hub-lens").orElseThrow().hubData(), contains("document", "detailed-architectures", "c4-mapping"));
        assertThat(manifest.route("lens").orElseThrow().hubData(), nullValue());
    }

    @Test
    void reject_a_lens_with_the_id_of_a_lens_of_hub() {
        IllegalStateException e = assertThrows(IllegalStateException.class,
                () -> loader.parse(withLens(lens("json")).encode(), ID, "test", files("notation.json", NOTATION.encode())));

        assertThat(e.getMessage(), containsString("diagram-lens 'json' has an id that CALM Hub uses for its own lens"));
    }

    @Test
    void reject_a_command_on_a_route_with_hub_data() {
        JsonObject m = valid();
        m.getJsonArray("routes").add(route("hub-lens", "POST", "/hub-lens/{namespace}/{resourceType}/{resourceId}", "read")
                .put("readOnly", true).put("hubData", new JsonArray().add("document")));
        m.getJsonObject("commands").put("lens", new JsonObject().put("route", "hub-lens").put("description", "Draw a lens")
                .put("input", new JsonObject().put("type", "object")));

        IllegalStateException e = assertThrows(IllegalStateException.class, () -> loader.parse(m.encode(), ID, "test"));

        assertThat(e.getMessage(), containsString("command 'lens' names route 'hub-lens', which has hubData. A command cannot use it"));
    }

    @Test
    void reject_hub_data_on_a_route_that_writes_has_another_scope_or_names_no_resource() {
        JsonObject m = valid();
        m.getJsonArray("routes")
                .add(route("get", "GET", "/a/{namespace}/{resourceType}/{resourceId}", "read")
                        .put("hubData", new JsonArray().add("document")))
                .add(route("writes", "POST", "/b/{namespace}/{resourceType}/{resourceId}", "write")
                        .put("hubData", new JsonArray().add("document")))
                .add(route("no-resource", "POST", "/c/{namespace}", "read").put("readOnly", true)
                        .put("hubData", new JsonArray().add("document")))
                .add(route("links-only", "POST", "/d/{namespace}/{resourceType}/{resourceId}", "read").put("readOnly", true)
                        .put("hubData", new JsonArray().add("detailed-architectures")));

        IllegalStateException e = assertThrows(IllegalStateException.class, () -> loader.parse(m.encode(), ID, "test"));

        assertThat(e.getMessage(), containsString("route 'get' has hubData, so it must be a POST route with readOnly true"));
        assertThat(e.getMessage(), containsString("route 'writes' has hubData, so its scope must be 'read'"));
        assertThat(e.getMessage(), containsString("route 'no-resource' hubData has document, so its path needs {namespace}, {resourceType} and {resourceId}"));
        assertThat(e.getMessage(), containsString("route 'links-only' hubData has detailed-architectures, so it needs document too"));
    }

    @Test
    void accept_namespace_hub_data_on_a_route_with_only_a_namespace_and_refuse_it_with_no_namespace() {
        JsonObject m = valid();
        m.getJsonArray("routes").add(route("namespace-data", "POST", "/e/{namespace}", "read").put("readOnly", true)
                .put("hubData", new JsonArray().add("patterns").add("standards").add("interfaces").add("c4-mapping")));
        m.getJsonObject("contributes").put("designer-tab", new JsonArray()
                .add(new JsonObject().put("id", "rules").put("title", "Rules").put("route", "namespace-data")));

        assertThat(loader.parse(m.encode(), ID, "test").routes().stream()
                .filter(r -> r.id().equals("namespace-data")).findFirst().orElseThrow().hubData(),
                is(List.of("patterns", "standards", "interfaces", "c4-mapping")));

        JsonObject none = valid();
        none.getJsonArray("routes").add(route("no-namespace", "POST", "/e", "authenticated").put("readOnly", true)
                .put("hubData", new JsonArray().add("patterns")));
        IllegalStateException e = assertThrows(IllegalStateException.class, () -> loader.parse(none.encode(), ID, "test"));
        assertThat(e.getMessage(), containsString("route 'no-namespace' has hubData, so its path needs {namespace}"));
    }

    @Test
    void reject_a_lens_param_with_a_reserved_name_a_bad_pattern_or_a_default_it_does_not_allow() {
        JsonObject params = new JsonObject()
                .put("node", new JsonObject().put("values", new JsonArray().add("a")))
                .put("extension", new JsonObject().put("values", new JsonArray().add("a")))
                .put("exact", new JsonObject().put("values", new JsonArray().add("1")))
                .put("level", new JsonObject().put("values", new JsonArray().add("context")).put("default", "container"))
                .put("scope", new JsonObject().put("pattern", "^[a-z]+$").put("default", "Shop"))
                .put("depth", new JsonObject().put("pattern", "(["));

        IllegalStateException e = assertThrows(IllegalStateException.class,
                () -> loader.parse(withLens(lens("c4").put("params", params)).encode(), ID, "test"));

        assertThat(e.getMessage(), containsString("param 'node' is reserved by CALM Hub"));
        assertThat(e.getMessage(), containsString("param 'extension' is reserved by CALM Hub"));
        assertThat(e.getMessage(), containsString("param 'exact' is reserved by CALM Hub"));
        assertThat(e.getMessage(), containsString("param 'level' default is not one of its values"));
        assertThat(e.getMessage(), containsString("param 'scope' default does not match its pattern"));
        assertThat(e.getMessage(), containsString("param 'depth' pattern is not a valid regular expression"));
    }

    @Test
    void reject_a_lens_notation_that_is_missing_not_json_or_names_an_unknown_shape() {
        JsonObject bad = new JsonObject().put("styles", new JsonObject().put("elements", new JsonArray()
                .add(new JsonObject().put("tag", "Person").put("shape", "Person"))));
        JsonObject m = withLens(lens("missing"), lens("text").put("notation", "text.json"), lens("bad").put("notation", "bad.json"));

        IllegalStateException e = assertThrows(IllegalStateException.class,
                () -> loader.parse(m.encode(), ID, "test", files("bad.json", bad.encode(), "text.json", "not json")));

        assertThat(e.getMessage(), containsString("diagram-lens 'missing' notation notation.json is not in the extension folder"));
        assertThat(e.getMessage(), containsString("diagram-lens 'text' notation text.json is not a JSON object"));
        assertThat(e.getMessage(), containsString(
                "diagram-lens 'bad' notation bad.json/styles/elements/0/shape: 'Person' is not a shape of this notation or of the core notation"));
    }

    @Test
    void reject_a_notation_path_that_leaves_the_extension_folder() {
        JsonObject m = withLens(lens("c4").put("notation", "../secrets.json"));

        IllegalStateException e = assertThrows(IllegalStateException.class, () -> loader.parse(m.encode(), ID, "test"));

        assertThat(e.getMessage(), containsString("/contributes/diagram-lens/0/notation"));
    }

    @Test
    void read_and_check_the_logo_files_of_an_operator_manifest() throws IOException {
        write(ID, valid().put("logo", new JsonObject().put("light", "logo.svg").put("dark", "logo-dark.png")));
        Files.writeString(tempDir.resolve(ID).resolve("logo.svg"), LOGO_SVG);
        Files.copy(Path.of("src/test/resources/assets/logo-24x12.png"), tempDir.resolve(ID).resolve("logo-dark.png"));

        ExtensionManifest.Logo logo = loader.loadDirectory(tempDir).getFirst().logo();

        assertThat(logo.light(), equalTo("logo.svg"));
        assertThat(logo.dark(), equalTo("logo-dark.png"));
        assertThat(logo.image("light").orElseThrow().mediaType(), equalTo("image/svg+xml"));
        assertThat(logo.image("dark").orElseThrow().mediaType(), equalTo("image/png"));
    }

    @Test
    void keep_a_manifest_without_a_logo_and_a_logo_without_a_dark_file() {
        assertThat(loader.parse(valid().encode(), ID, "test").logo(), nullValue());

        ExtensionManifest.Logo logo = loader.parse(valid().put("logo", new JsonObject().put("light", "logo.svg")).encode(), ID,
                "test", files("logo.svg", LOGO_SVG)).logo();

        assertThat(logo.dark(), nullValue());
        assertThat(logo.image("dark").isEmpty(), is(true));
        assertThat(logo.image("light").isPresent(), is(true));
    }

    @Test
    void reject_a_logo_file_that_is_missing_or_not_a_safe_image() {
        JsonObject m = valid().put("logo", new JsonObject().put("light", "logo.svg").put("dark", "missing.png"));
        String script = "<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>";

        IllegalStateException e = assertThrows(IllegalStateException.class,
                () -> loader.parse(m.encode(), ID, "test", files("logo.svg", script)));

        assertThat(e.getMessage(), containsString("logo light logo.svg has a script element"));
        assertThat(e.getMessage(), containsString("logo dark missing.png is not in the extension folder"));
    }

    @Test
    void refuse_a_logo_file_over_the_size_limit_without_reading_all_of_it_but_not_limit_a_notation_file() throws IOException {
        write(ID, withLens(lens("c4")).put("logo", new JsonObject().put("light", "logo.svg").put("dark", "logo-dark.svg")));
        Path dir = tempDir.resolve(ID);
        Files.writeString(dir.resolve("notation.json"), NOTATION.encode() + " ".repeat(ImageAsset.MAX_BYTES));
        String start = "<svg xmlns='http://www.w3.org/2000/svg'><!--";
        String end = "--></svg>";
        Files.writeString(dir.resolve("logo.svg"), start + "x".repeat(ImageAsset.MAX_BYTES - start.length() - end.length()) + end);
        // Sparse, and larger than a Java array can be, so a read of all of it fails.
        try (RandomAccessFile file = new RandomAccessFile(dir.resolve("logo-dark.svg").toFile(), "rw")) {
            file.setLength(3L * 1024 * 1024 * 1024);
        }

        IllegalStateException e = assertThrows(IllegalStateException.class, () -> loader.loadDirectory(tempDir));

        assertThat(e.getMessage(), containsString("logo dark logo-dark.svg is more than the limit of 262144 bytes"));
        assertThat(e.getMessage(), not(containsString("logo light")));
        assertThat(e.getMessage(), not(containsString("notation")));
    }

    @Test
    void read_no_more_of_a_built_in_logo_than_the_size_limit_and_one_byte() {
        long[] read = {0};
        boolean[] closed = {false};
        InputStream large = new InputStream() {
            private long left = 16L * 1024 * 1024;

            @Override
            public int read() {
                byte[] one = new byte[1];
                return read(one, 0, 1) < 0 ? -1 : one[0];
            }

            @Override
            public int read(byte[] b, int off, int len) {
                if (left == 0) {
                    return -1;
                }
                int n = (int) Math.min(len, left);
                Arrays.fill(b, off, off + n, (byte) ' ');
                left -= n;
                read[0] += n;
                return n;
            }

            @Override
            public void close() {
                closed[0] = true;
            }
        };
        String manifest = valid().put("logo", new JsonObject().put("light", "logo.svg")).encode();
        ClassLoader builtins = new ClassLoader(null) {
            @Override
            public InputStream getResourceAsStream(String name) {
                return switch (name) {
                    case "large/index.txt" -> new ByteArrayInputStream(ID.getBytes(StandardCharsets.UTF_8));
                    case "large/" + ID + "/extension.json" -> new ByteArrayInputStream(manifest.getBytes(StandardCharsets.UTF_8));
                    case "large/" + ID + "/logo.svg" -> large;
                    default -> null;
                };
            }
        };

        IllegalStateException e = assertThrows(IllegalStateException.class, () -> loader.loadClasspath(builtins, "large/"));

        assertThat(e.getMessage(), containsString("logo light logo.svg is more than the limit of 262144 bytes"));
        assertThat(read[0], lessThanOrEqualTo(ImageAsset.MAX_BYTES + 1L));
        assertThat(closed[0], is(true));
    }

    @ParameterizedTest
    @MethodSource("logosTheSchemaRefuses")
    void reject_a_logo_that_the_schema_refuses(JsonObject logo, String location) {
        IllegalStateException e = assertThrows(IllegalStateException.class,
                () -> loader.parse(valid().put("logo", logo).encode(), ID, "test", files("logo.svg", LOGO_SVG)));

        assertThat(e.getMessage(), containsString(location));
    }

    static Stream<Arguments> logosTheSchemaRefuses() {
        return Stream.of(
                Arguments.of(new JsonObject().put("light", "../logo.svg"), "/logo/light"),
                Arguments.of(new JsonObject().put("light", "https://example.com/logo.svg"), "/logo/light"),
                Arguments.of(new JsonObject().put("light", "logo.gif"), "/logo/light"),
                Arguments.of(new JsonObject().put("dark", "logo.svg"), "/logo"),
                Arguments.of(new JsonObject().put("light", "logo.svg").put("alt", "Logo"), "/logo"));
    }

    private static final String LOGO_SVG = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'>"
            + "<circle cx='8' cy='8' r='6' fill='#0f766e'/></svg>";

    /** Sibling files by name, as the loader reads them. */
    private static Function<String, InputStream> files(String... namesAndTexts) {
        Map<String, byte[]> files = new HashMap<>();
        for (int i = 0; i < namesAndTexts.length; i += 2) {
            files.put(namesAndTexts[i], namesAndTexts[i + 1].getBytes(StandardCharsets.UTF_8));
        }
        return name -> files.containsKey(name) ? new ByteArrayInputStream(files.get(name)) : null;
    }

    private static JsonObject withLens(JsonObject... lenses) {
        JsonObject m = valid();
        m.getJsonArray("routes").add(route("lens", "GET", "/lens/{namespace}/{resourceType}/{resourceId}", "read"));
        m.getJsonObject("contributes").put("diagram-lens", new JsonArray(List.of((Object[]) lenses)));
        return m;
    }

    private static JsonObject lens(String id) {
        return new JsonObject().put("id", id).put("title", "C4").put("description", "C4 diagrams").put("route", "lens")
                .put("appliesTo", new JsonObject().put("resourceTypes", new JsonArray().add("architectures")))
                .put("params", new JsonObject()
                        .put("level", new JsonObject().put("values", new JsonArray().add("context").add("container")).put("default", "context"))
                        .put("scope", new JsonObject().put("pattern", "^[A-Za-z0-9._-]{1,128}$")))
                .put("notation", "notation.json");
    }

    private static final JsonObject NOTATION = new JsonObject().put("styles", new JsonObject().put("elements", new JsonArray()
            .add(new JsonObject().put("tag", "Person").put("shape", "Box").put("background", "#08427b"))));

    @Test
    void accept_routes_that_one_path_cannot_match_twice_or_where_one_has_more_literals() {
        JsonObject m = valid();
        m.getJsonArray("routes")
                .add(route("service", "GET", "/services/{service}", "authenticated"))
                .add(route("service-admin", "GET", "/services/admin", "global_admin"))
                .add(route("delete-service", "DELETE", "/services/{service}", "authenticated"))
                .add(route("root", "GET", "/", "authenticated"))
                .add(route("item", "GET", "/{item}", "authenticated"))
                .add(route("report", "GET", "/{namespace}/report/full", "read"))
                .add(route("public", "GET", "/public/{id}/all", "authenticated"));

        assertThat(loader.parse(m.encode(), ID, "test").routes(), hasSize(11));
    }

    static Stream<Arguments> invalidManifests() {
        return Stream.<Arguments>of(
                // Schema
                invalid("an unknown top-level field", m -> m.put("backend", new JsonObject()), "/backend: "),
                invalid("a missing name", m -> m.remove("name"), "name"),
                invalid("a misspelt readOnly", m -> routes(m).put("readonly", true), "/routes/0/readonly: "),
                invalid("an unknown scope", m -> routes(m).put("scope", "everyone"), "/routes/0/scope"),
                invalid("a missing scope", m -> routes(m).remove("scope"), "scope"),
                invalid("an unknown method", m -> routes(m).put("method", "HEAD"), "/routes/0/method"),
                invalid("a path with a query", m -> routes(m).put("path", "/screen?x=1"), "/routes/0/path"),
                invalid("a path with an @", m -> routes(m).put("path", "/@evil/x"), "/routes/0/path"),
                invalid("a path with a double slash", m -> routes(m).put("path", "//screen"), "/routes/0/path"),
                invalid("a path with an encoded character", m -> routes(m).put("path", "/a%2fb"), "/routes/0/path"),
                invalid("a parameter inside a segment", m -> routes(m).put("path", "/files/{name}.json"), "/routes/0/path"),
                invalid("a parameter after a literal in a segment", m -> routes(m).put("path", "/files/v{version}"), "/routes/0/path"),
                invalid("an upper-case id", m -> m.put("id", "Team"), "/id"),
                invalid("a version that is not semantic", m -> m.put("version", "1.0"), "/version"),
                invalid("an unknown extension point", m -> m.getJsonObject("contributes").put("toolbar", new JsonArray()), "/contributes/toolbar: "),
                invalid("a decorator view with a route", m -> view(m).put("route", "screen"), "/contributes/decorator-views/0/route: "),
                invalid("a match with type and schema", m -> view(m).getJsonObject("match").put("schema", "https://x.org/s.json"), "/contributes/decorator-views/0/match"),
                invalid("an empty match", m -> view(m).put("match", new JsonObject()), "/contributes/decorator-views/0/match"),
                invalid("an overlay level off the scale", m -> view(m).getJsonObject("overlay").getJsonObject("map").put("met", "green"), "/contributes/decorator-views/0/overlay/map/met"),
                invalid("an overlay status that is not a JSON Pointer", m -> view(m).getJsonObject("overlay").put("status", "status"), "/contributes/decorator-views/0/overlay/status"),
                invalid("an overlay time that is not a JSON Pointer", m -> view(m).getJsonObject("overlay").put("time", "time"), "/contributes/decorator-views/0/overlay/time"),
                invalid("an overlay key that is not a JSON Pointer", m -> view(m).getJsonObject("overlay").put("key", "key"), "/contributes/decorator-views/0/overlay/key"),
                invalid("a hide list with a non-string status", m -> view(m).getJsonObject("overlay").put("hide", new JsonArray().add(1)), "/contributes/decorator-views/0/overlay/hide/0"),
                invalid("a command input that is not an object schema", m -> command(m).getJsonObject("input").put("type", "string"), "/commands/list-services/input/type"),
                invalid("a command name with an underscore", m -> m.getJsonObject("commands").put("list_all", command(m).copy()), "/commands/list_all: "),
                // Java checks
                invalid("an id that is not the folder name", m -> m.put("id", "other"), "id 'other' must equal the folder name 'team-services'"),
                invalid("a duplicate route id", m -> m.getJsonArray("routes").add(route("screen", "GET", "/other", "authenticated")), "route 'screen' is declared more than once"),
                invalid("a duplicate method and path", m -> m.getJsonArray("routes").add(route("other", "GET", "/namespaces/{ns}/services", "authenticated")), "route 'other' has the same method and path"),
                invalid("two routes that can match one path", m -> m.getJsonArray("routes")
                        .add(route("report", "GET", "/{namespace}/report", "read"))
                        .add(route("public", "GET", "/public/{id}", "authenticated")),
                        "route 'public' and route 'report' can match the same path with the same number of literal segments"),
                invalid("a parameter route that shadows a write route", m -> m.getJsonArray("routes")
                        .add(route("bulk", "POST", "/namespaces/bulk/{id}", "authenticated")),
                        "route 'bulk' and route 'add-service' can match the same path"),
                invalid("a dot-dot segment", m -> routes(m).put("path", "/a/../b"), "route 'screen' path must not have a '..' segment"),
                invalid("a repeated parameter", m -> routes(m).put("path", "/{a}/{a}"), "route 'screen' path has a parameter more than once"),
                invalid("a namespace scope with no {namespace}", m -> routes(m).put("scope", "admin"), "route 'screen' has scope 'admin', so its path needs a {namespace} parameter"),
                invalid("a menu flag on an action", m -> m.getJsonObject("contributes").getJsonArray("action").getJsonObject(0).put("menu", false), "/contributes/action/0/menu: "),
                invalid("a menu value that is not true, false or caller", m -> m.getJsonObject("contributes").getJsonArray("screen").getJsonObject(0).put("menu", "admins"), "/contributes/screen/0/menu: "),
                invalid("a caller screen with no menuRoute", m -> withCallerMenu(m).remove("menuRoute"), "a screen or chat has menu 'caller', so the manifest needs a menuRoute"),
                invalid("a menuRoute with no caller screen", m -> withCallerMenu(m).getJsonObject("contributes").getJsonArray("screen").getJsonObject(1).put("menu", true), "menuRoute is set, but no screen or chat has menu 'caller' and no chat has availability 'caller'"),
                invalid("a menuRoute that is not declared", m -> withCallerMenu(m).put("menuRoute", "missing"), "menuRoute names route 'missing', which is not declared"),
                invalid("a menuRoute that is not readOnly", m -> withCallerMenu(m).put("menuRoute", "screen"), "menuRoute must name a GET readOnly route with no path parameters, but route 'screen' is not one"),
                invalid("a menuRoute with a path parameter", m -> withCallerMenu(m).getJsonArray("routes").getJsonObject(4).put("path", "/menu/{namespace}").put("scope", "read"), "menuRoute must name a GET readOnly route with no path parameters, but route 'menu' is not one"),
                invalid("caller permissions on a path with no {namespace}", m -> routes(m).put("callerPermissions", true), "route 'screen' has callerPermissions, so its path needs a {namespace} parameter"),
                invalid("a domain scope with no {domain}", m -> routes(m).put("scope", "domain_write"), "route 'screen' has scope 'domain_write', so its path needs a {domain} parameter"),
                invalid("a command with an unknown route", m -> command(m).put("route", "missing"), "command 'list-services' names route 'missing', which is not declared"),
                invalid("a command input with no path parameter", m -> command(m).getJsonObject("input").put("required", new JsonArray()), "command 'list-services' input must have a required property 'namespace'"),
                invalid("a tool name that is too long", m -> m.getJsonObject("commands").put("c".repeat(50), command(m).copy()), "longer than 64 characters"),
                invalid("a contribution with an unknown route", m -> m.getJsonObject("contributes").getJsonArray("screen").add(contribution("x", "missing")), "screen 'x' names route 'missing', which is not declared"),
                invalid("a screen on a POST route", m -> m.getJsonObject("contributes").getJsonArray("screen").add(contribution("x", "add-service")), "screen 'x' must name a GET route"),
                invalid("a duplicate contribution id", m -> m.getJsonObject("contributes").getJsonArray("screen").add(contribution("services", "screen")), "screen 'services' is declared more than once"),
                invalid("a duplicate decorator view id", m -> m.getJsonObject("contributes").getJsonArray("decorator-views").add(decoratorView("control-evaluation")), "decorator-views 'control-evaluation' is declared more than once"),
                invalid("a search provider on a GET route", m -> searchProvider(m, "screen"),
                        "search-provider 'find' must name a readOnly POST route with no path parameters and no hubData, but route 'screen' is not"),
                invalid("a search provider on a route that writes", m -> searchProvider(m, "add-service"),
                        "search-provider 'find' must name a readOnly POST route"),
                invalid("a search provider route with a path parameter", m -> {
                    m.getJsonArray("routes").add(route("search", "POST", "/search/{kind}", "authenticated").put("readOnly", true));
                    searchProvider(m, "search");
                }, "search-provider 'find' must name a readOnly POST route with no path parameters"),
                invalid("a command on a search provider route", m -> {
                    withSearch(m);
                    m.getJsonObject("commands").put("find", command(m).copy().put("route", "search")
                            .put("input", new JsonObject().put("type", "object")));
                }, "route 'search' is named by search-provider 'find', command 'find'. Only CALM Hub calls this route"),
                invalid("an action on a search provider route", m -> {
                    withSearch(m);
                    m.getJsonObject("contributes").getJsonArray("action").add(contribution("run-search", "search"));
                }, "route 'search' is named by action 'run-search', search-provider 'find'"),
                invalid("two search providers on one route", m -> {
                    withSearch(m);
                    m.getJsonObject("contributes").getJsonArray("search-provider").add(contribution("again", "search"));
                }, "route 'search' is named by search-provider 'find', search-provider 'again'")
        );
    }

    private static void searchProvider(JsonObject manifest, String route) {
        manifest.getJsonObject("contributes").put("search-provider", new JsonArray().add(contribution("find", route)));
    }

    private static void withSearch(JsonObject manifest) {
        manifest.getJsonArray("routes").add(route("search", "POST", "/search", "authenticated").put("readOnly", true));
        searchProvider(manifest, "search");
    }

    private static Arguments invalid(String name, Consumer<JsonObject> change, String expected) {
        return Arguments.of(name, change, expected);
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("invalidManifests")
    void reject_a_manifest_with(String name, Consumer<JsonObject> change, String expected) {
        JsonObject manifest = valid();
        change.accept(manifest);

        IllegalStateException e = assertThrows(IllegalStateException.class,
                () -> loader.parse(manifest.encode(), ID, "team-services/extension.json"));

        assertThat(e.getMessage(), containsString("Invalid extension manifest team-services/extension.json: "));
        assertThat(e.getMessage(), containsString(expected));
    }

    @Test
    void report_only_the_field_that_fails_and_not_its_parents() {
        JsonObject manifest = valid();
        routes(manifest).put("readonly", true);
        manifest.remove("version");

        IllegalStateException e = assertThrows(IllegalStateException.class, () -> loader.parse(manifest.encode(), ID, "test"));

        assertThat(e.getMessage(), equalTo("Invalid extension manifest test: "
                + "/: Instance does not have required property \"version\"; "
                + "/routes/0/readonly: Property \"readonly\" does not match additional properties schema"));
    }

    static JsonObject withChat() {
        JsonObject manifest = valid();
        manifest.getJsonArray("routes").add(route("chat", "POST", "/chat", "authenticated").put("readOnly", true));
        manifest.getJsonObject("contributes").put("chat", new JsonArray().add(contribution("atlas", "chat")));
        return manifest;
    }

    @Test
    void accept_a_chat_on_a_read_only_post_route_and_dedicate_the_route_to_it() {
        ExtensionManifest manifest = loader.parse(withChat().encode(), ID, "test");

        assertThat(manifest.dedicatedRoutes(), equalTo(java.util.Set.of("chat")));
    }

    @Test
    void read_a_chat_entry_that_the_menu_route_shows_for_each_caller() throws Exception {
        JsonObject m = withChat();
        m.getJsonArray("routes").add(route("menu", "GET", "/menu", "authenticated").put("readOnly", true));
        m.put("menuRoute", "menu");
        chatEntry(m).put("menu", "caller");

        ExtensionManifest manifest = loader.parse(m.encode(), ID, "test");

        assertThat(manifest.contributes().chat().get(0).menuByCaller(), is(true));
        try (Jsonb jsonb = JsonbBuilder.create()) {
            assertThat(new JsonObject(jsonb.toJson(manifest)).getJsonObject("contributes").getJsonArray("chat")
                    .getJsonObject(0).getValue("menu"), equalTo("caller"));
        }
        m.remove("menuRoute");
        IllegalStateException e = assertThrows(IllegalStateException.class, () -> loader.parse(m.encode(), ID, "test"));
        assertThat(e.getMessage(), containsString("a screen or chat has menu 'caller', so the manifest needs a menuRoute"));
    }

    @Test
    void read_a_chat_entry_that_the_menu_leaves_out_and_refuse_another_menu_value() {
        JsonObject hidden = withChat();
        chatEntry(hidden).put("menu", false);
        JsonObject other = withChat();
        chatEntry(other).put("menu", "admins");

        assertThat(loader.parse(hidden.encode(), ID, "test").contributes().chat().get(0).menu(), equalTo(false));
        IllegalStateException e = assertThrows(IllegalStateException.class, () -> loader.parse(other.encode(), ID, "test"));
        assertThat(e.getMessage(), containsString("/contributes/chat/0/menu: "));
    }

    @Test
    void read_a_chat_entry_that_the_menu_route_makes_available_for_each_caller() throws Exception {
        JsonObject m = withChat();
        m.getJsonArray("routes").add(route("menu", "GET", "/menu", "authenticated").put("readOnly", true));
        m.put("menuRoute", "menu");
        chatEntry(m).put("availability", "caller");

        ExtensionManifest manifest = loader.parse(m.encode(), ID, "test");

        assertThat(manifest.contributes().chat().get(0).availableByCaller(), is(true));
        assertThat(manifest.contributes().chat().get(0).menuByCaller(), is(false));
        try (Jsonb jsonb = JsonbBuilder.create()) {
            assertThat(new JsonObject(jsonb.toJson(manifest)).getJsonObject("contributes").getJsonArray("chat")
                    .getJsonObject(0).getValue("availability"), equalTo("caller"));
        }
        m.remove("menuRoute");
        IllegalStateException e = assertThrows(IllegalStateException.class, () -> loader.parse(m.encode(), ID, "test"));
        assertThat(e.getMessage(), containsString("a chat has availability 'caller', so the manifest needs a menuRoute"));
    }

    @Test
    void refuse_availability_on_a_screen_and_another_availability_value() {
        JsonObject screen = valid();
        screen.getJsonObject("contributes").getJsonArray("screen").getJsonObject(0).put("availability", "caller");
        JsonObject other = withChat();
        chatEntry(other).put("availability", "everyone");

        IllegalStateException e = assertThrows(IllegalStateException.class, () -> loader.parse(screen.encode(), ID, "test"));
        assertThat(e.getMessage(), containsString("/contributes/screen/0"));
        e = assertThrows(IllegalStateException.class, () -> loader.parse(other.encode(), ID, "test"));
        assertThat(e.getMessage(), containsString("/contributes/chat/0/availability: "));
    }

    private static JsonObject chatEntry(JsonObject manifest) {
        return manifest.getJsonObject("contributes").getJsonArray("chat").getJsonObject(0);
    }

    @Test
    void read_the_opening_and_the_suggestions_of_a_chat_entry() {
        JsonObject m = withChat();
        m.getJsonObject("contributes").getJsonArray("chat").getJsonObject(0)
                .put("opening", "I can explain this architecture.")
                .put("suggestions", new JsonArray().add("What does it do?").add("Which nodes have no owner?"));

        ExtensionManifest.RouteContribution chat = loader.parse(m.encode(), ID, "test").contributes().chat().get(0);

        assertThat(chat.opening(), equalTo("I can explain this architecture."));
        assertThat(chat.suggestions(), equalTo(List.of("What does it do?", "Which nodes have no owner?")));
        assertThat(chat.opensConversation(), nullValue());
    }

    @Test
    void read_whether_a_chat_entry_opens_conversations_and_refuse_the_flag_on_another_entry() {
        JsonObject m = withChat();
        m.getJsonObject("contributes").getJsonArray("chat").getJsonObject(0).put("opensConversation", true);
        JsonObject screen = valid();
        screen.getJsonObject("contributes").getJsonArray("screen").getJsonObject(0).put("opensConversation", true);

        assertThat(loader.parse(m.encode(), ID, "test").contributes().chat().get(0).opensConversation(), is(true));
        assertThrows(IllegalStateException.class, () -> loader.parse(screen.encode(), ID, "test"));
    }

    @Test
    void read_chat_attachments_and_refuse_a_type_that_hub_cannot_detect_or_attachments_on_another_entry() {
        JsonObject m = withChat();
        chatEntry(m).put("attachments", new JsonObject().put("accept", new JsonArray().add("image/png")).put("max", 3));
        JsonObject unknown = withChat();
        chatEntry(unknown).put("attachments", new JsonObject().put("accept", new JsonArray().add("image/svg+xml")));
        JsonObject tooMany = withChat();
        chatEntry(tooMany).put("attachments", new JsonObject().put("accept", new JsonArray().add("image/png")).put("max", 6));
        JsonObject screen = valid();
        screen.getJsonObject("contributes").getJsonArray("screen").getJsonObject(0)
                .put("attachments", new JsonObject().put("accept", new JsonArray().add("image/png")));

        ExtensionManifest.ChatAttachments attachments = loader.parse(m.encode(), ID, "test").contributes().chat().get(0).attachments();
        assertThat(attachments.accept(), equalTo(List.of("image/png")));
        assertThat(attachments.max(), is(3));
        assertThat(loader.parse(withChat().encode(), ID, "test").contributes().chat().get(0).attachments(), nullValue());
        IllegalStateException e = assertThrows(IllegalStateException.class, () -> loader.parse(unknown.encode(), ID, "test"));
        assertThat(e.getMessage(), containsString("chat 'atlas' attachments accepts 'image/svg+xml', which CALM Hub cannot detect"));
        assertThrows(IllegalStateException.class, () -> loader.parse(tooMany.encode(), ID, "test"));
        assertThrows(IllegalStateException.class, () -> loader.parse(screen.encode(), ID, "test"));
    }

    @Test
    void accept_a_chat_companion_only_when_it_names_a_designer_tab_route_of_the_extension() {
        JsonObject m = withChat();
        m.getJsonObject("contributes").put("designer-tab", new JsonArray().add(contribution("tab", "services")));
        m.getJsonObject("contributes").getJsonArray("chat").getJsonObject(0).put("companion", "services");
        // A declared route that no designer tab uses is not a companion.
        JsonObject noTab = withChat();
        noTab.getJsonObject("contributes").getJsonArray("chat").getJsonObject(0).put("companion", "services");
        JsonObject screen = m.copy();
        screen.getJsonObject("contributes").getJsonArray("screen").getJsonObject(0).put("companion", "services");

        assertThat(loader.parse(m.encode(), ID, "test").contributes().chat().get(0).companion(), equalTo("services"));
        IllegalStateException e = assertThrows(IllegalStateException.class, () -> loader.parse(noTab.encode(), ID, "test"));
        assertThat(e.getMessage(), containsString(
                "chat 'atlas' has companion 'services', which is not the route of a designer-tab of this extension"));
        assertThrows(IllegalStateException.class, () -> loader.parse(screen.encode(), ID, "test"));
    }

    @Test
    void accept_refresh_companion_only_on_a_chat_entry_with_a_companion() {
        JsonObject m = withChat();
        m.getJsonObject("contributes").put("designer-tab", new JsonArray().add(contribution("tab", "services")));
        JsonObject chat = m.getJsonObject("contributes").getJsonArray("chat").getJsonObject(0);
        chat.put("companion", "services").put("refreshCompanion", "after-reply");
        JsonObject noCompanion = withChat();
        noCompanion.getJsonObject("contributes").getJsonArray("chat").getJsonObject(0).put("refreshCompanion", "never");
        JsonObject unknown = m.copy();
        unknown.getJsonObject("contributes").getJsonArray("chat").getJsonObject(0).put("refreshCompanion", "always");
        JsonObject screen = m.copy();
        screen.getJsonObject("contributes").getJsonArray("screen").getJsonObject(0).put("refreshCompanion", "after-reply");

        assertThat(loader.parse(m.encode(), ID, "test").contributes().chat().get(0).refreshCompanion(), equalTo("after-reply"));
        assertThat(loader.parse(withChat().encode(), ID, "test").contributes().chat().get(0).refreshCompanion(), equalTo(null));
        IllegalStateException e = assertThrows(IllegalStateException.class, () -> loader.parse(noCompanion.encode(), ID, "test"));
        assertThat(e.getMessage(), containsString("chat 'atlas' has refreshCompanion but no companion"));
        assertThrows(IllegalStateException.class, () -> loader.parse(unknown.encode(), ID, "test"));
        assertThrows(IllegalStateException.class, () -> loader.parse(screen.encode(), ID, "test"));
    }

    @Test
    void refuse_chat_suggestions_over_the_limits_and_an_opening_on_another_entry() {
        JsonObject tooMany = withChat();
        tooMany.getJsonObject("contributes").getJsonArray("chat").getJsonObject(0)
                .put("suggestions", new JsonArray().add("a").add("b").add("c").add("d").add("e"));
        JsonObject tooLong = withChat();
        tooLong.getJsonObject("contributes").getJsonArray("chat").getJsonObject(0).put("opening", "x".repeat(501));
        JsonObject empty = withChat();
        empty.getJsonObject("contributes").getJsonArray("chat").getJsonObject(0)
                .put("suggestions", new JsonArray().add(""));
        JsonObject screen = valid();
        screen.getJsonObject("contributes").getJsonArray("screen").getJsonObject(0).put("opening", "Hello");

        for (JsonObject manifest : List.of(tooMany, tooLong, empty, screen)) {
            IllegalStateException e = assertThrows(IllegalStateException.class, () -> loader.parse(manifest.encode(), ID, "test"));
            assertThat(e.getMessage(), containsString("Invalid extension manifest test"));
        }
    }

    @Test
    void refuse_a_chat_route_that_can_write_or_has_path_parameters() {
        JsonObject writes = withChat();
        writes.getJsonArray("routes").getJsonObject(4).remove("readOnly");
        JsonObject get = withChat();
        get.getJsonArray("routes").getJsonObject(4).put("method", "GET");
        JsonObject parameters = withChat();
        parameters.getJsonArray("routes").getJsonObject(4).put("path", "/chat/{namespace}");

        for (JsonObject manifest : List.of(writes, get, parameters)) {
            IllegalStateException e = assertThrows(IllegalStateException.class, () -> loader.parse(manifest.encode(), ID, "test"));
            assertThat(e.getMessage(), containsString("chat 'atlas' must name a readOnly POST route with no path parameters, "
                    + "but route 'chat' is not one"));
        }
    }

    @Test
    void accept_namespace_hub_data_on_a_chat_route_but_not_document() {
        JsonObject data = withChat();
        data.getJsonArray("routes").getJsonObject(4).put("hubData", new JsonArray().add("patterns").add("standards")
                .add("interfaces").add("detailed-architectures").add("c4-mapping"));
        assertThat(loader.parse(data.encode(), ID, "test").routes().get(4).hubData().size(), is(5));

        JsonObject document = withChat();
        document.getJsonArray("routes").getJsonObject(4).put("hubData", new JsonArray().add("document"));
        IllegalStateException e = assertThrows(IllegalStateException.class, () -> loader.parse(document.encode(), ID, "test"));
        assertThat(e.getMessage(), containsString("chat 'atlas' names route 'chat', whose hubData has document"));
    }

    @Test
    void refuse_a_command_or_another_entry_that_names_a_chat_route() {
        JsonObject command = withChat();
        command.getJsonObject("commands").put("ask", new JsonObject()
                .put("route", "chat").put("description", "Ask").put("input", new JsonObject().put("type", "object")));
        JsonObject search = withChat();
        search.getJsonObject("contributes").put("search-provider", new JsonArray().add(contribution("find", "chat")));
        JsonObject twoChats = withChat();
        twoChats.getJsonObject("contributes").getJsonArray("chat").add(contribution("other", "chat"));

        assertThat(assertThrows(IllegalStateException.class, () -> loader.parse(command.encode(), ID, "test")).getMessage(),
                containsString("route 'chat' is named by chat 'atlas', command 'ask'. Only CALM Hub calls this route"));
        assertThat(assertThrows(IllegalStateException.class, () -> loader.parse(search.encode(), ID, "test")).getMessage(),
                containsString("route 'chat' is named by chat 'atlas', search-provider 'find'. Only CALM Hub calls this route"));
        assertThat(assertThrows(IllegalStateException.class, () -> loader.parse(twoChats.encode(), ID, "test")).getMessage(),
                containsString("route 'chat' is named by chat 'atlas', chat 'other'. Only CALM Hub calls this route"));
    }

    @Test
    void reserve_the_chat_provider_id() {
        JsonObject manifest = valid().put("id", "chat-provider");

        IllegalStateException e = assertThrows(IllegalStateException.class,
                () -> loader.parse(manifest.encode(), "chat-provider", "test"));

        assertThat(e.getMessage(), containsString("id 'chat-provider' is reserved for calm.extensions.chat-provider"));
    }

    @ParameterizedTest
    @ValueSource(strings = {"http", "file-types"})
    void reject_a_reserved_id(String id) {
        JsonObject manifest = valid().put("id", id);

        IllegalStateException e = assertThrows(IllegalStateException.class,
                () -> loader.parse(manifest.encode(), id, "test"));

        assertThat(e.getMessage(), containsString("id '" + id + "' is reserved for calm.extensions." + id));
    }

    @Test
    void reject_text_that_is_not_a_json_object() {
        IllegalStateException e = assertThrows(IllegalStateException.class, () -> loader.parse("[1]", ID, "test"));

        assertThat(e.getMessage(), containsString("not a JSON object"));
    }

    @Test
    void reject_text_that_is_not_json() {
        IllegalStateException e = assertThrows(IllegalStateException.class, () -> loader.parse("{", ID, "test"));

        assertThat(e.getMessage(), containsString("not a JSON object"));
    }

    @Test
    void reject_an_unsupported_hub_api_before_the_schema_check() {
        IllegalStateException e = assertThrows(IllegalStateException.class,
                () -> loader.parse(valid().put("hubApi", 1).put("unknown", true).encode(), ID, "test"));

        assertThat(e.getMessage(), containsString("hubApi must be one of [0], but was 1"));
    }

    @Test
    void reject_a_hub_api_that_is_not_an_integer() {
        IllegalStateException e = assertThrows(IllegalStateException.class,
                () -> loader.parse(valid().put("hubApi", "0").encode(), ID, "test"));

        assertThat(e.getMessage(), containsString("hubApi must be one of [0], but was 0"));
    }

    @Test
    void load_each_folder_of_a_directory_in_name_order() throws IOException {
        write("zeta", valid().put("id", "zeta"));
        write("alpha", valid().put("id", "alpha"));
        Files.createDirectories(tempDir.resolve(".git"));
        Files.writeString(tempDir.resolve("README.md"), "Not a manifest");

        List<ExtensionManifest> manifests = loader.loadDirectory(tempDir);

        assertThat(manifests.stream().map(ExtensionManifest::id).toList(), contains("alpha", "zeta"));
    }

    @Test
    void skip_a_folder_with_no_manifest() throws IOException {
        Files.createDirectories(tempDir.resolve("lost+found"));
        write(ID, valid());

        List<String> warnings = captureWarnings(ExtensionManifestLoader.class, () ->
                assertThat(loader.loadDirectory(tempDir).stream().map(ExtensionManifest::id).toList(), contains(ID)));

        assertThat(warnings, hasItem(containsString(tempDir.resolve("lost+found").toString())));
    }

    @ParameterizedTest
    @ValueSource(strings = {"authenticated", "read", "write", "admin", "domain_read", "domain_write", "domain_admin", "global_admin"})
    void accept_each_allowed_scope(String scope) {
        JsonObject manifest = valid();
        routes(manifest).put("scope", scope).put("path", "/namespaces/{namespace}/domains/{domain}/screen");

        assertThat(loader.parse(manifest.encode(), ID, "test").routes().getFirst().scope(), equalTo(scope));
    }

    @Test
    void reject_a_directory_that_does_not_exist() {
        IllegalStateException e = assertThrows(IllegalStateException.class,
                () -> loader.loadDirectory(tempDir.resolve("missing")));

        assertThat(e.getMessage(), containsString("is not a directory"));
    }

    @Test
    void name_the_file_of_an_invalid_manifest() throws IOException {
        write(ID, valid().put("name", ""));

        IllegalStateException e = assertThrows(IllegalStateException.class, () -> loader.loadDirectory(tempDir));

        assertThat(e.getMessage(), containsString(tempDir.resolve(ID).resolve("extension.json").toString()));
        assertThat(e.getMessage(), containsString("/name"));
    }

    @Test
    void load_the_example_manifest_for_local_development() {
        List<ExtensionManifest> manifests = loader.loadDirectory(Path.of("local-dev/extensions"));

        assertThat(manifests.stream().map(ExtensionManifest::id).toList(), contains("example-services"));
    }

    @Test
    void load_the_extensions_in_the_monorepo() {
        List<ExtensionManifest> manifests = loader.loadDirectory(Path.of("../calm-hub-extensions"));

        assertThat(manifests.stream().map(ExtensionManifest::id).toList(), containsInAnyOrder("c4", "compliance", "ea-layers"));
        assertThat(lens(manifests, "c4").params().keySet(), contains("level", "scope"));
        assertThat(lens(manifests, "ea-layers").params().keySet(), contains("view"));
        for (String id : List.of("c4", "ea-layers")) {
            assertThat(lens(manifests, id).notationContent(), hasKey("shapes"));
        }
        ExtensionManifest compliance = manifests.stream().filter(m -> m.id().equals("compliance")).findFirst().orElseThrow();
        assertThat(compliance.route("run").orElseThrow().callerPermissions(), is(true));
        assertThat(compliance.contributes().decoratorViews().getFirst().overlay().hide(), contains("retired"));
    }

    private static ExtensionManifest.DiagramLens lens(List<ExtensionManifest> manifests, String id) {
        return manifests.stream().filter(m -> m.id().equals(id)).findFirst().orElseThrow().contributes().diagramLens().getFirst();
    }

    @Test
    void load_the_demo_manifest_with_a_resource_route() {
        List<ExtensionManifest> manifests = loader.loadDirectory(Path.of("local-dev/demo-extensions"));

        assertThat(manifests.stream().map(ExtensionManifest::id).toList(), hasItem("release-tracker"));
        ExtensionManifest releases = manifests.stream().filter(m -> m.id().equals("release-tracker")).findFirst().orElseThrow();
        assertThat(releases.routes().stream().filter(r -> r.id().equals("tab")).findFirst().orElseThrow().path(),
                is("/tab/{resourceType}/{resourceId}"));
    }

    @Test
    void load_the_demo_manifest_with_every_ui_extension_point() {
        List<ExtensionManifest> manifests = loader.loadDirectory(Path.of("local-dev/demo-extensions"));

        assertThat(manifests.stream().map(ExtensionManifest::id).toList(), contains("release-tracker"));
        ExtensionManifest releases = manifests.get(0);
        assertThat(releases.contributes().byRoutePoint().keySet(),
                contains("action", "designer-tab", "detail-panel", "landing-card", "screen", "search-provider"));
        assertThat(releases.contributes().decoratorViews(), hasSize(1));
        assertThat(releases.contributes().decoratorViews().get(0).match().type(), equalTo("release-risk"));
    }

    @Test
    void load_the_built_in_manifests_in_the_index() {
        List<ExtensionManifest> manifests = loader.loadClasspath(getClass().getClassLoader(), BUILTIN_BASE);

        assertThat(manifests.stream().map(ExtensionManifest::id).toList(), contains("builtin-views"));
    }

    @Test
    void load_no_built_in_manifests_when_there_is_no_index() {
        assertThat(loader.loadClasspath(getClass().getClassLoader(), "extensions-test/none/"), empty());
    }

    @Test
    void reject_an_index_entry_with_no_manifest() {
        IllegalStateException e = assertThrows(IllegalStateException.class,
                () -> loader.loadClasspath(getClass().getClassLoader(), "extensions-test/broken/"));

        assertThat(e.getMessage(), containsString("Built-in extension missing has no classpath resource"));
    }

    @Test
    void ship_the_standard_decorator_views() {
        var manifests = loader.loadClasspath(getClass().getClassLoader(), ExtensionManifestLoader.BUILTIN_BASE);
        assertThat(manifests.stream().map(ExtensionManifest::id).toList(), contains("control-evaluation", "deployment"));
        assertThat(manifests.getFirst().contributes().decoratorViews().getFirst().overlay().hide(), contains("not-applicable"));
    }

    @Test
    void accept_a_designer_tab_and_a_detail_panel_on_a_route_that_takes_its_body_from_hub() {
        JsonObject manifest = valid();
        manifest.getJsonArray("routes").add(route("hub-view", "POST", "/views/{namespace}/{resourceType}/{resourceId}", "read")
                .put("readOnly", true).put("hubData", new JsonArray().add("document")));
        manifest.getJsonObject("contributes")
                .put("designer-tab", new JsonArray().add(contribution("tab", "hub-view")))
                .put("detail-panel", new JsonArray().add(contribution("panel", "hub-view")));

        ExtensionManifest loaded = loader.parse(manifest.encode(), ID, "test");

        assertThat(loaded.contributes().designerTab(), hasSize(1));
        assertThat(loaded.contributes().detailPanel(), hasSize(1));
    }

    @Test
    void reject_a_designer_tab_or_a_detail_panel_on_a_post_route_without_hub_data_and_a_screen_on_a_hub_data_route() {
        JsonObject manifest = valid();
        manifest.getJsonArray("routes").add(route("hub-view", "POST", "/views/{namespace}/{resourceType}/{resourceId}", "read")
                .put("readOnly", true).put("hubData", new JsonArray().add("document")));
        manifest.getJsonObject("contributes")
                .put("designer-tab", new JsonArray().add(contribution("tab", "add-service")))
                .put("detail-panel", new JsonArray().add(contribution("panel", "add-service")))
                .put("landing-card", new JsonArray().add(contribution("card", "hub-view")));
        manifest.getJsonObject("contributes").getJsonArray("screen").add(contribution("page", "hub-view"));

        IllegalStateException e = assertThrows(IllegalStateException.class, () -> loader.parse(manifest.encode(), ID, "test"));

        assertThat(e.getMessage(), containsString("designer-tab 'tab' must name a GET route, or a route with hubData, but route 'add-service' is POST"));
        assertThat(e.getMessage(), containsString("detail-panel 'panel' must name a GET route, or a route with hubData, but route 'add-service' is POST"));
        assertThat(e.getMessage(), containsString("screen 'page' must name a GET route, but route 'hub-view' is POST"));
        assertThat(e.getMessage(), containsString("landing-card 'card' must name a GET route, but route 'hub-view' is POST"));
    }

    @Test
    void reject_a_designer_tab_or_a_detail_panel_on_a_read_only_post_route_without_hub_data() {
        JsonObject manifest = valid();
        manifest.getJsonArray("routes").add(route("read-post", "POST", "/views/{namespace}/{resourceType}/{resourceId}", "read")
                .put("readOnly", true));
        manifest.getJsonObject("contributes")
                .put("designer-tab", new JsonArray().add(contribution("tab", "read-post")))
                .put("detail-panel", new JsonArray().add(contribution("panel", "read-post")));

        IllegalStateException e = assertThrows(IllegalStateException.class, () -> loader.parse(manifest.encode(), ID, "test"));

        assertThat(e.getMessage(), containsString("designer-tab 'tab' must name a GET route, or a route with hubData, but route 'read-post' is POST"));
        assertThat(e.getMessage(), containsString("detail-panel 'panel' must name a GET route, or a route with hubData, but route 'read-post' is POST"));
    }

    @Test
    void warn_about_a_designer_tab_whose_path_the_ui_cannot_fill_and_still_load_it() {
        JsonObject manifest = valid();
        manifest.getJsonArray("routes")
                .add(route("tab", "GET", "/namespaces/{namespace}/{resourceType}/{resourceId}/versions/{version}/{selectedElement}", "read"))
                .add(route("by-resource", "GET", "/namespaces/{namespace}/resources/{resource}", "read"));
        manifest.getJsonObject("contributes").put("designer-tab", new JsonArray()
                .add(contribution("fillable", "tab"))
                .add(contribution("unfillable", "by-resource")));

        List<String> warnings = captureWarnings(ExtensionManifestLoader.class, () ->
                assertThat(loader.parse(manifest.encode(), ID, "test").contributes().designerTab(), hasSize(2)));

        assertThat(warnings, hasSize(1));
        assertThat(warnings, hasItem("Extension manifest test: the UI hides designer-tab 'unfillable', because it cannot "
                + "fill {resource} in the path of route 'by-resource'. It fills only [namespace, resourceType, resourceId, "
                + "version, selectedElement]"));
    }

    static List<String> captureWarnings(Class<?> source, Runnable action) {
        Logger logger = Logger.getLogger(source.getName());
        List<String> warnings = new ArrayList<>();
        Handler handler = new Handler() {
            @Override
            public void publish(LogRecord record) {
                if (record.getLevel().intValue() >= Level.WARNING.intValue()) {
                    warnings.add(record.getMessage());
                }
            }

            @Override
            public void flush() {
            }

            @Override
            public void close() {
            }
        };
        logger.addHandler(handler);
        try {
            action.run();
        } finally {
            logger.removeHandler(handler);
        }
        return warnings;
    }

    private void write(String folder, JsonObject manifest) throws IOException {
        Path dir = Files.createDirectories(tempDir.resolve(folder));
        Files.writeString(dir.resolve("extension.json"), manifest.encodePrettily());
    }
}
