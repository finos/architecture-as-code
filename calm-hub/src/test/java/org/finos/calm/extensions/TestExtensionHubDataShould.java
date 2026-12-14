package org.finos.calm.extensions;

import io.quarkus.security.identity.SecurityIdentity;
import io.vertx.core.json.JsonObject;
import jakarta.json.Json;
import org.eclipse.microprofile.config.Config;
import org.finos.calm.domain.NumericResourceId;
import org.finos.calm.domain.ResourceIds;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.ResourceType;
import org.finos.calm.domain.conventions.ConventionType;
import org.finos.calm.domain.conventions.ResolvedConventionDefault;
import org.finos.calm.domain.exception.ArchitectureNotFoundException;
import org.finos.calm.domain.exception.MappingNotFoundException;
import org.finos.calm.domain.exception.NamespaceNotFoundException;
import org.finos.calm.domain.exception.StandardNotFoundException;
import org.finos.calm.domain.interfaces.NamespaceInterfaceSummary;
import org.finos.calm.domain.namespaces.NamespaceResourceSummary;
import org.finos.calm.store.util.StampedFamily;
import org.finos.calm.domain.extensions.ExtensionManifest.Route;
import org.finos.calm.security.CalmHubPermissionChecker;
import org.finos.calm.services.ConventionService;
import org.finos.calm.services.ResourceIdResolver;
import org.finos.calm.store.ArchitectureStore;
import org.finos.calm.store.InterfaceStore;
import org.finos.calm.store.PatternStore;
import org.finos.calm.store.ResourceMetadataStore;
import org.finos.calm.store.StandardStore;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.StringReader;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.containsInAnyOrder;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class TestExtensionHubDataShould {

    private static final Map<String, String> PATH = Map.of("namespace", "finos", "resourceType", "architectures", "resourceId", "7");
    private static final Route ALL = new Route("lens", "POST", "/lens/{namespace}/{resourceType}/{resourceId}", "read", true,
            List.of("document", "detailed-architectures", "c4-mapping"));
    private static final Route DOCUMENT = new Route("lens", "POST", "/lens/{namespace}/{resourceType}/{resourceId}", "read", true,
            List.of("document"));

    private final ArchitectureStore architectures = mock(ArchitectureStore.class);
    private final PatternStore patterns = mock(PatternStore.class);
    private final StandardStore standards = mock(StandardStore.class);
    private final InterfaceStore interfaces = mock(InterfaceStore.class);
    private final ResourceMetadataStore metadata = mock(ResourceMetadataStore.class);
    private final ConventionService conventions = mock(ConventionService.class);
    private final CalmHubPermissionChecker permissions = mock(CalmHubPermissionChecker.class);
    private final ResourceIdResolver resourceIdResolver = mock(ResourceIdResolver.class);
    private final SecurityIdentity alice = mock(SecurityIdentity.class);
    private ExtensionHubData hubData;

    @BeforeEach
    void setup() throws Exception {
        hubData = new ExtensionHubData(architectures, patterns, standards, interfaces, metadata, conventions, permissions,
                resourceIdResolver, "https://hub.example.com");
        when(resourceIdResolver.forStorage(anyString(), any(), any()))
                .thenAnswer(call -> new NumericResourceId(ResourceIds.parseNumeric(call.getArgument(0))));
        when(resourceIdResolver.forName(anyString(), any(), anyString(), any(), any()))
                .thenThrow(new MappingNotFoundException());
        when(architectures.getArchitectureForVersion(anyString(), any(), anyString()))
                .thenThrow(new ArchitectureNotFoundException());
        when(conventions.resolveDefault(any(), any())).thenReturn(Optional.empty());
    }

    @Test
    void send_the_document_and_the_detailed_architectures_on_this_hub_in_the_same_namespace_only() throws Exception {
        stored(7, "1.0.0", """
                {"nodes": [
                  {"unique-id": "a", "details": {"detailed-architecture": "https://hub.example.com/calm/namespaces/finos/architectures/8/versions/1.0.0"}},
                  {"unique-id": "b", "details": {"detailed-architecture": "/calm/namespaces/finos/architectures/shop-api/versions/2.0.0"}},
                  {"unique-id": "c", "details": {"detailed-architecture": "https://hub.example.com/calm/namespaces/secret/architectures/9/versions/1.0.0"}},
                  {"unique-id": "d", "details": {"detailed-architecture": "https://evil.example.com/calm/namespaces/finos/architectures/8/versions/1.0.0"}}
                ]}""");
        stored(8, "1.0.0", "{\"nodes\": [{\"unique-id\": \"a1\"}]}");
        stored(12, "2.0.0", "{\"nodes\": [{\"unique-id\": \"b1\"}]}");
        stored(9, "1.0.0", "{\"nodes\": [{\"unique-id\": \"secret\"}]}");
        doReturn(new NumericResourceId(12)).when(resourceIdResolver)
                .forName("finos", ResourceType.ARCHITECTURE, "shop-api", null, null);

        JsonObject body = body(ALL, "version=1.0.0");

        assertThat(body.getJsonObject("document").getJsonArray("nodes").size(), is(4));
        assertThat(body.getJsonObject("linked").fieldNames(), containsInAnyOrder(
                "https://hub.example.com/calm/namespaces/finos/architectures/8/versions/1.0.0",
                "/calm/namespaces/finos/architectures/shop-api/versions/2.0.0"));
        assertThat(body.getValue("conventions"), nullValue());
    }

    @Test
    void send_the_convention_default_with_each_hub_convention_that_it_extends_that_the_caller_can_read() throws Exception {
        stored(7, "1.0.0", "{\"nodes\": []}");
        when(conventions.resolveDefault("finos", ConventionType.C4_MAPPING)).thenReturn(Optional.of(new ResolvedConventionDefault(
                "c4-mapping", "finos", 3, "1.0.0", false,
                json("{\"unique-id\": \"team\", \"extends\": \"/api/calm/namespaces/org/conventions/c4-mapping/1/versions/1.0.0\"}"))));
        when(permissions.canRead(alice, "org")).thenReturn(true);
        when(conventions.getConventionForVersion(eq("org"), eq(ConventionType.C4_MAPPING),
                eq(new NumericResourceId(1)), eq("1.0.0"))).thenReturn(
                "{\"unique-id\": \"org\", \"extends\": \"/api/calm/namespaces/secret/conventions/c4-mapping/2/versions/1.0.0\"}");
        when(conventions.getConventionForVersion(eq("secret"), eq(ConventionType.C4_MAPPING),
                eq(new NumericResourceId(2)), eq("1.0.0"))).thenReturn("{\"unique-id\": \"secret\"}");

        JsonObject body = body(ALL, "version=1.0.0");

        JsonObject mapping = body.getJsonObject("conventions").getJsonObject("c4-mapping");
        assertThat(mapping.getInteger("conventionId"), is(3));
        assertThat(mapping.getJsonObject("convention").getString("unique-id"), is("team"));
        // The caller cannot read the namespace secret, so Hub stops the chain there.
        assertThat(body.getJsonObject("linked").fieldNames(), containsInAnyOrder(
                "/api/calm/namespaces/org/conventions/c4-mapping/1/versions/1.0.0"));
    }

    @Test
    void refuse_a_request_with_no_version_or_for_a_version_that_does_not_exist() {
        assertThat(assertThrows(ExtensionProxyException.class, () -> body(ALL, "level=context")).status(), is(400));
        assertThat(assertThrows(ExtensionProxyException.class, () -> body(ALL, "version=..%2F")).status(), is(400));
        assertThat(assertThrows(ExtensionProxyException.class, () -> body(ALL, "version=2.0.0")).status(), is(404));
        assertThat(assertThrows(ExtensionProxyException.class, () -> body(ALL, "version=%zz")).status(), is(400));
        assertThat(assertThrows(ExtensionProxyException.class, () -> body(ALL, "a%zz=1&version=1.0.0")).status(), is(400));
    }

    @Test
    void send_the_document_of_a_pattern_and_refuse_another_resource_type() throws Exception {
        doReturn("{\"unique-id\": \"p\"}").when(patterns).getPatternForVersion("finos",
                new NumericResourceId(4), "1.0.0");
        Map<String, String> pattern = Map.of("namespace", "finos", "resourceType", "patterns", "resourceId", "4");
        Map<String, String> flow = Map.of("namespace", "finos", "resourceType", "flows", "resourceId", "4");

        assertThat(body(DOCUMENT, pattern, "version=1.0.0").getJsonObject("document").getString("unique-id"), is("p"));
        assertThat(assertThrows(ExtensionProxyException.class, () -> body(DOCUMENT, flow, "version=1.0.0")).status(), is(400));
        assertThat(assertThrows(ExtensionProxyException.class, () -> body(DOCUMENT, PATH, null)).status(), is(400));
    }

    @Test
    void answer_not_found_for_a_document_that_is_not_a_json_object() throws Exception {
        stored(7, "1.0.0", "[1, 2]");

        assertThat(assertThrows(ExtensionProxyException.class, () -> body(ALL, "version=1.0.0")).status(), is(404));
    }

    @Test
    void send_no_detailed_architectures_when_the_nodes_are_not_a_list() throws Exception {
        stored(7, "1.0.0", "{\"nodes\": {\"a\": {}}}");

        assertThat(body(ALL, "version=1.0.0").getValue("linked"), nullValue());
    }

    @Test
    void send_at_most_fifty_detailed_architectures_and_skip_nodes_with_no_valid_link() throws Exception {
        StringBuilder nodes = new StringBuilder("{\"unique-id\": \"plain\"}, ")
                .append("{\"unique-id\": \"bad\", \"details\": {\"detailed-architecture\": \"https://hub example.com/x\"}}");
        for (int id = 100; id < 100 + ExtensionHubData.MAX_DETAILED_ARCHITECTURES + 1; id++) {
            nodes.append(", {\"unique-id\": \"n").append(id).append("\", \"details\": {\"detailed-architecture\": ")
                    .append("\"/calm/namespaces/finos/architectures/").append(id).append("/versions/1.0.0\"}}");
            stored(id, "1.0.0", "{}");
        }
        stored(7, "1.0.0", "{\"nodes\": [" + nodes + "]}");

        JsonObject linked = body(ALL, "version=1.0.0").getJsonObject("linked");

        assertThat(linked.size(), is(ExtensionHubData.MAX_DETAILED_ARCHITECTURES));
        assertThat(linked.containsKey("/calm/namespaces/finos/architectures/150/versions/1.0.0"), is(false));
    }

    @Test
    void send_the_convention_default_alone_when_its_extends_chain_cannot_be_followed() throws Exception {
        stored(7, "1.0.0", "{\"nodes\": []}");
        when(permissions.canRead(any(), any())).thenReturn(true);
        when(conventions.getConventionForVersion(eq("missing"), eq(ConventionType.C4_MAPPING),
                eq(new NumericResourceId(1)), eq("1.0.0"))).thenThrow(new RuntimeException("not found"));
        for (String link : List.of(
                "https://other.example.com/calm/namespaces/org/conventions/c4-mapping/1/versions/1.0.0",
                "/calm/namespaces/org/conventions/other-type/1/versions/1.0.0",
                "/calm/namespaces/missing/conventions/c4-mapping/1/versions/1.0.0")) {
            when(conventions.resolveDefault("finos", ConventionType.C4_MAPPING)).thenReturn(Optional.of(new ResolvedConventionDefault(
                    "c4-mapping", "finos", 3, "1.0.0", false, json("{\"unique-id\": \"team\", \"extends\": \"" + link + "\"}"))));

            JsonObject body = body(ALL, "version=1.0.0");

            assertThat(link, body.getJsonObject("conventions").getJsonObject("c4-mapping").getInteger("conventionId"), is(3));
            assertThat(link, body.getValue("linked"), nullValue());
        }
    }

    @Test
    void follow_an_extends_chain_to_its_end_and_send_no_convention_when_the_default_does_not_load() throws Exception {
        stored(7, "1.0.0", "{\"nodes\": []}");
        when(permissions.canRead(alice, "org")).thenReturn(true);
        when(conventions.resolveDefault("finos", ConventionType.C4_MAPPING)).thenReturn(Optional.of(new ResolvedConventionDefault(
                "c4-mapping", "finos", 3, "1.0.0", false,
                json("{\"unique-id\": \"team\", \"extends\": \"/calm/namespaces/org/conventions/c4-mapping/1/versions/1.0.0\"}"))));
        when(conventions.getConventionForVersion(eq("org"), eq(ConventionType.C4_MAPPING),
                eq(new NumericResourceId(1)), eq("1.0.0"))).thenReturn("{\"unique-id\": \"org\"}");

        assertThat(body(ALL, "version=1.0.0").getJsonObject("linked").fieldNames(), containsInAnyOrder(
                "/calm/namespaces/org/conventions/c4-mapping/1/versions/1.0.0"));

        when(conventions.resolveDefault("finos", ConventionType.C4_MAPPING)).thenThrow(new RuntimeException("store down"));
        assertThat(body(ALL, "version=1.0.0").getValue("conventions"), nullValue());
    }

    @Test
    void send_the_latest_visible_version_of_each_pattern_of_the_namespace_and_each_parent_that_the_caller_can_read() throws Exception {
        Route route = new Route("rules", "POST", "/rules/{namespace}", "read", true, List.of("patterns", "standards"));
        when(resourceIdResolver.forSummary(anyString(), any()))
                .thenAnswer(call -> new NumericResourceId(ResourceIds.parseNumeric(call.getArgument(0))));
        when(permissions.canRead(alice, "finos")).thenReturn(true);
        when(patterns.getPatternsForNamespace("finos.team")).thenReturn(List.of(
                new NamespaceResourceSummary("Web", "Three tiers", 1, 3),
                new NamespaceResourceSummary("Old", null, 2, 1)));
        when(patterns.getPatternsForNamespace("finos")).thenReturn(List.of(new NamespaceResourceSummary("Base", null, 3, 1)));
        when(metadata.archivedDocumentIds(StampedFamily.PATTERN, null, "finos.team")).thenReturn(Set.of("2"));
        when(patterns.getPatternVersions("finos.team", new NumericResourceId(1))).thenReturn(List.of("1.0.0", "2.0.0", "3.0.0-SNAPSHOT"));
        when(metadata.hiddenVersions(StampedFamily.PATTERN, null, "finos.team", new NumericResourceId(1))).thenReturn(Set.of("2.0.0"));
        when(patterns.getPatternForVersion("finos.team", new NumericResourceId(1), "1.0.0")).thenReturn("{\"nodes\": []}");
        when(patterns.getPatternVersions("finos", new NumericResourceId(3))).thenReturn(List.of("1.0.0"));
        when(patterns.getPatternForVersion("finos", new NumericResourceId(3), "1.0.0")).thenReturn("{\"base\": true}");
        when(standards.getStandardsForNamespace("finos")).thenReturn(List.of(new NamespaceResourceSummary("Shared", null, 8, 1)));
        when(standards.getStandardVersions("finos", new NumericResourceId(8))).thenReturn(List.of("1.0.0"));
        when(standards.getStandardForVersion("finos", new NumericResourceId(8), "1.0.0")).thenReturn("{}");

        JsonObject body = body(route, Map.of("namespace", "finos.team"), null);

        assertThat(body.getJsonArray("patterns").encode(), is(new io.vertx.core.json.JsonArray()
                .add(new JsonObject().put("namespace", "finos.team").put("id", "1").put("name", "Web")
                        .put("description", "Three tiers").put("version", "1.0.0").put("document", new JsonObject().put("nodes", new io.vertx.core.json.JsonArray())))
                .add(new JsonObject().put("namespace", "finos").put("id", "3").put("name", "Base").put("version", "1.0.0")
                        .put("document", new JsonObject().put("base", true))).encode()));
        assertThat(body.getJsonArray("standards").getJsonObject(0).getString("name"), is("Shared"));
        assertThat(body.getValue("document"), nullValue());

        // The same parent, when the caller cannot read it, gives nothing.
        when(permissions.canRead(alice, "finos")).thenReturn(false);
        JsonObject denied = body(route, Map.of("namespace", "finos.team"), null);
        assertThat(denied.getJsonArray("patterns").size(), is(1));
        assertThat(denied.getJsonArray("standards").size(), is(0));
    }

    @Test
    void send_at_most_fifty_interfaces_and_mark_the_list_cut_only_when_a_visible_one_is_left_out() throws Exception {
        Route route = new Route("rules", "POST", "/rules/{namespace}", "read", true, List.of("interfaces"));
        when(resourceIdResolver.forSummary(anyString(), any()))
                .thenAnswer(call -> new NumericResourceId(ResourceIds.parseNumeric(call.getArgument(0))));
        when(permissions.canRead(alice, "finos")).thenReturn(true);
        when(interfaces.getInterfacesForNamespace("finos.team")).thenReturn(interfaces(1, 50));
        when(interfaces.getInterfaceVersions(any(), any(ResourceId.class))).thenReturn(List.of("1.0.0"));
        when(interfaces.getInterfaceForVersion(any(), any(ResourceId.class), eq("1.0.0"))).thenReturn("{}");

        JsonObject exactly = body(route, Map.of("namespace", "finos.team"), null);
        assertThat(exactly.getJsonArray("interfaces").size(), is(ExtensionHubData.MAX_NAMESPACE_ITEMS));
        assertThat(exactly.getValue("truncated"), nullValue());

        // One more in the parent: the 50 of the child hide it, and the extension must know.
        when(interfaces.getInterfacesForNamespace("finos")).thenReturn(interfaces(51, 51));
        JsonObject cut = body(route, Map.of("namespace", "finos.team"), null);
        assertThat(cut.getJsonArray("interfaces").size(), is(ExtensionHubData.MAX_NAMESPACE_ITEMS));
        assertThat(cut.getJsonArray("truncated").encode(), is("[\"interfaces\"]"));

        // An archived parent item is not visible, so leaving it out cuts nothing.
        when(metadata.archivedDocumentIds(StampedFamily.INTERFACE, null, "finos")).thenReturn(Set.of("51"));
        assertThat(body(route, Map.of("namespace", "finos.team"), null).getValue("truncated"), nullValue());
    }

    private static List<NamespaceInterfaceSummary> interfaces(int from, int to) {
        return java.util.stream.IntStream.rangeClosed(from, to).mapToObj(i -> new NamespaceInterfaceSummary("I" + i, null, i)).toList();
    }

    @Test
    void stop_the_lists_before_the_body_passes_the_byte_limit_and_mark_each_list_cut() throws Exception {
        Route route = new Route("rules", "POST", "/rules/{namespace}", "read", true, List.of("patterns", "standards"));
        when(resourceIdResolver.forSummary(anyString(), any()))
                .thenAnswer(call -> new NumericResourceId(ResourceIds.parseNumeric(call.getArgument(0))));
        when(patterns.getPatternsForNamespace("finos")).thenReturn(List.of(new NamespaceResourceSummary("P1", null, 1, 1),
                new NamespaceResourceSummary("P2", null, 2, 1), new NamespaceResourceSummary("P3", null, 3, 1)));
        when(patterns.getPatternVersions(eq("finos"), any(ResourceId.class))).thenReturn(List.of("1.0.0"));
        String large = "{\"text\":\"" + "x".repeat(1000) + "\"}";
        when(patterns.getPatternForVersion(eq("finos"), any(ResourceId.class), eq("1.0.0"))).thenReturn(large);
        when(standards.getStandardsForNamespace("finos")).thenReturn(List.of(new NamespaceResourceSummary("S1", null, 4, 1)));
        when(standards.getStandardVersions("finos", new NumericResourceId(4))).thenReturn(List.of("1.0.0"));
        when(standards.getStandardForVersion("finos", new NumericResourceId(4), "1.0.0")).thenReturn(large);
        // Room for two patterns of about 1.1 KB each, not for a third pattern or the standard.
        int maxBytes = 2600;

        byte[] encoded = hubData.body(alice, route, Map.of("namespace", "finos"), null, maxBytes);
        JsonObject body = new JsonObject(new String(encoded, StandardCharsets.UTF_8));

        assertThat(encoded.length <= maxBytes, is(true));
        assertThat(body.getJsonArray("patterns").size(), is(2));
        assertThat(body.getJsonArray("standards").size(), is(0));
        assertThat(body.getJsonArray("truncated").encode(), is("[\"patterns\",\"standards\"]"));
    }

    @Test
    void fail_the_call_when_a_store_fails_rather_than_send_an_empty_list() throws Exception {
        Route route = new Route("rules", "POST", "/rules/{namespace}", "read", true, List.of("standards"));
        when(resourceIdResolver.forSummary(anyString(), any()))
                .thenAnswer(call -> new NumericResourceId(ResourceIds.parseNumeric(call.getArgument(0))));
        when(standards.getStandardsForNamespace("finos")).thenThrow(new IllegalStateException("Mongo timeout"));

        ExtensionProxyException list = assertThrows(ExtensionProxyException.class,
                () -> body(route, Map.of("namespace", "finos"), null));
        assertThat(list.status(), is(503));

        org.mockito.Mockito.reset(standards);
        when(standards.getStandardsForNamespace("finos")).thenReturn(List.of(new NamespaceResourceSummary("S1", null, 4, 1)));
        when(standards.getStandardVersions("finos", new NumericResourceId(4))).thenThrow(new IllegalStateException("Mongo timeout"));
        assertThat(assertThrows(ExtensionProxyException.class, () -> body(route, Map.of("namespace", "finos"), null)).status(),
                is(503));
    }

    @Test
    void leave_out_an_item_that_hub_cannot_read_and_a_namespace_that_hub_cannot_list() throws Exception {
        Route route = new Route("rules", "POST", "/rules/{namespace}", "read", true, List.of("standards"));
        when(resourceIdResolver.forSummary(anyString(), any()))
                .thenAnswer(call -> new NumericResourceId(ResourceIds.parseNumeric(call.getArgument(0))));
        when(permissions.canRead(alice, "finos")).thenReturn(true);
        when(standards.getStandardsForNamespace("finos.team")).thenReturn(List.of(
                new NamespaceResourceSummary("Broken", null, 1, 1), new NamespaceResourceSummary("Empty", null, 2, 0),
                new NamespaceResourceSummary("Text", null, 3, 1)));
        when(standards.getStandardVersions("finos.team", new NumericResourceId(1))).thenThrow(new StandardNotFoundException());
        when(standards.getStandardVersions("finos.team", new NumericResourceId(2))).thenReturn(List.of());
        when(standards.getStandardVersions("finos.team", new NumericResourceId(3))).thenReturn(List.of("1.0.0"));
        when(standards.getStandardForVersion("finos.team", new NumericResourceId(3), "1.0.0")).thenReturn("[1]");
        when(standards.getStandardsForNamespace("finos")).thenThrow(new NamespaceNotFoundException());

        assertThat(body(route, Map.of("namespace", "finos.team"), null).getJsonArray("standards").size(), is(0));
    }

    @Test
    void take_the_hub_base_url_from_the_configuration() {
        Config config = mock(Config.class);
        when(config.getOptionalValue("calm.hub.base-url", String.class)).thenReturn(Optional.of("https://calm.example.com"));
        Config none = mock(Config.class);
        when(none.getOptionalValue("calm.hub.base-url", String.class)).thenReturn(Optional.empty());

        ExtensionHubData configured = new ExtensionHubData(architectures, patterns, standards, interfaces, metadata, conventions, permissions, config, resourceIdResolver);
        ExtensionHubData local = new ExtensionHubData(architectures, patterns, standards, interfaces, metadata, conventions, permissions, none, resourceIdResolver);

        assertThat(configured.hubPath("https://calm.example.com/calm/x"), is(Optional.of("/calm/x")));
        assertThat(configured.hubPath("http://localhost:8080/calm/x").stream().toList(), empty());
        assertThat(local.hubPath("http://localhost:8080/calm/x"), is(Optional.of("/calm/x")));
    }

    private JsonObject body(Route route, String query) {
        return body(route, PATH, query);
    }

    private JsonObject body(Route route, Map<String, String> path, String query) {
        return new JsonObject(new String(hubData.body(alice, route, path, query, 1 << 20), StandardCharsets.UTF_8));
    }

    private void stored(int id, String version, String json) throws Exception {
        doReturn(json).when(architectures).getArchitectureForVersion("finos",
                new NumericResourceId(id), version);
    }

    private static jakarta.json.JsonObject json(String text) {
        return Json.createReader(new StringReader(text)).readObject();
    }
}
