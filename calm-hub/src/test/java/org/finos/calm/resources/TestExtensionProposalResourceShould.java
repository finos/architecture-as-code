package org.finos.calm.resources;

import io.quarkus.test.InjectMock;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;
import io.quarkus.test.security.TestSecurity;
import jakarta.ws.rs.core.Response;
import org.finos.calm.domain.ResourceType;
import org.finos.calm.domain.UserAccess;
import org.finos.calm.domain.ResourceMapping;
import org.finos.calm.domain.exception.MappingNotFoundException;
import org.finos.calm.domain.exception.NamespaceNotFoundException;
import io.vertx.core.json.JsonArray;
import io.vertx.core.json.JsonObject;
import org.finos.calm.services.ArchitectureSchemaValidator;
import org.finos.calm.services.MappingControllerService;
import org.finos.calm.store.ResourceMappingStore;
import org.finos.calm.store.UserAccessStore;
import org.finos.calm.store.util.ProposalWrites;
import org.finos.calm.domain.audit.AuditAction;
import org.finos.calm.domain.audit.AuditEntityType;
import org.finos.calm.domain.audit.AuditLogEntry;
import org.finos.calm.domain.audit.AuditOutcome;
import org.finos.calm.security.AuditService;
import org.mockito.ArgumentCaptor;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.net.URISyntaxException;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;

import static io.restassured.RestAssured.given;
import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.is;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@QuarkusTest
@TestProfile(TestExtensionProxyResourceShould.ProxyProfile.class)
class TestExtensionProposalResourceShould {

    private static final String BASE = "/api/calm/extensions/proxy-test/proposals/";
    private static final String VALID = "{\"$schema\":\"https://calm.finos.org/release/1.2/meta/calm.json\","
            + "\"$id\":\"https://other.example.com/x\",\"nodes\":[],\"relationships\":[]}";
    private static final String NOT_VALID = "{\"$schema\":\"https://calm.finos.org/release/1.2/meta/calm.json\","
            + "\"nodes\":\"none\"}";

    @InjectMock
    UserAccessStore mockUserAccessStore;

    @InjectMock
    MappingControllerService mockMappingService;

    @InjectMock
    ResourceMappingStore mockMappingStore;

    @InjectMock
    AuditService mockAuditService;

    // Test resources replace the bundled releases with a fixture that accepts any document.
    @InjectMock
    ArchitectureSchemaValidator mockValidator;

    @BeforeEach
    void setup() {
        when(mockValidator.validate(any())).thenAnswer(call -> call.<JsonObject>getArgument(0).getValue("nodes") instanceof JsonArray
                ? new ArchitectureSchemaValidator.Result(List.of(), 0)
                : new ArchitectureSchemaValidator.Result(List.of(new ArchitectureSchemaValidator.SchemaError("/nodes", "must be an array")), 3));
        when(mockUserAccessStore.getGrantsForUser("alice"))
                .thenReturn(List.of(new UserAccess("alice", UserAccess.Permission.write, "users.alice"),
                        new UserAccess("alice", UserAccess.Permission.read, "finos")));
    }

    private static String proposal(String document) {
        return "{\"label\":\"Imported\",\"resourceType\":\"architectures\",\"document\":" + document + "}";
    }

    private static String save(String namespace, String name, String version, String document, String proposedTarget) {
        return "{\"namespace\":\"" + namespace + "\",\"name\":\"" + name + "\",\"version\":\"" + version
                + "\",\"title\":\"Payments\",\"description\":\"From the import\",\"document\":" + document
                + ",\"proposedTarget\":" + proposedTarget + "}";
    }

    @Test
    @TestSecurity(user = "alice")
    void report_whether_a_proposed_document_matches_its_calm_schema() {
        given().contentType("application/json").body(proposal(VALID))
                .when().post(BASE + "check")
                .then().statusCode(200).body("valid", is(true)).body("errors.size()", is(0));

        given().contentType("application/json").body(proposal(NOT_VALID))
                .when().post(BASE + "check")
                .then().statusCode(200).body("valid", is(false)).body("errors[0].location", equalTo("/nodes"));

        given().contentType("application/json").body(proposal(NOT_VALID))
                .when().post(BASE + "check")
                .then().body("moreErrors", is(3));
    }

    @Test
    @TestSecurity(user = "alice")
    void refuse_a_check_that_is_not_a_proposal_or_names_no_extension() {
        String longBase = "{\"label\":\"x\",\"resourceType\":\"architectures\",\"document\":{},"
                + "\"target\":{\"namespace\":\"finos\",\"id\":\"p\",\"baseVersion\":\"" + "1".repeat(1600) + "x\"}}";
        for (String body : new String[]{"{\"label\":\"x\"}", "not json", "[]", "{} {}", longBase}) {
            given().contentType("application/json").body(body)
                    .when().post(BASE + "check").then().statusCode(400);
        }
        given().contentType("application/json").body(proposal(VALID))
                .when().post("/api/calm/extensions/nope/proposals/check").then().statusCode(404);
    }

