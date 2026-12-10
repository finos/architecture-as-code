package org.finos.calm.extensions;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.vertx.core.json.DecodeException;
import io.vertx.core.json.JsonObject;
import io.vertx.json.schema.Draft;
import io.vertx.json.schema.JsonSchema;
import io.vertx.json.schema.JsonSchemaOptions;
import io.vertx.json.schema.OutputFormat;
import io.vertx.json.schema.OutputUnit;
import io.vertx.json.schema.Validator;
import org.finos.calm.assets.ImageAsset;
import org.finos.calm.domain.extensions.ExtensionManifest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

/**
 * Reads and validates extension manifests (ADR 0012). The JSON Schema checks the shape. This class
 * checks what the schema cannot: route references, the scope rules of ADR 0011, the id against the
 * folder name and the MCP tool name length. Every failure is an {@link IllegalStateException}
 * that names the manifest, so that Hub stops at start up with a clear message.
 */
public class ExtensionManifestLoader {

    public static final String MANIFEST_FILE = "extension.json";
    public static final String BUILTIN_BASE = "META-INF/calm-extensions/builtin/";
    static final String BUILTIN_INDEX = "index.txt";
    static final Set<Integer> SUPPORTED_HUB_API = Set.of(0);
    /** The tool name limit of common MCP clients. The MCP specification allows 128. */
    static final int MAX_TOOL_NAME_LENGTH = 64;
    /** Ids that would clash with the static {@code calm.extensions.*} settings. */
    static final Set<String> RESERVED_IDS = Set.of("dir", "identity", "http", "allow-without-auth", "chat-provider",
            "file-types");

    private static final Logger LOG = LoggerFactory.getLogger(ExtensionManifestLoader.class);
    private static final String SCHEMA_PATH = "META-INF/calm-extensions/schema/%d/extension.schema.json";
    private static final Pattern PATH_PARAM = Pattern.compile("\\{([^}]+)}");
    private static final Set<String> NAMESPACE_SCOPES = Set.of("read", "write", "admin");
    private static final Set<String> DOMAIN_SCOPES = Set.of("domain_read", "domain_write", "domain_admin");
    private static final Pattern GENERIC_SCHEMA_ERROR = Pattern.compile(
            "Property \".*\" does not match schema|A subschema had errors|Items did not match schema"
                    + "|Property name \".*\" does not match schema");
    private static final Pattern ADDITIONAL_PROPERTY = Pattern.compile("Property \".*\" does not match additional properties schema");
    private static final Set<String> GET_ONLY_POINTS = Set.of("screen", "landing-card");
    /** A resource view can also take the resource from Hub, as a lens does, because the UI sends it a resource. */
    private static final Set<String> RESOURCE_VIEW_POINTS = Set.of("designer-tab", "detail-panel");
    /** The path parameters that the UI can fill for a designer tab (test resource extensions-test/designer-tab-params.json). */
    static final List<String> DESIGNER_TAB_PARAMS = List.of("namespace", "resourceType", "resourceId", "version",
            "selectedElement");

    /** Query parameters that the Diagram tab or the extension context already use. A lens param must not take one. */
    static final Set<String> RESERVED_LENS_PARAMS = Set.of("tab", "lens", "node", "extension", "exact", "type", "schema",
            "q", "namespace", "resource", "resourceType", "resourceId", "version", "selectedElement");
    /** The lenses that ship with Hub UI. */
    static final Set<String> RESERVED_LENS_IDS = Set.of("calm", "json");
    private static final NotationChecker NOTATIONS = NotationChecker.SHARED;

