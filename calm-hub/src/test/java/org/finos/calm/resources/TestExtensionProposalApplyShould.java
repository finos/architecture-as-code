package org.finos.calm.resources;

import io.quarkus.test.InjectMock;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;
import io.quarkus.test.security.TestSecurity;
import io.vertx.core.json.JsonArray;
import io.vertx.core.json.JsonObject;
import jakarta.ws.rs.core.Response;
import org.finos.calm.domain.NumericResourceId;
import org.finos.calm.domain.ResourceMapping;
import org.finos.calm.domain.ResourceType;
import org.finos.calm.domain.UserAccess;
import org.finos.calm.domain.audit.AuditLogEntry;
import org.finos.calm.domain.exception.MappingNotFoundException;
import org.finos.calm.domain.metadata.ItemMetadata;
import org.finos.calm.security.AuditService;
import org.finos.calm.services.ArchitectureSchemaValidator;
import org.finos.calm.services.MappingControllerService;
import org.finos.calm.store.ResourceMappingStore;
import org.finos.calm.store.ResourceMetadataStore;
import org.finos.calm.store.UserAccessStore;
import org.finos.calm.store.util.ProposalWrites;
import org.finos.calm.store.util.StampedFamily;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.mockito.ArgumentCaptor;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.Stream;

import static io.restassured.RestAssured.given;
import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.is;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** A chat proposal that Hub applies as a snapshot version, without a review (#4108). */
@QuarkusTest
@TestProfile(TestExtensionProposalApplyShould.ApplyProfile.class)
class TestExtensionProposalApplyShould {

    public static class ApplyProfile extends TestExtensionProxyResourceShould.ProxyProfile {
        @Override
        public Map<String, String> getConfigOverrides() {
            Map<String, String> overrides = new HashMap<>(super.getConfigOverrides());
            overrides.put("calm.extensions.\"proxy-test\".apply-proposals", "snapshot");
            overrides.put("calm.extensions.\"proxy-test\".max-response-bytes", "1024");
            overrides.put("calm.namespaces.personal.enabled", "true");
            return overrides;
        }
    }

    private static final String APPLY = "/api/calm/extensions/proxy-test/proposals/apply";
    private static final String VALID = "{\"$schema\":\"https://calm.finos.org/release/1.2/meta/calm.json\","
            + "\"nodes\":[{\"unique-id\":\"new\"}],\"relationships\":[]}";
    private static final String NOT_VALID = "{\"$schema\":\"https://calm.finos.org/release/1.2/meta/calm.json\","
            + "\"nodes\":\"none\"}";
    private static final NumericResourceId SEVEN = new NumericResourceId(7);
    private static final MappingControllerService.Details DETAILS =
            new MappingControllerService.Details("Payments", "Takes card payments");

    @InjectMock
    UserAccessStore mockUserAccessStore;

    @InjectMock
    MappingControllerService mockMappingService;

    @InjectMock
    ResourceMappingStore mockMappingStore;

    @InjectMock
    ResourceMetadataStore mockMetadataStore;

    @InjectMock
    AuditService mockAuditService;

    @InjectMock
    ArchitectureSchemaValidator mockValidator;

    @BeforeEach
    void setup() throws Exception {
        when(mockValidator.validate(any())).thenAnswer(call -> call.<JsonObject>getArgument(0).getValue("nodes") instanceof JsonArray
                ? new ArchitectureSchemaValidator.Result(List.of(), 0)
                : new ArchitectureSchemaValidator.Result(List.of(new ArchitectureSchemaValidator.SchemaError("/nodes", "must be an array")), 0));
        when(mockUserAccessStore.getGrantsForUser("alice"))
                .thenReturn(List.of(new UserAccess("alice", UserAccess.Permission.write, "demo"),
                        new UserAccess("alice", UserAccess.Permission.read, "finos")));
        when(mockMappingStore.getMappingByNumericId("demo", ResourceType.ARCHITECTURE, 7))
                .thenReturn(new ResourceMapping.ResourceMappingBuilder().setNamespace("demo").setCustomId("payments")
                        .setResourceType(ResourceType.ARCHITECTURE).setNumericId(7).build());
        when(mockMappingService.getResourceJson(eq("demo"), eq(ResourceType.ARCHITECTURE), eq(SEVEN), anyString()))
                .thenReturn("{\"nodes\":[{\"unique-id\":\"old\"}]}");
        when(mockMappingService.architectureDetails("demo", 7)).thenReturn(DETAILS);
    }

    private static String apply(String target, String document, String conversation) {
        return "{\"conversation\":\"" + conversation + "\",\"proposal\":{\"label\":\"Add a service\","
                + "\"resourceType\":\"architectures\",\"target\":" + target + ",\"document\":" + document + "}}";
    }

    private static String target(String namespace, String id, String baseVersion) {
        return "{\"namespace\":\"" + namespace + "\",\"id\":\"" + id + "\",\"baseVersion\":\"" + baseVersion + "\"}";
    }

    private void versions(String... versions) throws Exception {
        when(mockMappingService.getVersions("demo", ResourceType.ARCHITECTURE, SEVEN)).thenReturn(List.of(versions));
    }

    private void savedBy(String version, String conversation) {
        savedBy(version, "proxy-test", conversation);
    }

    private void savedBy(String version, String extension, String conversation) {
        when(mockMetadataStore.getVersionMetadata(StampedFamily.ARCHITECTURE, null, "demo", SEVEN, version))
                .thenReturn(new ItemMetadata(null, Map.of(), null, null, null,
                        Map.of("extension", extension, "conversation", conversation, "applied", true)));
    }

    private static String undo(String target, String conversation) {
        return apply(target, VALID, conversation).replaceFirst("^\\{", "{\"undo\":true,");
    }

    private AtomicReference<ProposalWrites.Proposal> recordWrite(AtomicReference<String> version) throws Exception {
        AtomicReference<ProposalWrites.Proposal> during = new AtomicReference<>();
        when(mockMappingService.addArchitectureVersion(eq("demo"), eq(7), anyString(), any(), eq(DETAILS), anyBoolean()))
                .thenAnswer(call -> {
                    during.set(ProposalWrites.current());
                    version.set(call.<CalmDocumentParser.VersionSpec>getArgument(3).version());
                    return Response.status(201).build();
                });
        return during;
    }

    @Test
    @TestSecurity(user = "alice")
    void save_the_first_change_as_the_next_minor_snapshot_with_the_title_of_the_architecture() throws Exception {
        versions("1.0.0");
        AtomicReference<String> version = new AtomicReference<>();
        AtomicReference<ProposalWrites.Proposal> during = recordWrite(version);

        given().contentType("application/json").body(apply(target("demo", "7", "1.0.0"), VALID, "c1"))
                .when().post(APPLY)
                .then().statusCode(200)
                .body("version", is("1.1.0-SNAPSHOT"))
                .body("base", is("1.0.0"))
                .body("before.nodes[0].'unique-id'", is("old"));

        assertThat(version.get(), is("1.1.0-SNAPSHOT"));
        assertThat(during.get(), equalTo(new ProposalWrites.Proposal("proxy-test", false, "c1")));
        assertThat(during.get().asMap(), equalTo(Map.of("extension", "proxy-test", "targetChanged", false,
                "conversation", "c1", "applied", true)));
        ArgumentCaptor<AuditLogEntry> audit = ArgumentCaptor.forClass(AuditLogEntry.class);
        verify(mockAuditService).record(audit.capture());
        assertThat(audit.getValue().getActor(), is("alice"));
        assertThat(audit.getValue().getVersion(), is("1.1.0-SNAPSHOT"));
    }

    static Stream<Arguments> versionRules() {
        return Stream.of(
                // A later change of the same conversation shares the snapshot that it saved, and saves over it.
                Arguments.of(List.of("1.0.0", "1.1.0-SNAPSHOT"), "1.1.0-SNAPSHOT", "c1", "1.1.0-SNAPSHOT"),
                // A change from the release never saves over a snapshot, also one of this conversation: that
                // snapshot can hold changes that the release does not have.
                Arguments.of(List.of("1.0.0", "1.1.0-SNAPSHOT"), "1.0.0", "c1", "1.2.0-SNAPSHOT"),
                // A snapshot of another conversation, or a release, is never saved over.
                Arguments.of(List.of("1.0.0", "1.1.0-SNAPSHOT", "1.2.0"), "1.0.0", "c2", "1.3.0-SNAPSHOT"),
                // A snapshot that another conversation saved gets a new snapshot, not a change to it.
                Arguments.of(List.of("1.0.0", "1.1.0-SNAPSHOT"), "1.1.0-SNAPSHOT", "c2", "1.2.0-SNAPSHOT"));
    }

    @ParameterizedTest
    @MethodSource("versionRules")
    @TestSecurity(user = "alice")
    void follow_the_version_rules(List<String> stored, String base, String conversation, String expected) throws Exception {
        versions(stored.toArray(String[]::new));
        savedBy("1.1.0-SNAPSHOT", "c1");
        AtomicReference<String> version = new AtomicReference<>();
        recordWrite(version);

        given().contentType("application/json").body(apply(target("demo", "7", base), VALID, conversation))
                .when().post(APPLY)
                .then().statusCode(200).body("version", is(expected));

        assertThat(version.get(), is(expected));
        // Only a snapshot of the conversation is saved over. Any other write must make a new version.
        verify(mockMappingService).addArchitectureVersion(eq("demo"), eq(7), anyString(), any(), eq(DETAILS),
                eq(!expected.equals(base)));
    }

    @Test
    @TestSecurity(user = "alice")
    void not_save_over_a_snapshot_that_another_extension_saved_for_a_conversation_with_the_same_id() throws Exception {
        versions("1.0.0", "1.1.0-SNAPSHOT");
        savedBy("1.1.0-SNAPSHOT", "other-extension", "c1");
        AtomicReference<String> version = new AtomicReference<>();
        recordWrite(version);

        given().contentType("application/json").body(apply(target("demo", "7", "1.1.0-SNAPSHOT"), VALID, "c1"))
                .when().post(APPLY)
                .then().statusCode(200).body("version", is("1.2.0-SNAPSHOT"));
    }

    @Test
    @TestSecurity(user = "alice")
    void choose_again_when_another_write_takes_the_snapshot_first() throws Exception {
        when(mockMappingService.getVersions("demo", ResourceType.ARCHITECTURE, SEVEN))
                .thenReturn(List.of("1.0.0"), List.of("1.0.0", "1.1.0-SNAPSHOT"));
        when(mockMappingService.addArchitectureVersion(eq("demo"), eq(7), anyString(), any(), eq(DETAILS), eq(true)))
                .thenReturn(Response.status(409).build(), Response.status(201).build());

        given().contentType("application/json").body(apply(target("demo", "7", "1.0.0"), VALID, "c1"))
                .when().post(APPLY)
                .then().statusCode(200).body("version", is("1.2.0-SNAPSHOT"));
    }

    @Test
    @TestSecurity(user = "alice")
    void undo_only_over_a_snapshot_that_the_conversation_saved_and_nothing_wrote_since() throws Exception {
        versions("1.0.0", "1.1.0-SNAPSHOT");
        AtomicReference<String> version = new AtomicReference<>();
        recordWrite(version);

        // Another write cleared the proposal of the snapshot, so Undo would save over that write.
        given().contentType("application/json").body(undo(target("demo", "7", "1.1.0-SNAPSHOT"), "c1"))
                .when().post(APPLY)
                .then().statusCode(409).body("error", containsString("cannot be undone"));
        verify(mockMappingService, never()).addArchitectureVersion(anyString(), any(Integer.class), anyString(), any(),
                any(), anyBoolean());

        savedBy("1.1.0-SNAPSHOT", "c1");
        given().contentType("application/json").body(undo(target("demo", "7", "1.1.0-SNAPSHOT"), "c1"))
                .when().post(APPLY)
                .then().statusCode(200).body("version", is("1.1.0-SNAPSHOT"));
        assertThat(version.get(), is("1.1.0-SNAPSHOT"));
    }

    @Test
    @TestSecurity(user = "alice")
    void undo_puts_back_a_document_that_a_change_could_not_send() throws Exception {
        versions("1.0.0", "1.1.0-SNAPSHOT");
        savedBy("1.1.0-SNAPSHOT", "c1");
        AtomicReference<String> version = new AtomicReference<>();
        recordWrite(version);
        // The base before the change: larger than the extension may send, and not valid CALM.
        String before = "{\"nodes\":\"none\",\"description\":\"" + "x".repeat(40_000) + "\"}";
        String target = target("demo", "7", "1.1.0-SNAPSHOT");

        given().contentType("application/json").body(apply(target, before, "c1"))
                .when().post(APPLY).then().statusCode(413);
        given().contentType("application/json").body(apply(target, NOT_VALID, "c1"))
                .when().post(APPLY).then().statusCode(422);
        verify(mockMappingService, never()).addArchitectureVersion(anyString(), any(Integer.class), anyString(), any(),
                any(), anyBoolean());

        given().contentType("application/json").body(apply(target, before, "c1").replaceFirst("^\\{", "{\"undo\":true,"))
                .when().post(APPLY)
                .then().statusCode(200).body("version", is("1.1.0-SNAPSHOT"));
        assertThat(version.get(), is("1.1.0-SNAPSHOT"));
    }

    @Test
    @TestSecurity(user = "alice")
    void save_on_the_number_that_a_name_has() throws Exception {
        when(mockMappingStore.getMapping("demo", ResourceType.ARCHITECTURE, "payments"))
                .thenReturn(new ResourceMapping.ResourceMappingBuilder().setNamespace("demo").setCustomId("payments")
                        .setResourceType(ResourceType.ARCHITECTURE).setNumericId(7).build());
        versions("1.0.0");
        AtomicReference<String> version = new AtomicReference<>();
        recordWrite(version);

        given().contentType("application/json").body(apply(target("demo", "payments", "1.0.0"), VALID, "c1"))
                .when().post(APPLY)
                .then().statusCode(200).body("version", is("1.1.0-SNAPSHOT"));
        assertThat(version.get(), is("1.1.0-SNAPSHOT"));
    }

    @Test
    @TestSecurity(user = "alice")
    void refuse_a_change_that_it_cannot_apply_and_write_nothing() throws Exception {
        versions("1.0.0");
        given().contentType("application/json").body(apply("{\"namespace\":\"demo\"}", VALID, "c1"))
                .when().post(APPLY).then().statusCode(409).body("error", containsString("review it"));
        given().contentType("application/json").body(apply(target("finos", "7", "1.0.0"), VALID, "c1"))
                .when().post(APPLY).then().statusCode(403).body("error", is("You cannot write to finos"));
        given().contentType("application/json").body(apply(target("demo", "7", "1.0.0"), NOT_VALID, "c1"))
                .when().post(APPLY).then().statusCode(422).body("valid", is(false));
        given().contentType("application/json").body(apply(target("demo", "7", "2.0.0"), VALID, "c1"))
                .when().post(APPLY).then().statusCode(409).body("error", containsString("no version 2.0.0"));
        given().contentType("application/json").body(apply(target("demo", "7", "1.0.0"), VALID, "not a conversation"))
                .when().post(APPLY).then().statusCode(400);
        given().contentType("application/json").body("{\"proposal\":{}}")
                .when().post(APPLY).then().statusCode(400);
        given().contentType("application/json").body(apply(target("demo", "7", "1.0.0"), VALID, "c1")
                        .replaceFirst("^\\{", "{\"undo\":\"yes\","))
                .when().post(APPLY).then().statusCode(400);

        verify(mockMappingService, never()).createOrAddVersion(anyString(), any(), anyString(), anyString(), any(), any());
        verify(mockMappingService, never()).addArchitectureVersion(anyString(), any(Integer.class), anyString(), any(), any(),
                anyBoolean());
    }

    @Test
    @TestSecurity(user = "alice")
    void not_return_the_document_of_a_namespace_that_the_caller_can_write_but_not_read() throws Exception {
        // Write on the personal namespace root reaches users.bob, but does not give read there.
        when(mockUserAccessStore.getGrantsForUser("alice"))
                .thenReturn(List.of(new UserAccess("alice", UserAccess.Permission.write, "users")));
        when(mockMappingService.getVersions("users.bob", ResourceType.ARCHITECTURE, SEVEN)).thenReturn(List.of("1.0.0"));
        when(mockMappingService.getResourceJson("users.bob", ResourceType.ARCHITECTURE, SEVEN, "1.0.0")).thenReturn(VALID);
        when(mockMappingService.architectureDetails("users.bob", 7)).thenReturn(DETAILS);
        when(mockMappingService.addArchitectureVersion(eq("users.bob"), eq(7), anyString(), any(), any(), anyBoolean()))
                .thenReturn(Response.status(201).build());

        String unreadable = target("users.bob", "7", "1.0.0");
        for (String body : List.of(apply(unreadable, VALID, "c1"), undo(unreadable, "c1"))) {
            given().contentType("application/json").body(body)
                    .when().post(APPLY).then().statusCode(403).body("error", is("You cannot read users.bob"));
        }

        verify(mockMappingService, never()).addArchitectureVersion(anyString(), any(Integer.class), anyString(), any(), any(),
                anyBoolean());
    }

    @Test
    @TestSecurity(user = "alice")
    void pass_on_a_refused_write() throws Exception {
        versions("1.0.0");
        when(mockMappingService.addArchitectureVersion(anyString(), any(Integer.class), anyString(), any(), any(), anyBoolean()))
                .thenReturn(Response.status(409).entity("Version already exists").build());

        given().contentType("application/json").body(apply(target("demo", "7", "1.0.0"), VALID, "c1"))
                .when().post(APPLY).then().statusCode(409).body("error", is("Version already exists"));
    }
}