    @Test
    @TestSecurity(user = "alice")
    void refuse_a_save_to_a_namespace_that_the_caller_cannot_write_before_it_writes() throws Exception {
        given().contentType("application/json").body(save("finos", "payments", "1.0.0", VALID, "null"))
                .when().post(BASE + "save")
                .then().statusCode(403);

        ArgumentCaptor<AuditLogEntry> audit = ArgumentCaptor.forClass(AuditLogEntry.class);
        verify(mockAuditService).record(audit.capture());
        assertThat(audit.getValue().getOutcome(), is(AuditOutcome.DENIED));
        assertThat(audit.getValue().getNamespace(), is("finos"));
        assertThat(audit.getValue().getEntityId(), is("payments"));
        verify(mockMappingService, never()).createOrAddVersion(anyString(), any(), anyString(), anyString(), any(), any());
    }

    @Test
    @TestSecurity(user = "alice")
    void refuse_a_document_that_fails_the_schema_check() throws Exception {
        given().contentType("application/json").body(save("users.alice", "payments", "1.0.0", NOT_VALID, "null"))
                .when().post(BASE + "save")
                .then().statusCode(422).body("valid", is(false));

        verify(mockMappingService, never()).createOrAddVersion(anyString(), any(), anyString(), anyString(), any(), any());
    }

    @Test
    @TestSecurity(user = "alice")
    void save_with_the_callers_grant_and_record_the_extension_and_a_changed_target() throws Exception {
        AtomicReference<ProposalWrites.Proposal> during = new AtomicReference<>();
        AtomicReference<String> stored = new AtomicReference<>();
        when(mockMappingService.createOrAddVersion(eq("users.alice"), eq(ResourceType.ARCHITECTURE), eq("payments"),
                anyString(), any(), eq(new MappingControllerService.Details("Payments", "From the import"))))
                .thenAnswer(call -> {
                    during.set(ProposalWrites.current());
                    stored.set(call.getArgument(3));
                    return Response.status(201).build();
                });

        given().contentType("application/json")
                .body(save("users.alice", "payments", "1.0.0-SNAPSHOT", VALID, "{\"namespace\":\"finos\",\"id\":\"7\"}"))
                .when().post(BASE + "save")
                .then().statusCode(201);

        assertThat(during.get(), equalTo(new ProposalWrites.Proposal("proxy-test", true)));
        ArgumentCaptor<AuditLogEntry> audit = ArgumentCaptor.forClass(AuditLogEntry.class);
        verify(mockAuditService).record(audit.capture());
        assertThat(audit.getValue().getActor(), is("alice"));
        assertThat(audit.getValue().getEntityType(), is(AuditEntityType.ARCHITECTURE));
        assertThat(audit.getValue().getAction(), is(AuditAction.CREATE));
        assertThat(audit.getValue().getVersion(), is("1.0.0-SNAPSHOT"));
        assertThat(stored.get().contains("$id"), is(false));
        assertThat(ProposalWrites.current(), is((ProposalWrites.Proposal) null));
    }

    @Test
    @TestSecurity(user = "alice")
    void keep_the_target_unchanged_when_the_user_saves_where_the_extension_proposed() throws Exception {
        AtomicReference<ProposalWrites.Proposal> during = new AtomicReference<>();
        when(mockMappingService.createOrAddVersion(anyString(), any(), anyString(), anyString(), any(), any()))
                .thenAnswer(call -> {
                    during.set(ProposalWrites.current());
                    return Response.status(201).build();
                });

        given().contentType("application/json")
                .body(save("users.alice", "payments", "1.0.0", VALID, "{\"namespace\":\"users.alice\"}"))
                .when().post(BASE + "save")
                .then().statusCode(201);

        assertThat(during.get().targetChanged(), is(false));
    }

    @Test
    @TestSecurity(user = "alice")
    void save_a_new_version_of_an_architecture_that_has_no_name_on_its_number() throws Exception {
        when(mockMappingStore.getMappingByNumericId("users.alice", ResourceType.ARCHITECTURE, 7))
                .thenThrow(new MappingNotFoundException());
        AtomicReference<ProposalWrites.Proposal> during = new AtomicReference<>();
        when(mockMappingService.addArchitectureVersion(eq("users.alice"), eq(7), anyString(), any(), any()))
                .thenAnswer(call -> {
                    during.set(ProposalWrites.current());
                    return Response.status(201).build();
                });

        given().contentType("application/json")
                .body(save("users.alice", "7", "1.1.0-SNAPSHOT", VALID, "{\"namespace\":\"users.alice\",\"id\":\"7\"}"))
                .when().post(BASE + "save")
                .then().statusCode(201);

        assertThat(during.get(), equalTo(new ProposalWrites.Proposal("proxy-test", false)));
        verify(mockMappingService, never()).createOrAddVersion(anyString(), any(), anyString(), anyString(), any(), any());
    }