    private final ObjectMapper mapper = new ObjectMapper()
            .configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, true);
    private final Map<Integer, Validator> validators = new HashMap<>();

    /** Loads {@code <dir>/<id>/extension.json} for each folder in {@code dir}. Hidden folders and folders without a manifest are skipped. */
    public List<ExtensionManifest> loadDirectory(Path dir) {
        if (!Files.isDirectory(dir)) {
            throw new IllegalStateException("calm.extensions.dir " + dir + " is not a directory");
        }
        List<Path> folders;
        try (Stream<Path> entries = Files.list(dir)) {
            folders = entries.filter(Files::isDirectory)
                    .filter(p -> !p.getFileName().toString().startsWith("."))
                    .sorted()
                    .toList();
        } catch (IOException e) {
            throw new UncheckedIOException("Cannot list extensions in " + dir, e);
        }
        List<ExtensionManifest> manifests = new ArrayList<>();
        for (Path folder : folders) {
            Path file = folder.resolve(MANIFEST_FILE);
            if (!Files.isRegularFile(file)) {
                LOG.warn("Skipping extension folder {}: no {}", folder, MANIFEST_FILE);
                continue;
            }
            String json;
            try {
                json = Files.readString(file, StandardCharsets.UTF_8);
            } catch (IOException e) {
                throw new UncheckedIOException("Cannot read extension manifest " + file, e);
            }
            manifests.add(parse(json, folder.getFileName().toString(), file.toString(), name -> openFile(folder.resolve(name))));
        }
        return manifests;
    }

    /**
     * Loads the built-in manifests listed in {@code <base>index.txt}, one id on each line, from
     * {@code <base><id>/extension.json}. A classpath cannot be listed in a native image, so the
     * index is required. With no index there are no built-in extensions.
     */
    public List<ExtensionManifest> loadClasspath(ClassLoader classLoader, String base) {
        String index = readResource(classLoader, base + BUILTIN_INDEX);
        if (index == null) {
            return List.of();
        }
        List<ExtensionManifest> manifests = new ArrayList<>();
        for (String line : index.lines().map(String::trim).toList()) {
            if (line.isEmpty() || line.startsWith("#")) {
                continue;
            }
            String resource = base + line + "/" + MANIFEST_FILE;
            String json = readResource(classLoader, resource);
            if (json == null) {
                throw new IllegalStateException("Built-in extension " + line + " has no classpath resource " + resource);
            }
            String folder = base + line + "/";
            manifests.add(parse(json, line, "classpath:" + resource, name -> classLoader.getResourceAsStream(folder + name)));
        }
        return manifests;
    }

    /**
     * @param expectedId the folder name, which the manifest id must equal
     * @param source     names the manifest in error messages
     */
    public ExtensionManifest parse(String json, String expectedId, String source) {
        return parse(json, expectedId, source, name -> null);
    }

    /**
     * @param siblings opens a file next to the manifest by name, or returns null when there is none. The schema
     *                 allows only a plain file name, so a name cannot leave the extension folder.
     */
    ExtensionManifest parse(String json, String expectedId, String source, Function<String, InputStream> siblings) {
        JsonObject raw;
        try {
            raw = new JsonObject(json);
        } catch (DecodeException | ClassCastException e) {
            throw invalid(source, List.of("not a JSON object"));
        }
        Object hubApi = raw.getValue("hubApi");
        if (!(hubApi instanceof Integer version) || !SUPPORTED_HUB_API.contains(version)) {
            throw invalid(source, List.of("hubApi must be one of " + SUPPORTED_HUB_API + ", but was " + hubApi));
        }
        List<String> schemaErrors = schemaErrors(validator(version).validate(raw));
        if (!schemaErrors.isEmpty()) {
            throw invalid(source, schemaErrors);
        }
        ExtensionManifest manifest;
        try {
            // From the text, not from raw: raw holds each decimal as its nearest double, and the form checks need
            // the number as written.
            manifest = mapper.readValue(json, ExtensionManifest.class);
        } catch (JsonProcessingException e) {
            // The schema and the records disagree, which is a Hub defect, not an author error.
            throw new IllegalStateException("Cannot read extension manifest " + source, e);
        }
        List<String> problems = check(manifest, expectedId);
        manifest = withNotations(manifest, siblings, problems);
        manifest = withLogo(manifest, siblings, problems);
        if (!problems.isEmpty()) {
            throw invalid(source, problems);
        }
        warnUnfillableTabs(manifest, source);
        return manifest;
    }

    static List<String> check(ExtensionManifest manifest, String expectedId) {
        List<String> problems = new ArrayList<>();
        String id = manifest.id();
        if (!id.equals(expectedId)) {
            problems.add("id '" + id + "' must equal the folder name '" + expectedId + "'");
        }
        if (RESERVED_IDS.contains(id)) {
            problems.add("id '" + id + "' is reserved for calm.extensions." + id);
        }
        checkRoutes(manifest, problems);
        checkCommands(manifest, problems);
        checkContributions(manifest, problems);
        checkMenuRoute(manifest, problems);
        ExtensionForms.check(manifest, problems);
        ExtensionFormFiles.checkChats(manifest, problems);
        ExtensionWizards.check(manifest, problems);
        checkDedicatedRoutes(manifest, problems);
        return problems;
    }

    /**
     * Only its dedicated Hub endpoint calls a dedicated route, so that its checks run on each call. Another entry or
     * a command that names the route would call it through the generic proxy, which refuses it.
     */
    private static void checkDedicatedRoutes(ExtensionManifest manifest, List<String> problems) {
        Map<String, List<String>> users = new HashMap<>();
        manifest.contributes().byRoutePoint().forEach((point, entries) -> entries.forEach(entry ->
                users.computeIfAbsent(entry.route(), r -> new ArrayList<>()).add(point + " '" + entry.id() + "'")));
        manifest.commands().forEach((name, command) ->
                users.computeIfAbsent(command.route(), r -> new ArrayList<>()).add("command '" + name + "'"));
        if (manifest.menuRoute() != null) {
            users.computeIfAbsent(manifest.menuRoute(), r -> new ArrayList<>()).add("menuRoute");
        }
        if (manifest.contributes().diagramLens() != null) {
            manifest.contributes().diagramLens().forEach(lens ->
                    users.computeIfAbsent(lens.route(), r -> new ArrayList<>()).add("diagram-lens '" + lens.id() + "'"));
        }
        if (manifest.contributes().form() != null) {
            manifest.contributes().form().forEach(form -> {
                users.computeIfAbsent(form.route(), r -> new ArrayList<>()).add("form '" + form.id() + "'");
                form.fields().stream().filter(field -> field.optionsFrom() != null).forEach(field ->
                        users.computeIfAbsent(field.optionsFrom().route(), r -> new ArrayList<>())
                                .add("form '" + form.id() + "' field '" + field.id() + "'"));
            });
        }
        if (manifest.contributes().wizard() != null) {
            manifest.contributes().wizard().forEach(wizard -> {
                users.computeIfAbsent(wizard.state(), r -> new ArrayList<>()).add("wizard '" + wizard.id() + "' state");
                users.computeIfAbsent(wizard.route(), r -> new ArrayList<>()).add("wizard '" + wizard.id() + "'");
                wizard.steps().stream().filter(step -> step.fields() != null)
                        .flatMap(step -> step.fields().stream().filter(field -> field.optionsFrom() != null)
                                .map(field -> Map.entry(step, field)))
                        .forEach(entry -> users.computeIfAbsent(entry.getValue().optionsFrom().route(), r -> new ArrayList<>())
                                .add("wizard '" + wizard.id() + "' step '" + entry.getKey().id() + "' field '"
                                        + entry.getValue().id() + "'"));
            });
        }
        manifest.dedicatedRoutes().stream().sorted().forEach(route -> {
            List<String> names = users.getOrDefault(route, List.of());
            if (names.size() > 1) {
                problems.add("route '" + route + "' is named by " + String.join(", ", names)
                        + ". Only CALM Hub calls this route, through the endpoint of one entry, so no other entry or command may name it");
            }
        });
        List<ExtensionManifest.RouteContribution> chats = manifest.contributes().chat();
        for (ExtensionManifest.RouteContribution chat : chats == null ? List.<ExtensionManifest.RouteContribution>of() : chats) {
            manifest.route(chat.route()).ifPresent(route -> {
                if (!"POST".equals(route.method()) || !route.readOnly() || !pathParams(route.path()).isEmpty()) {
                    problems.add("chat '" + chat.id() + "' must name a readOnly POST route with no path parameters, "
                            + "but route '" + route.id() + "' is not one");
                }
                if (route.sendsHubData() && route.hubData().contains(ExtensionManifest.Route.DOCUMENT)) {
                    problems.add("chat '" + chat.id() + "' names route '" + route.id() + "', whose hubData has document. "
                            + "The chat context holds the document of a shared resource, so remove it");
                }
            });
        }
    }

    private static void checkRoutes(ExtensionManifest manifest, List<String> problems) {
        Set<String> ids = new HashSet<>();
        // A chat reads hubData for the namespace of the shared context, which the chat endpoint checks, not the path.
        Set<String> chatRoutes = new HashSet<>();
        if (manifest.contributes().chat() != null) {
            manifest.contributes().chat().forEach(chat -> chatRoutes.add(chat.route()));
        }
        for (ExtensionManifest.Route route : manifest.routes()) {
            String where = "route '" + route.id() + "'";
            if (!ids.add(route.id())) {
                problems.add(where + " is declared more than once");
            }
            for (String segment : route.path().split("/")) {
                if (segment.equals(".") || segment.equals("..")) {
                    problems.add(where + " path must not have a '" + segment + "' segment");
                }
            }
            List<String> params = pathParams(route.path());
            if (new HashSet<>(params).size() != params.size()) {
                problems.add(where + " path has a parameter more than once");
            }
            if (NAMESPACE_SCOPES.contains(route.scope()) && !params.contains("namespace")) {
                problems.add(where + " has scope '" + route.scope() + "', so its path needs a {namespace} parameter");
            }
            if (DOMAIN_SCOPES.contains(route.scope()) && !params.contains("domain")) {
                problems.add(where + " has scope '" + route.scope() + "', so its path needs a {domain} parameter");
            }
            if (route.sendsHubData() && !chatRoutes.contains(route.id())) {
                checkHubData(where, route, params, problems);
            }
            if (route.callerPermissions() && !params.contains("namespace")) {
                problems.add(where + " has callerPermissions, so its path needs a {namespace} parameter");
            }
        }
        checkAmbiguousRoutes(manifest.routes(), problems);
    }

    /**
     * Hub reads the data of the namespace in the path, and the resource of the path for {@code document}, with the scope
     * that it checked, and sends it as the body. So the route reads only, names what Hub reads, and takes no body of
     * its own.
     */
    private static void checkHubData(String where, ExtensionManifest.Route route, List<String> params, List<String> problems) {
        if (!"POST".equals(route.method()) || !route.readOnly()) {
            problems.add(where + " has hubData, so it must be a POST route with readOnly true: Hub sends the data as its body");
        }
        if (!"read".equals(route.scope())) {
            problems.add(where + " has hubData, so its scope must be 'read'");
        }
        if (route.hubData().contains(ExtensionManifest.Route.DOCUMENT)
                && !params.containsAll(List.of("namespace", "resourceType", "resourceId"))) {
            problems.add(where + " hubData has document, so its path needs {namespace}, {resourceType} and {resourceId}");
        } else if (!params.contains("namespace")) {
            problems.add(where + " has hubData, so its path needs {namespace}");
        }
        if (route.hubData().contains(ExtensionManifest.Route.DETAILED_ARCHITECTURES)
                && !route.hubData().contains(ExtensionManifest.Route.DOCUMENT)) {
            problems.add(where + " hubData has detailed-architectures, so it needs document too");
        }
    }

    /**
     * The matcher takes the route with more literal segments. When two routes can match one path and
     * have the same number, the manifest order would choose the scope, so Hub refuses them.
     */
    private static void checkAmbiguousRoutes(List<ExtensionManifest.Route> routes, List<String> problems) {
        for (int j = 1; j < routes.size(); j++) {
            for (int i = 0; i < j; i++) {
                ExtensionManifest.Route first = routes.get(i);
                ExtensionManifest.Route second = routes.get(j);
                if (!first.method().equals(second.method())) {
                    continue;
                }
                String[] a = first.path().split("/", -1);
                String[] b = second.path().split("/", -1);
                if (a.length != b.length) {
                    continue;
                }
                boolean overlap = true;
                boolean samePlaces = true;
                int literalsA = 0;
                int literalsB = 0;
                for (int k = 0; k < a.length && overlap; k++) {
                    boolean paramA = isParam(a[k]);
                    boolean paramB = isParam(b[k]);
                    literalsA += paramA ? 0 : 1;
                    literalsB += paramB ? 0 : 1;
                    samePlaces &= paramA == paramB;
                    // A parameter does not match an empty segment.
                    overlap = paramA ? !b[k].isEmpty() : paramB ? !a[k].isEmpty() : a[k].equals(b[k]);
                }
                if (!overlap || literalsA != literalsB) {
                    continue;
                }
                // {a} and {b} in the same place match the same requests.
                String where = "route '" + second.id() + "'";
                problems.add(samePlaces
                        ? where + " has the same method and path as another route"
                        : where + " and route '" + first.id() + "' can match the same path with the same number of "
                                + "literal segments, so neither takes priority");
            }
        }
    }

    private static boolean isParam(String segment) {
        return segment.length() > 2 && segment.startsWith("{") && segment.endsWith("}");
    }

    private static void checkCommands(ExtensionManifest manifest, List<String> problems) {
        manifest.commands().forEach((name, command) -> {
            String where = "command '" + name + "'";
            String toolName = toolName(manifest.id(), name);
            if (toolName.length() > MAX_TOOL_NAME_LENGTH) {
                problems.add(where + " gives the MCP tool name '" + toolName + "', which is longer than "
                        + MAX_TOOL_NAME_LENGTH + " characters");
            }
            manifest.route(command.route()).ifPresentOrElse(route -> {
                // The command input would be lost: Hub replaces the body, and the CLI and MCP send no query.
                if (route.sendsHubData()) {
                    problems.add(where + " names route '" + route.id() + "', which has hubData. A command cannot use it");
                }
                Object properties = command.input().get("properties");
                Object required = command.input().get("required");
                for (String param : pathParams(route.path())) {
                    boolean declared = properties instanceof Map<?, ?> map && map.containsKey(param);
                    boolean isRequired = required instanceof List<?> list && list.contains(param);
                    if (!declared || !isRequired) {
                        problems.add(where + " input must have a required property '" + param
                                + "' for the path of route '" + route.id() + "'");
                    }
                }
            }, () -> problems.add(where + " names route '" + command.route() + "', which is not declared"));
        });
    }

    private static void checkContributions(ExtensionManifest manifest, List<String> problems) {
        manifest.contributes().byRoutePoint().forEach((point, entries) -> {
            Set<String> ids = new HashSet<>();
            for (ExtensionManifest.RouteContribution entry : entries) {
                String where = point + " '" + entry.id() + "'";
                if (!ids.add(entry.id())) {
                    problems.add(where + " is declared more than once");
                }
                manifest.route(entry.route()).ifPresentOrElse(route -> {
                    if (GET_ONLY_POINTS.contains(point) && !"GET".equals(route.method())) {
                        problems.add(where + " must name a GET route, but route '" + route.id() + "' is " + route.method());
                    }
                    if (RESOURCE_VIEW_POINTS.contains(point) && !"GET".equals(route.method()) && !route.sendsHubData()) {
                        problems.add(where + " must name a GET route, or a route with hubData, but route '" + route.id()
                                + "' is " + route.method());
                    }
                    // Hub sends the query as the body, and the search page has no context for a path parameter.
                    if ("search-provider".equals(point) && (!"POST".equals(route.method()) || !route.readOnly()
                            || !pathParams(route.path()).isEmpty() || route.sendsHubData())) {
                        problems.add(where + " must name a readOnly POST route with no path parameters and no hubData, "
                                + "but route '" + route.id() + "' is not");
                    }
                }, () -> problems.add(where + " names route '" + entry.route() + "', which is not declared"));
                checkCompanion(manifest, where, entry, problems);
            }
        });
        List<ExtensionManifest.DecoratorView> views = manifest.contributes().decoratorViews();
        if (views != null) {
            Set<String> ids = new HashSet<>();
            for (ExtensionManifest.DecoratorView view : views) {
                if (!ids.add(view.id())) {
                    problems.add("decorator-views '" + view.id() + "' is declared more than once");
                }
            }
        }
        List<ExtensionManifest.DiagramLens> lenses = manifest.contributes().diagramLens();
        if (lenses != null) {
            Set<String> ids = new HashSet<>();
            for (ExtensionManifest.DiagramLens lens : lenses) {
                if (!ids.add(lens.id())) {
                    problems.add("diagram-lens '" + lens.id() + "' is declared more than once");
                }
                checkLens(manifest, lens, problems);
            }
        }
    }

    private static void checkCompanion(ExtensionManifest manifest, String where, ExtensionManifest.RouteContribution entry,
                                       List<String> problems) {
        String companion = entry.companion();
        if (companion == null) {
            if (entry.refreshCompanion() != null) {
                problems.add(where + " has refreshCompanion but no companion");
            }
            return;
        }
        List<ExtensionManifest.RouteContribution> tabs = manifest.contributes().designerTab();
        if (tabs == null || tabs.stream().noneMatch(tab -> companion.equals(tab.route()))) {
            problems.add(where + " has companion '" + companion + "', which is not the route of a designer-tab of this "
                    + "extension");
        }
    }

    /** The menu has no context, so the menu route takes no path parameter, and the UI only reads it. */
    private static void checkMenuRoute(ExtensionManifest manifest, List<String> problems) {
        boolean callerEntries = Stream.of(manifest.contributes().screen(), manifest.contributes().chat())
                .filter(Objects::nonNull)
                .flatMap(List::stream)
                .anyMatch(ExtensionManifest.RouteContribution::menuByCaller);
        List<ExtensionManifest.RouteContribution> chats = manifest.contributes().chat();
        boolean callerChats = chats != null && chats.stream().anyMatch(ExtensionManifest.RouteContribution::availableByCaller);
        String menuRoute = manifest.menuRoute();
        if (menuRoute == null) {
            if (callerEntries) {
                problems.add("a screen or chat has menu 'caller', so the manifest needs a menuRoute");
            }
            if (callerChats) {
                problems.add("a chat has availability 'caller', so the manifest needs a menuRoute");
            }
            return;
        }
        if (!callerEntries && !callerChats) {
            problems.add("menuRoute is set, but no screen or chat has menu 'caller' and no chat has availability 'caller'");
        }
        manifest.route(menuRoute).ifPresentOrElse(route -> {
            if (!"GET".equals(route.method()) || !route.readOnly() || !pathParams(route.path()).isEmpty()) {
                problems.add("menuRoute must name a GET readOnly route with no path parameters, but route '" + route.id()
                        + "' is not one");
            }
        }, () -> problems.add("menuRoute names route '" + menuRoute + "', which is not declared"));
    }

    private static void checkLens(ExtensionManifest manifest, ExtensionManifest.DiagramLens lens, List<String> problems) {
        String where = "diagram-lens '" + lens.id() + "'";
        if (RESERVED_LENS_IDS.contains(lens.id())) {
            problems.add(where + " has an id that CALM Hub uses for its own lens. Reserved ids: " + RESERVED_LENS_IDS);
        }
        manifest.route(lens.route()).ifPresentOrElse(route -> {
            if (!"GET".equals(route.method()) && !route.sendsHubData()) {
                problems.add(where + " must name a GET route, or a route with hubData, but route '" + route.id() + "' is "
                        + route.method());
            }
            for (String param : pathParams(route.path())) {
                if (!DESIGNER_TAB_PARAMS.contains(param)) {
                    problems.add(where + " route '" + route.id() + "' has {" + param + "} in its path, which the UI cannot fill. "
                            + "It fills only " + DESIGNER_TAB_PARAMS + ". Put a view parameter in the query");
                }
            }
        }, () -> problems.add(where + " names route '" + lens.route() + "', which is not declared"));
        lens.params().forEach((name, param) -> {
            String at = where + " param '" + name + "'";
            if (RESERVED_LENS_PARAMS.contains(name)) {
                problems.add(at + " is reserved by CALM Hub. Reserved names: " + RESERVED_LENS_PARAMS);
            }
            if (param.pattern() != null) {
                try {
                    Pattern pattern = Pattern.compile(param.pattern());
                    if (param.defaultValue() != null && !pattern.matcher(param.defaultValue()).matches()) {
                        problems.add(at + " default does not match its pattern");
                    }
                } catch (java.util.regex.PatternSyntaxException e) {
                    problems.add(at + " pattern is not a valid regular expression");
                }
            } else if (param.defaultValue() != null && !param.values().contains(param.defaultValue())) {
                problems.add(at + " default is not one of its values");
            }
        });
    }

    private static ExtensionManifest withNotations(ExtensionManifest manifest, Function<String, InputStream> siblings,
                                                   List<String> problems) {
        List<ExtensionManifest.DiagramLens> lenses = manifest.contributes().diagramLens();
        if (lenses == null) {
            return manifest;
        }
        List<ExtensionManifest.DiagramLens> loaded = new ArrayList<>();
        for (ExtensionManifest.DiagramLens lens : lenses) {
            String where = "diagram-lens '" + lens.id() + "' notation " + lens.notation();
            byte[] text;
            try (InputStream in = siblings.apply(lens.notation())) {
                text = in == null ? null : in.readAllBytes();
            } catch (IOException e) {
                throw new UncheckedIOException("Cannot read " + where, e);
            }
            if (text == null) {
                problems.add(where + " is not in the extension folder");
                loaded.add(lens);
                continue;
            }
            Map<String, Object> notation;
            try {
                notation = new JsonObject(new String(text, StandardCharsets.UTF_8)).getMap();
            } catch (DecodeException | ClassCastException e) {
                problems.add(where + " is not a JSON object");
                loaded.add(lens);
                continue;
            }
            NOTATIONS.check(notation).forEach(problem -> problems.add(where + problem));
            loaded.add(lens.withNotationContent(notation));
        }
        return new ExtensionManifest(manifest.id(), manifest.version(), manifest.hubApi(), manifest.name(),
                manifest.description(), manifest.provider(), manifest.logo(), manifest.routes(), manifest.commands(),
                manifest.contributes().withDiagramLens(loaded), manifest.menuRoute(),
                manifest.inspectorWidth());
    }

    /** Reads and checks each logo file, so that the registry serves only images that passed {@link ImageAsset#read}. */
    private static ExtensionManifest withLogo(ExtensionManifest manifest, Function<String, InputStream> siblings,
                                              List<String> problems) {
        ExtensionManifest.Logo logo = manifest.logo();
        if (logo == null) {
            return manifest;
        }
        return manifest.withLogo(logo.withImages(logoImage(ExtensionManifest.Logo.LIGHT, logo.light(), siblings, problems),
                logoImage(ExtensionManifest.Logo.DARK, logo.dark(), siblings, problems)));
    }

    private static ImageAsset logoImage(String variant, String file, Function<String, InputStream> siblings,
                                        List<String> problems) {
        if (file == null) {
            return null;
        }
        String where = "logo " + variant + " " + file;
        try (InputStream in = siblings.apply(file)) {
            if (in == null) {
                problems.add(where + " is not in the extension folder");
                return null;
            }
            return ImageAsset.read(file, in);
        } catch (IllegalArgumentException e) {
            problems.add(where + " " + e.getMessage());
            return null;
        } catch (IOException e) {
            throw new UncheckedIOException("Cannot read " + where, e);
        }
    }

    private static InputStream openFile(Path file) {
        if (!Files.isRegularFile(file)) {
            return null;
        }
        try {
            return Files.newInputStream(file);
        } catch (IOException e) {
            throw new UncheckedIOException("Cannot read " + file, e);
        }
    }

    /**
     * The UI fills a designer tab path only from the resource it shows, so it hides a tab whose path needs
     * another parameter. Hub still loads the manifest, because the route can serve other contributions.
     */
    private static void warnUnfillableTabs(ExtensionManifest manifest, String source) {
        for (ExtensionManifest.RouteContribution tab : manifest.contributes().byRoutePoint().getOrDefault("designer-tab", List.of())) {
            manifest.route(tab.route()).ifPresent(route -> pathParams(route.path()).stream()
                    .filter(param -> !DESIGNER_TAB_PARAMS.contains(param))
                    .forEach(param -> LOG.warn("Extension manifest {}: the UI hides designer-tab '{}', because it cannot fill "
                            + "{{}} in the path of route '{}'. It fills only {}", source, tab.id(), param, route.id(),
                            DESIGNER_TAB_PARAMS)));
        }
    }

    public static String toolName(String extensionId, String commandName) {
        return "ext_" + extensionId + "_" + commandName;
    }

    static List<String> pathParams(String path) {
        List<String> params = new ArrayList<>();
        Matcher matcher = PATH_PARAM.matcher(path);
        while (matcher.find()) {
            params.add(matcher.group(1));
        }
        return params;
    }

    private Validator validator(int hubApi) {
        return validators.computeIfAbsent(hubApi, version -> {
            String schema = readResource(ExtensionManifestLoader.class.getClassLoader(), SCHEMA_PATH.formatted(version));
            if (schema == null) {
                throw new IllegalStateException("No extension manifest schema for hubApi " + version);
            }
            JsonObject json = new JsonObject(schema);
            return Validator.create(JsonSchema.of(json), new JsonSchemaOptions()
                    .setDraft(Draft.DRAFT202012)
                    .setBaseUri(json.getString("$id"))
                    .setOutputFormat(OutputFormat.Basic));
        });
    }

    /**
     * vertx-json-schema also reports each failure at every level above it, with generic messages. Drop
     * those, so that an author sees "/routes/0/readonly: ..." and not "/routes: Property "routes" does
     * not match schema".
     */
    static List<String> schemaErrors(OutputUnit result) {
        if (Boolean.TRUE.equals(result.getValid())) {
            return List.of();
        }
        List<OutputUnit> units = result.getErrors() == null || result.getErrors().isEmpty() ? List.of(result) : result.getErrors();
        List<String[]> errors = units.stream()
                .map(unit -> new String[]{location(unit), unit.getError()})
                .filter(error -> !GENERIC_SCHEMA_ERROR.matcher(String.valueOf(error[1])).matches())
                .toList();
        Set<String> kept = new LinkedHashSet<>();
        for (String[] error : errors) {
            // A property that fails its own schema, or holds a failure, is also reported as an additional property.
            boolean spurious = ADDITIONAL_PROPERTY.matcher(String.valueOf(error[1])).matches()
                    && errors.stream().anyMatch(other -> isBelow(other[0], error[0])
                    || (other[0].equals(error[0]) && !ADDITIONAL_PROPERTY.matcher(String.valueOf(other[1])).matches()));
            if (!spurious) {
                kept.add(error[0] + ": " + error[1]);
            }
        }
        return kept.isEmpty() ? List.of("/: does not match the manifest schema") : List.copyOf(kept);
    }

    private static String location(OutputUnit unit) {
        String location = unit.getInstanceLocation() == null ? "" : unit.getInstanceLocation();
        location = location.startsWith("#") ? location.substring(1) : location;
        return location.isEmpty() ? "/" : location;
    }

    private static boolean isBelow(String location, String parent) {
        return parent.equals("/") ? !location.equals("/") : location.startsWith(parent + "/");
    }

    private static String readResource(ClassLoader classLoader, String name) {
        byte[] bytes = readResourceBytes(classLoader, name);
        return bytes == null ? null : new String(bytes, StandardCharsets.UTF_8);
    }

    private static byte[] readResourceBytes(ClassLoader classLoader, String name) {
        try (InputStream in = classLoader.getResourceAsStream(name)) {
            return in == null ? null : in.readAllBytes();
        } catch (IOException e) {
            throw new UncheckedIOException("Cannot read classpath resource " + name, e);
        }
    }

    private static IllegalStateException invalid(String source, List<String> problems) {
        return new IllegalStateException("Invalid extension manifest " + source + ": " + String.join("; ", problems));
    }
}