    @Test
    @TestSecurity(user = "alice")
    void refuse_a_save_request_that_is_not_valid() {
        String[] requests = {
                "{}",
                save("bad namespace", "payments", "1.0.0", VALID, "null"),
                save("users.alice", "-x", "1.0.0", VALID, "null"),
                save("users.alice", "payments", "one", VALID, "null"),
                save("users.alice", "payments", "1".repeat(1600) + "x", VALID, "null"),
                save("users.alice", "payments", "1.0.0", "[]", "null"),
                save("users.alice", "payments", "1.0.0", VALID, "\"finos\""),
                save("users.alice", "payments", "1.0.0", VALID, "null").replace("\"title\":\"Payments\"", "\"title\":\" \""),
                save("users.alice", "payments", "1.0.0", VALID, "null").replace("From the import", "x".repeat(2001)),
                save("users.alice", "payments", "1.0.0", VALID, "null").replace("{\"namespace\"", "{\"extra\":1,\"namespace\""),
                "not json",
        };
        for (String request : requests) {
            given().contentType("application/json").body(request)
                    .when().post(BASE + "save").then().statusCode(400);
        }
    }

    @Test
    @TestSecurity(user = "alice")
    void refuse_to_apply_a_proposal_of_an_extension_that_the_operator_did_not_allow() {
        given().contentType("application/json").body("{\"conversation\":\"c1\",\"proposal\":" + proposal(VALID) + "}")
                .when().post(BASE + "apply")
                .then().statusCode(403).body("error", is("The operator has not let this extension apply changes"));
        given().contentType("application/json").body("{}")
                .when().post("/api/calm/extensions/nope/proposals/apply").then().statusCode(404);
    }

    @Test
    @TestSecurity(user = "alice")
    void refuse_a_save_for_an_extension_that_does_not_exist() {
        given().contentType("application/json").body(save("users.alice", "payments", "1.0.0", VALID, "null"))
                .when().post("/api/calm/extensions/nope/proposals/save").then().statusCode(404);
    }

    @Test
    @TestSecurity(user = "alice")
    void save_a_new_version_of_an_architecture_named_by_its_number_on_its_name() throws Exception {
        when(mockMappingStore.getMappingByNumericId("users.alice", ResourceType.ARCHITECTURE, 7))
                .thenReturn(new ResourceMapping.ResourceMappingBuilder().setNamespace("users.alice").setCustomId("payments")
                        .setResourceType(ResourceType.ARCHITECTURE).setNumericId(7).build());
        AtomicReference<ProposalWrites.Proposal> during = new AtomicReference<>();
        when(mockMappingService.createOrAddVersion(eq("users.alice"), eq(ResourceType.ARCHITECTURE), eq("payments"),
                anyString(), any(), any()))
                .thenAnswer(call -> {
                    during.set(ProposalWrites.current());
                    return Response.status(201).build();
                });

        given().contentType("application/json")
                .body(save("users.alice", "7", "1.1.0", VALID, "{\"namespace\":\"users.alice\",\"id\":\"7\"}"))
                .when().post(BASE + "save")
                .then().statusCode(201);

        assertThat(during.get(), equalTo(new ProposalWrites.Proposal("proxy-test", false)));
    }

    @Test
    @TestSecurity(user = "alice")
    void refuse_a_number_in_a_namespace_that_does_not_exist() throws Exception {
        when(mockMappingStore.getMappingByNumericId("users.alice", ResourceType.ARCHITECTURE, 7))
                .thenThrow(new NamespaceNotFoundException());

        given().contentType("application/json").body(save("users.alice", "7", "1.1.0", VALID, "null"))
                .when().post(BASE + "save")
                .then().statusCode(404);
    }

    @Test
    @TestSecurity(user = "alice")
    void answer_500_when_the_write_fails() throws Exception {
        when(mockMappingService.createOrAddVersion(anyString(), any(), anyString(), anyString(), any(), any()))
                .thenThrow(new URISyntaxException("x", "bad"));

        given().contentType("application/json").body(save("users.alice", "payments", "1.0.0", VALID, "null"))
                .when().post(BASE + "save")
                .then().statusCode(500);
    }

    @Test
    @TestSecurity(user = "alice")
    void refuse_a_proposal_larger_than_the_extension_can_send() {
        // The test extension has the default max-response-bytes, 1 MiB.
        String nodes = "[" + "0,".repeat(600_000) + "0]";
        String document = "{\"$schema\":\"https://calm.finos.org/release/1.2/meta/calm.json\",\"nodes\":" + nodes + "}";

        given().contentType("application/json").body(proposal(document))
                .when().post(BASE + "check").then().statusCode(413);
        given().contentType("application/json").body(save("users.alice", "payments", "1.0.0", document, "null"))
                .when().post(BASE + "save").then().statusCode(413);
        verify(mockValidator, never()).validate(any());
    }
}
