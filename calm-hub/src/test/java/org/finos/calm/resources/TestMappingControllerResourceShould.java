package org.finos.calm.resources;

import io.quarkus.test.InjectMock;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import org.finos.calm.domain.*;
import org.finos.calm.domain.audit.AuditAction;
import org.finos.calm.domain.audit.AuditLogEntry;
import org.finos.calm.domain.controls.ControlConfigDetail;
import org.finos.calm.domain.controls.ControlDetail;
import org.finos.calm.domain.controls.CreateControlConfiguration;
import org.finos.calm.domain.controls.CreateControlRequirement;
import org.finos.calm.domain.exception.*;
import org.finos.calm.domain.flow.CreateFlowRequest;
import org.finos.calm.domain.interfaces.CreateInterfaceRequest;
import org.finos.calm.domain.pattern.CreatePatternRequest;
import org.finos.calm.domain.standards.CreateStandardRequest;
import org.finos.calm.domain.timeline.CreateTimelineRequest;
import org.finos.calm.domain.timeline.Timeline;
import org.finos.calm.store.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.finos.calm.domain.metadata.ArchiveStatus;
import org.finos.calm.domain.metadata.ItemMetadata;
import org.finos.calm.domain.metadata.MetadataPatch;
import org.finos.calm.domain.metadata.MetadataState;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.mockito.junit.jupiter.MockitoExtension;

import org.finos.calm.security.AuditService;
import org.finos.calm.security.CalmHubPermissionChecker;
import org.finos.calm.security.UserAccessValidator;

import java.util.Collections;
import java.util.List;
import org.finos.calm.domain.WriteStamps;
import org.finos.calm.store.ResourceMetadataStore;
import org.finos.calm.store.WriteStampStore;
import org.finos.calm.store.util.StampedFamily;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import static io.restassured.RestAssured.given;
import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.isNull;
import static org.hamcrest.Matchers.containsString;

/**
 * Unit tests for {@link MappingControllerResource}.
 * No calm.hub.base-url is set, so the resource uses its default of {@code http://localhost:8080};
 * every POST body therefore carries a "$id" matching that canonical URL.
 */
@TestSecurity(authorizationEnabled = false)
@QuarkusTest
@ExtendWith(MockitoExtension.class)
public class TestMappingControllerResourceShould {

    @InjectMock ResourceMappingStore mockMappingStore;
    @InjectMock WriteStampStore mockWriteStamps;
    @InjectMock ResourceMetadataStore mockResourceMetadata;
    @InjectMock PatternStore mockPatternStore;
    @InjectMock ArchitectureStore mockArchitectureStore;
    @InjectMock FlowStore mockFlowStore;
    @InjectMock StandardStore mockStandardStore;
    @InjectMock InterfaceStore mockInterfaceStore;
    @InjectMock TimelineStore mockTimelineStore;
    @InjectMock DomainStore mockDomainStore;
    @InjectMock ControlStore mockControlStore;
    @InjectMock CalmHubPermissionChecker mockPermissionChecker;
    @InjectMock AuditService mockAuditService;
    @InjectMock UserAccessValidator mockUserAccessValidator;

    @org.junit.jupiter.api.BeforeEach
    void allowWritesByDefault() {
        when(mockPermissionChecker.canWrite(any(), any())).thenReturn(true);
        when(mockPermissionChecker.canWriteByDomain(any(), any())).thenReturn(true);
        when(mockUserAccessValidator.getReadableDomains(any())).thenReturn(Optional.empty());
        // A real reader gives no stamps rather than null.
        when(mockWriteStamps.getVersionStamps(any(), any(), any(), any(ResourceId.class), any())).thenReturn(WriteStamps.NONE);
        when(mockWriteStamps.getCachedVersionStamps(any(), any(), any(), any(ResourceId.class), any())).thenReturn(WriteStamps.NONE);
    }

    /** Builds a document whose {@code $id} matches the versioned canonical URL for the resource, including a title. */
    private static String versionedDoc(String namespace, String type, String name, String version) {
        return "{\"$id\":\"http://localhost:8080/calm/namespaces/"
                + namespace + "/" + type + "/" + name + "/versions/" + version + "\","
                + "\"title\":\"Test Resource\"}";
    }

    // A CALM flow has a name and no title.
    private static String flowDoc(String name, String version) {
        return "{\"$id\":\"http://localhost:8080/calm/namespaces/finos/flows/" + name + "/versions/" + version + "\","
                + "\"unique-id\":\"" + name + "\",\"name\":\"My Flow\",\"description\":\"A flow\",\"transitions\":[]}";
    }

    @Test
    void reject_create_names_that_are_not_custom_ids() {
        given().contentType("application/json").body(versionedDoc("finos", "architectures", "42", "1.0.0"))
                .post("/calm/namespaces/finos/architectures/42/versions/1.0.0")
                .then().statusCode(400);
        given().contentType("application/json").body(versionedDoc("finos", "architectures", "my_arch", "1.0.0"))
                .post("/calm/namespaces/finos/architectures/my_arch/versions/1.0.0")
                .then().statusCode(400);
        verifyNoInteractions(mockArchitectureStore);
    }

    // --- POST create new ---

    @Test
    void return_201_when_creating_a_new_pattern_resource() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "api-gateway")).thenThrow(new MappingNotFoundException());
        when(mockMappingStore.createMapping(eq("finos"), eq("api-gateway"), eq(ResourceType.PATTERN), eq(0)))
                .thenReturn(new ResourceMapping.ResourceMappingBuilder()
                        .setNamespace("finos").setCustomId("api-gateway")
                        .setResourceType(ResourceType.PATTERN).setNumericId(0).build());
        Pattern pattern = new Pattern.PatternBuilder()
                .setNamespace("finos").setId(1).setVersion("1.0.0").setPattern("{}").build();
        when(mockPatternStore.createPatternForNamespace(any(CreatePatternRequest.class), eq("finos"), eq("1.0.0"))).thenReturn(pattern);

        given().header("Content-Type", "application/json").body(versionedDoc("finos", "patterns", "api-gateway", "1.0.0")).when()
                .post("/calm")
                .then().statusCode(201)
                .header("Location", containsString("/calm/namespaces/finos/patterns/api-gateway/versions/1.0.0"));

        verify(mockMappingStore).updateMappingNumericId("finos", ResourceType.PATTERN, "api-gateway", 1);
    }

    @Test
    void return_201_when_creating_a_new_architecture_resource() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.ARCHITECTURE, "my-arch")).thenThrow(new MappingNotFoundException());
        when(mockMappingStore.createMapping(eq("finos"), eq("my-arch"), eq(ResourceType.ARCHITECTURE), eq(0)))
                .thenReturn(new ResourceMapping.ResourceMappingBuilder()
                        .setNamespace("finos").setCustomId("my-arch")
                        .setResourceType(ResourceType.ARCHITECTURE).setNumericId(0).build());
        Architecture arch = new Architecture.ArchitectureBuilder()
                .setNamespace("finos").setId(2).setVersion("1.0.0").setArchitecture("{}").build();
        when(mockArchitectureStore.createArchitectureForNamespace(any(Architecture.class))).thenReturn(arch);

        given().header("Content-Type", "application/json").body(versionedDoc("finos", "architectures", "my-arch", "1.0.0")).when()
                .post("/calm")
                .then().statusCode(201)
                .header("Location", containsString("/calm/namespaces/finos/architectures/my-arch/versions/1.0.0"));

        verify(mockMappingStore).updateMappingNumericId("finos", ResourceType.ARCHITECTURE, "my-arch", 2);
    }

    @Test
    void return_201_when_creating_a_new_flow_resource() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.FLOW, "my-flow")).thenThrow(new MappingNotFoundException());
        when(mockMappingStore.createMapping(eq("finos"), eq("my-flow"), eq(ResourceType.FLOW), eq(0)))
                .thenReturn(new ResourceMapping.ResourceMappingBuilder()
                        .setNamespace("finos").setCustomId("my-flow")
                        .setResourceType(ResourceType.FLOW).setNumericId(0).build());
        Flow flow = new Flow.FlowBuilder()
                .setNamespace("finos").setId(5).setVersion("1.0.0").setFlow("{}").build();
        when(mockFlowStore.createFlowForNamespace(any(CreateFlowRequest.class), eq("finos"), eq("1.0.0"))).thenReturn(flow);

        given().header("Content-Type", "application/json").body(versionedDoc("finos", "flows", "my-flow", "1.0.0")).when()
                .post("/calm")
                .then().statusCode(201)
                .header("Location", containsString("/calm/namespaces/finos/flows/my-flow/versions/1.0.0"));

        verify(mockMappingStore).updateMappingNumericId("finos", ResourceType.FLOW, "my-flow", 5);
    }

    @Test
    void return_201_when_creating_a_new_standard_resource() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.STANDARD, "my-standard")).thenThrow(new MappingNotFoundException());
        when(mockMappingStore.createMapping(eq("finos"), eq("my-standard"), eq(ResourceType.STANDARD), eq(0)))
                .thenReturn(new ResourceMapping.ResourceMappingBuilder()
                        .setNamespace("finos").setCustomId("my-standard")
                        .setResourceType(ResourceType.STANDARD).setNumericId(0).build());
        Standard standard = new Standard("", "", "{}", 3, "1.0.0");
        standard.setNamespace("finos");
        when(mockStandardStore.createStandardForNamespace(any(CreateStandardRequest.class), eq("finos"), eq("1.0.0"))).thenReturn(standard);

        given().header("Content-Type", "application/json").body(versionedDoc("finos", "standards", "my-standard", "1.0.0")).when()
                .post("/calm")
                .then().statusCode(201)
                .header("Location", containsString("/calm/namespaces/finos/standards/my-standard/versions/1.0.0"));

        verify(mockMappingStore).updateMappingNumericId("finos", ResourceType.STANDARD, "my-standard", 3);
    }

    @Test
    void return_201_when_creating_a_new_interface_resource() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.INTERFACE, "my-interface")).thenThrow(new MappingNotFoundException());
        when(mockMappingStore.createMapping(eq("finos"), eq("my-interface"), eq(ResourceType.INTERFACE), eq(0)))
                .thenReturn(new ResourceMapping.ResourceMappingBuilder()
                        .setNamespace("finos").setCustomId("my-interface")
                        .setResourceType(ResourceType.INTERFACE).setNumericId(0).build());
        CalmInterface iface = new CalmInterface("", "", "{}", 4, "1.0.0");
        iface.setNamespace("finos");
        when(mockInterfaceStore.createInterfaceForNamespace(any(CreateInterfaceRequest.class), eq("finos"), eq("1.0.0"))).thenReturn(iface);

        given().header("Content-Type", "application/json").body(versionedDoc("finos", "interfaces", "my-interface", "1.0.0")).when()
                .post("/calm")
                .then().statusCode(201)
                .header("Location", containsString("/calm/namespaces/finos/interfaces/my-interface/versions/1.0.0"));

        verify(mockMappingStore).updateMappingNumericId("finos", ResourceType.INTERFACE, "my-interface", 4);
    }

    @Test
    void return_400_when_type_is_invalid_in_document_id() {
        given().header("Content-Type", "application/json")
                .body("{\"$id\":\"http://localhost:8080/calm/namespaces/finos/bananas/api-gateway/versions/1.0.0\"}").when()
                .post("/calm")
                .then().statusCode(400).body(containsString("Unsupported resource type"));
    }

    @Test
    void return_400_when_name_is_reserved_word_versions() {
        given().header("Content-Type", "application/json").body(versionedDoc("finos", "patterns", "versions", "1.0.0")).when()
                .post("/calm/namespaces/finos/patterns/versions/versions/1.0.0")
                .then().statusCode(400).body(containsString("reserved"));
    }

    @Test
    void return_400_when_name_format_is_invalid() {
        given().header("Content-Type", "application/json").body("{}").when()
                .post("/calm/namespaces/finos/patterns/INVALID_ID/versions/1.0.0")
                .then().statusCode(400);
    }

    @Test
    void return_404_when_namespace_not_found_on_create() throws Exception {
        when(mockMappingStore.getMapping("invalid", ResourceType.PATTERN, "test-resource")).thenThrow(new NamespaceNotFoundException());

        given().header("Content-Type", "application/json").body(versionedDoc("invalid", "patterns", "test-resource", "1.0.0")).when()
                .post("/calm")
                .then().statusCode(404);
    }

    @Test
    void return_409_when_duplicate_name_on_create() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "dup-id")).thenThrow(new MappingNotFoundException());
        when(mockMappingStore.createMapping(eq("finos"), eq("dup-id"), eq(ResourceType.PATTERN), eq(0)))
                .thenThrow(new DuplicateMappingException());

        given().header("Content-Type", "application/json").body(versionedDoc("finos", "patterns", "dup-id", "1.0.0")).when()
                .post("/calm")
                .then().statusCode(409).body(containsString("already exists"));
    }

    @Test
    void rollback_mapping_when_store_creation_fails() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "fail-create")).thenThrow(new MappingNotFoundException());
        when(mockMappingStore.createMapping(eq("finos"), eq("fail-create"), eq(ResourceType.PATTERN), eq(0)))
                .thenReturn(new ResourceMapping.ResourceMappingBuilder()
                        .setNamespace("finos").setCustomId("fail-create")
                        .setResourceType(ResourceType.PATTERN).setNumericId(0).build());
        when(mockPatternStore.createPatternForNamespace(any(CreatePatternRequest.class), eq("finos"), eq("1.0.0")))
                .thenThrow(new RuntimeException("Store failure"));

        given().header("Content-Type", "application/json").body(versionedDoc("finos", "patterns", "fail-create", "1.0.0")).when()
                .post("/calm")
                .then().statusCode(400);

        verify(mockMappingStore).deleteMapping("finos", ResourceType.PATTERN, "fail-create");
    }

    @Test
    void rollback_mapping_even_when_rollback_itself_fails() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "rollback-me")).thenThrow(new MappingNotFoundException());
        when(mockMappingStore.createMapping(eq("finos"), eq("rollback-me"), eq(ResourceType.PATTERN), eq(0)))
                .thenReturn(new ResourceMapping.ResourceMappingBuilder()
                        .setNamespace("finos").setCustomId("rollback-me")
                        .setResourceType(ResourceType.PATTERN).setNumericId(0).build());
        when(mockPatternStore.createPatternForNamespace(any(CreatePatternRequest.class), eq("finos"), eq("1.0.0")))
                .thenThrow(new RuntimeException("store failure"));
        doThrow(new RuntimeException("rollback failed")).when(mockMappingStore).deleteMapping("finos", ResourceType.PATTERN, "rollback-me");

        given().header("Content-Type", "application/json").body(versionedDoc("finos", "patterns", "rollback-me", "1.0.0")).when()
                .post("/calm")
                .then().statusCode(400);

        verify(mockMappingStore).deleteMapping("finos", ResourceType.PATTERN, "rollback-me");
    }

    // --- POST /calm adding explicit version to existing resource ---

    @Test
    void return_201_when_adding_explicit_version_to_existing_pattern() throws Exception {
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("api-gateway")
                .setResourceType(ResourceType.PATTERN).setNumericId(1).build();
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "api-gateway")).thenReturn(existing);
        when(mockPatternStore.getPatternVersions(any(Pattern.class))).thenReturn(List.of("1.0.0"));

        given().header("Content-Type", "application/json").body(versionedDoc("finos", "patterns", "api-gateway", "2.0.0")).when()
                .post("/calm")
                .then().statusCode(201)
                .header("Location", containsString("/calm/namespaces/finos/patterns/api-gateway/versions/2.0.0"));
    }

    @Test
    void return_201_when_adding_explicit_version_to_existing_architecture() throws Exception {
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("my-arch")
                .setResourceType(ResourceType.ARCHITECTURE).setNumericId(2).build();
        when(mockMappingStore.getMapping("finos", ResourceType.ARCHITECTURE, "my-arch")).thenReturn(existing);
        when(mockArchitectureStore.getArchitectureVersions(any(Architecture.class))).thenReturn(List.of("1.0.0"));

        given().header("Content-Type", "application/json").body(versionedDoc("finos", "architectures", "my-arch", "2.0.0")).when()
                .post("/calm")
                .then().statusCode(201)
                .header("Location", containsString("/calm/namespaces/finos/architectures/my-arch/versions/2.0.0"));

        verify(mockArchitectureStore).createArchitectureForVersion(any(Architecture.class));
    }

    // --- POST snapshot semantics: idempotent create/overwrite, shadow 409 ---

    @Test
    void create_a_snapshot_that_does_not_exist_yet() throws Exception {
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("snap-test")
                .setResourceType(ResourceType.ARCHITECTURE).setNumericId(20).build();
        when(mockMappingStore.getMapping("finos", ResourceType.ARCHITECTURE, "snap-test")).thenReturn(existing);
        when(mockArchitectureStore.getArchitectureVersions(any(Architecture.class))).thenReturn(List.of("1.0.0"));

        given().header("Content-Type", "application/json")
                .body(versionedDoc("finos", "architectures", "snap-test", "2.0.0-SNAPSHOT")).when()
                .post("/calm/namespaces/finos/architectures/snap-test/versions/2.0.0-SNAPSHOT")
                .then().statusCode(201)
                .header("Location", containsString("/versions/2.0.0-SNAPSHOT"));

        verify(mockArchitectureStore).createArchitectureForVersion(any(Architecture.class));
    }

    @Test
    void return_a_location_header_in_the_canonical_version_spelling() throws Exception {
        // SNAPSHOT_VERSION_REGEX accepts dash separators, but the store folds them to dots.
        // A Location pointing at the requested spelling would not match what GET versions lists.
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("snap-test")
                .setResourceType(ResourceType.ARCHITECTURE).setNumericId(20).build();
        when(mockMappingStore.getMapping("finos", ResourceType.ARCHITECTURE, "snap-test")).thenReturn(existing);
        when(mockArchitectureStore.getArchitectureVersions(any(Architecture.class))).thenReturn(List.of("2.0.0"));

        given().header("Content-Type", "application/json")
                .body(versionedDoc("finos", "architectures", "snap-test", "1-0-0-SNAPSHOT")).when()
                .post("/calm/namespaces/finos/architectures/snap-test/versions/1-0-0-SNAPSHOT")
                .then().statusCode(201)
                .header("Location", containsString("/versions/1.0.0-SNAPSHOT"));
    }

    @Test
    void overwrite_a_snapshot_that_already_exists() throws Exception {
        // The point of the feature: a client must not have to know whether the snapshot is
        // already there, so a repeat POST is an overwrite rather than a 409.
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("snap-test")
                .setResourceType(ResourceType.ARCHITECTURE).setNumericId(20).build();
        when(mockMappingStore.getMapping("finos", ResourceType.ARCHITECTURE, "snap-test")).thenReturn(existing);
        when(mockArchitectureStore.getArchitectureVersions(any(Architecture.class))).thenReturn(List.of("2.0.0-SNAPSHOT"));

        given().header("Content-Type", "application/json")
                .body(versionedDoc("finos", "architectures", "snap-test", "2.0.0-SNAPSHOT")).when()
                .post("/calm/namespaces/finos/architectures/snap-test/versions/2.0.0-SNAPSHOT")
                .then().statusCode(200);

        verify(mockArchitectureStore).updateArchitectureForVersion(any(Architecture.class));
        verify(mockArchitectureStore, never()).createArchitectureForVersion(any(Architecture.class));
    }

    @Test
    void overwrite_a_snapshot_whose_raw_request_spelling_differs_from_the_stored_canonical_spelling() throws Exception {
        // "200-SNAPSHOT" must canonicalise to the stored "2.0.0-SNAPSHOT" to be recognised
        // as an overwrite, or this wrongly falls through to the create branch and fails with 400.
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("snap-test")
                .setResourceType(ResourceType.ARCHITECTURE).setNumericId(20).build();
        when(mockMappingStore.getMapping("finos", ResourceType.ARCHITECTURE, "snap-test")).thenReturn(existing);
        when(mockArchitectureStore.getArchitectureVersions(any(Architecture.class))).thenReturn(List.of("2.0.0-SNAPSHOT"));

        given().header("Content-Type", "application/json")
                .body(versionedDoc("finos", "architectures", "snap-test", "200-SNAPSHOT")).when()
                .post("/calm/namespaces/finos/architectures/snap-test/versions/200-SNAPSHOT")
                .then().statusCode(200);

        verify(mockArchitectureStore).updateArchitectureForVersion(any(Architecture.class));
        verify(mockArchitectureStore, never()).createArchitectureForVersion(any(Architecture.class));
    }

    @Test
    void refuse_a_snapshot_whose_release_version_is_already_published() throws Exception {
        // A snapshot that shadows a published version makes "promotion deletes the snapshot"
        // ambiguous, so it is refused at the point of creation.
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("snap-test")
                .setResourceType(ResourceType.ARCHITECTURE).setNumericId(20).build();
        when(mockMappingStore.getMapping("finos", ResourceType.ARCHITECTURE, "snap-test")).thenReturn(existing);
        when(mockArchitectureStore.getArchitectureVersions(any(Architecture.class))).thenReturn(List.of("1.0.0"));

        given().header("Content-Type", "application/json")
                .body(versionedDoc("finos", "architectures", "snap-test", "1.0.0-SNAPSHOT")).when()
                .post("/calm/namespaces/finos/architectures/snap-test/versions/1.0.0-SNAPSHOT")
                .then().statusCode(409);
    }

    @Test
    void refuse_a_snapshot_whose_canonical_spelling_shadows_a_published_release() throws Exception {
        // 100-SNAPSHOT canonicalizes to 1.0.0-SNAPSHOT; its release version (100) must be
        // compared against the stored, canonical spelling of the published release (1.0.0),
        // not the raw request spelling.
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("snap-test")
                .setResourceType(ResourceType.ARCHITECTURE).setNumericId(20).build();
        when(mockMappingStore.getMapping("finos", ResourceType.ARCHITECTURE, "snap-test")).thenReturn(existing);
        when(mockArchitectureStore.getArchitectureVersions(any(Architecture.class))).thenReturn(List.of("1.0.0"));

        given().header("Content-Type", "application/json")
                .body(versionedDoc("finos", "architectures", "snap-test", "100-SNAPSHOT")).when()
                .post("/calm/namespaces/finos/architectures/snap-test/versions/100-SNAPSHOT")
                .then().statusCode(409);
    }

    @Test
    void still_refuse_a_release_version_that_already_exists() throws Exception {
        // Releases stay immutable. Only the snapshot target is idempotent.
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("snap-test")
                .setResourceType(ResourceType.ARCHITECTURE).setNumericId(20).build();
        when(mockMappingStore.getMapping("finos", ResourceType.ARCHITECTURE, "snap-test")).thenReturn(existing);
        when(mockArchitectureStore.getArchitectureVersions(any(Architecture.class))).thenReturn(List.of("1.0.0"));

        given().header("Content-Type", "application/json")
                .body(versionedDoc("finos", "architectures", "snap-test", "1.0.0")).when()
                .post("/calm/namespaces/finos/architectures/snap-test/versions/1.0.0")
                .then().statusCode(409);
    }

    @Test
    void refuse_a_release_version_whose_raw_request_spelling_differs_from_the_stored_canonical_spelling() throws Exception {
        // "100" must canonicalise to the stored "1.0.0" to be recognised as a clash, or
        // this falls through to the create branch and returns 400 instead of 409.
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("snap-test")
                .setResourceType(ResourceType.ARCHITECTURE).setNumericId(20).build();
        when(mockMappingStore.getMapping("finos", ResourceType.ARCHITECTURE, "snap-test")).thenReturn(existing);
        when(mockArchitectureStore.getArchitectureVersions(any(Architecture.class))).thenReturn(List.of("1.0.0"));

        given().header("Content-Type", "application/json")
                .body(versionedDoc("finos", "architectures", "snap-test", "100")).when()
                .post("/calm/namespaces/finos/architectures/snap-test/versions/100")
                .then().statusCode(409);
    }

    @Test
    void overwrite_a_standard_snapshot_that_already_exists() throws Exception {
        // STANDARD's update arm is only reachable via this snapshot-overwrite path: PUT
        // hard-returns 501 for STANDARD, and the pre-existing STANDARD tests only exercise
        // create. This is the only test that can catch a broken updateStandardForVersion call.
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("snap-standard")
                .setResourceType(ResourceType.STANDARD).setNumericId(30).build();
        when(mockMappingStore.getMapping("finos", ResourceType.STANDARD, "snap-standard")).thenReturn(existing);
        when(mockStandardStore.getStandardVersions("finos", 30)).thenReturn(List.of("2.0.0-SNAPSHOT"));

        given().header("Content-Type", "application/json")
                .body(versionedDoc("finos", "standards", "snap-standard", "2.0.0-SNAPSHOT")).when()
                .post("/calm/namespaces/finos/standards/snap-standard/versions/2.0.0-SNAPSHOT")
                .then().statusCode(200);

        verify(mockStandardStore).updateStandardForVersion(any(CreateStandardRequest.class), eq("finos"), eq(30), eq("2.0.0-SNAPSHOT"));
        verify(mockStandardStore, never()).createStandardForVersion(any(CreateStandardRequest.class), any(), any(), any());
    }

    @Test
    void overwrite_an_interface_snapshot_that_already_exists() throws Exception {
        // Same rationale as the STANDARD case above: PUT hard-returns 501 for INTERFACE too,
        // so this snapshot-overwrite path is the only caller reaching updateInterfaceForVersion.
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("snap-interface")
                .setResourceType(ResourceType.INTERFACE).setNumericId(40).build();
        when(mockMappingStore.getMapping("finos", ResourceType.INTERFACE, "snap-interface")).thenReturn(existing);
        when(mockInterfaceStore.getInterfaceVersions("finos", 40)).thenReturn(List.of("2.0.0-SNAPSHOT"));

        given().header("Content-Type", "application/json")
                .body(versionedDoc("finos", "interfaces", "snap-interface", "2.0.0-SNAPSHOT")).when()
                .post("/calm/namespaces/finos/interfaces/snap-interface/versions/2.0.0-SNAPSHOT")
                .then().statusCode(200);

        verify(mockInterfaceStore).updateInterfaceForVersion(any(CreateInterfaceRequest.class), eq("finos"), eq(40), eq("2.0.0-SNAPSHOT"));
        verify(mockInterfaceStore, never()).createInterfaceForVersion(any(CreateInterfaceRequest.class), any(), any(), any());
    }

    @Test
    void return_501_not_400_when_adding_a_version_in_github_mode() throws Exception {
        // addNewVersion() previously had no explicit GitHubWriteNotSupportedException
        // catch before its broad catch(Exception), unlike its sibling create/update
        // paths - the broad catch swallowed it into a misleading 400 instead of the 501
        // every other GitHub-mode write path correctly returns.
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("my-arch")
                .setResourceType(ResourceType.ARCHITECTURE).setNumericId(2).build();
        when(mockMappingStore.getMapping("finos", ResourceType.ARCHITECTURE, "my-arch")).thenReturn(existing);
        when(mockArchitectureStore.getArchitectureVersions(any(Architecture.class))).thenReturn(List.of("1.0.0"));
        doThrow(new GitHubWriteNotSupportedException("Write operations are not yet available."))
                .when(mockArchitectureStore).createArchitectureForVersion(any(Architecture.class));

        given().header("Content-Type", "application/json").body(versionedDoc("finos", "architectures", "my-arch", "2.0.0")).when()
                .post("/calm")
                .then().statusCode(501);
    }

    @Test
    void return_201_when_adding_explicit_version_to_existing_flow() throws Exception {
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("my-flow")
                .setResourceType(ResourceType.FLOW).setNumericId(5).build();
        when(mockMappingStore.getMapping("finos", ResourceType.FLOW, "my-flow")).thenReturn(existing);
        when(mockFlowStore.getFlowVersions(any(Flow.class))).thenReturn(List.of("1.0.0"));

        given().header("Content-Type", "application/json").body(versionedDoc("finos", "flows", "my-flow", "2.0.0")).when()
                .post("/calm")
                .then().statusCode(201)
                .header("Location", containsString("/calm/namespaces/finos/flows/my-flow/versions/2.0.0"));

        verify(mockFlowStore).createFlowForVersion(any(Flow.class));
    }

    @Test
    void store_the_name_of_a_new_flow_that_has_no_title() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.FLOW, "my-flow")).thenThrow(new MappingNotFoundException());
        when(mockMappingStore.createMapping(eq("finos"), eq("my-flow"), eq(ResourceType.FLOW), eq(0)))
                .thenReturn(new ResourceMapping.ResourceMappingBuilder()
                        .setNamespace("finos").setCustomId("my-flow")
                        .setResourceType(ResourceType.FLOW).setNumericId(0).build());
        Flow flow = new Flow.FlowBuilder()
                .setNamespace("finos").setId(5).setVersion("1.0.0").setFlow("{}").build();
        when(mockFlowStore.createFlowForNamespace(any(CreateFlowRequest.class), eq("finos"), eq("1.0.0"))).thenReturn(flow);

        given().header("Content-Type", "application/json").body(flowDoc("my-flow", "1.0.0")).when()
                .post("/calm")
                .then().statusCode(201);

        ArgumentCaptor<CreateFlowRequest> captor = ArgumentCaptor.forClass(CreateFlowRequest.class);
        verify(mockFlowStore).createFlowForNamespace(captor.capture(), eq("finos"), eq("1.0.0"));
        assertThat(captor.getValue().getName(), is("My Flow"));
    }

    @Test
    void store_the_name_of_a_flow_version_that_has_no_title() throws Exception {
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("my-flow")
                .setResourceType(ResourceType.FLOW).setNumericId(5).build();
        when(mockMappingStore.getMapping("finos", ResourceType.FLOW, "my-flow")).thenReturn(existing);
        when(mockFlowStore.getFlowVersions(any(Flow.class))).thenReturn(List.of("1.0.0"));

        given().header("Content-Type", "application/json").body(flowDoc("my-flow", "2.0.0")).when()
                .post("/calm")
                .then().statusCode(201);

        ArgumentCaptor<Flow> captor = ArgumentCaptor.forClass(Flow.class);
        verify(mockFlowStore).createFlowForVersion(captor.capture());
        assertThat(captor.getValue().getName(), is("My Flow"));
    }

    @Test
    void return_201_when_adding_explicit_version_to_existing_standard() throws Exception {
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("my-standard")
                .setResourceType(ResourceType.STANDARD).setNumericId(3).build();
        when(mockMappingStore.getMapping("finos", ResourceType.STANDARD, "my-standard")).thenReturn(existing);
        when(mockStandardStore.getStandardVersions("finos", 3)).thenReturn(List.of("1.0.0"));

        given().header("Content-Type", "application/json").body(versionedDoc("finos", "standards", "my-standard", "2.0.0")).when()
                .post("/calm")
                .then().statusCode(201)
                .header("Location", containsString("/calm/namespaces/finos/standards/my-standard/versions/2.0.0"));

        verify(mockStandardStore).createStandardForVersion(any(CreateStandardRequest.class), eq("finos"), eq(3), eq("2.0.0"));
    }

    @Test
    void return_201_when_adding_explicit_version_to_existing_interface() throws Exception {
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("my-interface")
                .setResourceType(ResourceType.INTERFACE).setNumericId(4).build();
        when(mockMappingStore.getMapping("finos", ResourceType.INTERFACE, "my-interface")).thenReturn(existing);
        when(mockInterfaceStore.getInterfaceVersions("finos", 4)).thenReturn(List.of("1.0.0"));

        given().header("Content-Type", "application/json").body(versionedDoc("finos", "interfaces", "my-interface", "2.0.0")).when()
                .post("/calm")
                .then().statusCode(201)
                .header("Location", containsString("/calm/namespaces/finos/interfaces/my-interface/versions/2.0.0"));

        verify(mockInterfaceStore).createInterfaceForVersion(any(CreateInterfaceRequest.class), eq("finos"), eq(4), eq("2.0.0"));
    }

    @Test
    void return_404_when_existing_mapping_has_no_versions_on_update() throws Exception {
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("orphan")
                .setResourceType(ResourceType.PATTERN).setNumericId(1).build();
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "orphan")).thenReturn(existing);
        when(mockPatternStore.getPatternVersions(any(Pattern.class))).thenReturn(List.of());

        given().header("Content-Type", "application/json").body(versionedDoc("finos", "patterns", "orphan", "2.0.0")).when()
                .post("/calm")
                .then().statusCode(404);
    }

    @Test
    void return_400_when_update_store_throws_unexpected_exception() throws Exception {
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("null-msg")
                .setResourceType(ResourceType.PATTERN).setNumericId(1).build();
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "null-msg")).thenReturn(existing);
        when(mockPatternStore.getPatternVersions(any(Pattern.class))).thenReturn(List.of("1.0.0"));
        when(mockPatternStore.createPatternForVersion(any(Pattern.class))).thenThrow(new RuntimeException((String) null));

        given().header("Content-Type", "application/json").body(versionedDoc("finos", "patterns", "null-msg", "2.0.0")).when()
                .post("/calm")
                .then().statusCode(400).body(containsString("Unknown error"));
    }

    @Test
    void return_404_when_namespace_not_found_on_update() throws Exception {
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("badns").setCustomId("api-gateway")
                .setResourceType(ResourceType.PATTERN).setNumericId(1).build();
        when(mockMappingStore.getMapping("badns", ResourceType.PATTERN, "api-gateway")).thenReturn(existing);
        when(mockPatternStore.getPatternVersions(any(Pattern.class))).thenThrow(new NamespaceNotFoundException());

        given().header("Content-Type", "application/json").body(versionedDoc("badns", "patterns", "api-gateway", "2.0.0")).when()
                .post("/calm")
                .then().statusCode(404);
    }

    // --- POST $id verification ---

    @Test
    void return_400_when_post_body_has_no_id() {
        given().header("Content-Type", "application/json").body("{}").when()
                .post("/calm")
                .then().statusCode(400).body(containsString("$id is required"));
    }

    @Test
    void return_400_when_post_body_id_is_versionless() {
        given().header("Content-Type", "application/json")
                .body("{\"$id\":\"http://localhost:8080/calm/namespaces/finos/patterns/api-gateway\"}").when()
                .post("/calm")
                .then().statusCode(400).body(containsString("must include a version"));
    }

    @Test
    void return_400_when_first_create_requests_non_1_0_0_via_versioned_id() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "seed-me")).thenThrow(new MappingNotFoundException());

        given().header("Content-Type", "application/json").body(versionedDoc("finos", "patterns", "seed-me", "2.0.0")).when()
                .post("/calm")
                .then().statusCode(400).body(containsString("first version of a resource must be 1.0.0"));
    }

    @Test
    void return_201_when_first_create_uses_versioned_id_of_1_0_0() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "seed-one")).thenThrow(new MappingNotFoundException());
        when(mockMappingStore.createMapping(eq("finos"), eq("seed-one"), eq(ResourceType.PATTERN), eq(0)))
                .thenReturn(new ResourceMapping.ResourceMappingBuilder()
                        .setNamespace("finos").setCustomId("seed-one")
                        .setResourceType(ResourceType.PATTERN).setNumericId(7).build());
        Pattern pattern = new Pattern.PatternBuilder()
                .setNamespace("finos").setId(7).setVersion("1.0.0").setPattern("{}").build();
        when(mockPatternStore.createPatternForNamespace(any(CreatePatternRequest.class), eq("finos"), eq("1.0.0"))).thenReturn(pattern);

        given().header("Content-Type", "application/json").body(versionedDoc("finos", "patterns", "seed-one", "1.0.0")).when()
                .post("/calm")
                .then().statusCode(201)
                .header("Location", containsString("/calm/namespaces/finos/patterns/seed-one/versions/1.0.0"));
    }

    // --- PUT /calm (disabled by default) ---

    @Test
    void return_403_when_put_is_disabled() {
        given().header("Content-Type", "application/json")
                .body(versionedDoc("finos", "patterns", "api-gateway", "1.0.0")).when()
                .put("/calm")
                .then().statusCode(403).body(containsString("does not support PUT"));
    }

    @Test
    void return_400_when_put_body_has_no_id() {
        given().header("Content-Type", "application/json").body("{}").when()
                .put("/calm")
                .then().statusCode(403);
    }

    // --- POST specific version endpoint ---

    @Test
    void return_201_when_creating_specific_version_on_new_resource() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "v-new")).thenThrow(new MappingNotFoundException());
        when(mockMappingStore.createMapping(eq("finos"), eq("v-new"), eq(ResourceType.PATTERN), eq(0)))
                .thenReturn(new ResourceMapping.ResourceMappingBuilder()
                        .setNamespace("finos").setCustomId("v-new")
                        .setResourceType(ResourceType.PATTERN).setNumericId(8).build());
        Pattern pattern = new Pattern.PatternBuilder()
                .setNamespace("finos").setId(8).setVersion("1.0.0").setPattern("{}").build();
        when(mockPatternStore.createPatternForNamespace(any(CreatePatternRequest.class), eq("finos"), eq("1.0.0"))).thenReturn(pattern);

        given().header("Content-Type", "application/json").body(versionedDoc("finos", "patterns", "v-new", "1.0.0")).when()
                .post("/calm/namespaces/finos/patterns/v-new/versions/1.0.0")
                .then().statusCode(201)
                .header("Location", containsString("/calm/namespaces/finos/patterns/v-new/versions/1.0.0"));
    }

    @Test
    void return_400_when_creating_non_1_0_0_specific_version_on_new_resource() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "v-seed")).thenThrow(new MappingNotFoundException());

        given().header("Content-Type", "application/json").body(versionedDoc("finos", "patterns", "v-seed", "2.0.0")).when()
                .post("/calm/namespaces/finos/patterns/v-seed/versions/2.0.0")
                .then().statusCode(400).body(containsString("first version of a resource must be 1.0.0"));
    }

    @Test
    void return_201_when_adding_specific_version_to_existing_resource() throws Exception {
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("v-exist")
                .setResourceType(ResourceType.PATTERN).setNumericId(9).build();
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "v-exist")).thenReturn(existing);
        when(mockPatternStore.getPatternVersions(any(Pattern.class))).thenReturn(List.of("1.0.0"));

        given().header("Content-Type", "application/json").body(versionedDoc("finos", "patterns", "v-exist", "2.0.0")).when()
                .post("/calm/namespaces/finos/patterns/v-exist/versions/2.0.0")
                .then().statusCode(201)
                .header("Location", containsString("/calm/namespaces/finos/patterns/v-exist/versions/2.0.0"));

        verify(mockPatternStore).createPatternForVersion(any(Pattern.class));
    }

    @Test
    void return_409_when_specific_version_already_exists() throws Exception {
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("v-dup")
                .setResourceType(ResourceType.PATTERN).setNumericId(10).build();
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "v-dup")).thenReturn(existing);
        when(mockPatternStore.getPatternVersions(any(Pattern.class))).thenReturn(List.of("1.0.0", "2.0.0"));

        given().header("Content-Type", "application/json").body(versionedDoc("finos", "patterns", "v-dup", "2.0.0")).when()
                .post("/calm/namespaces/finos/patterns/v-dup/versions/2.0.0")
                .then().statusCode(409).body(containsString("already exists"));
    }

    @Test
    void return_400_when_specific_version_id_does_not_match_path_version() throws Exception {
        given().header("Content-Type", "application/json").body(versionedDoc("finos", "patterns", "v-mismatch", "3.0.0")).when()
                .post("/calm/namespaces/finos/patterns/v-mismatch/versions/2.0.0")
                .then().statusCode(400).body(containsString("does not match"));
    }

    @Test
    void return_400_when_specific_version_post_has_no_id() {
        given().header("Content-Type", "application/json").body("{}").when()
                .post("/calm/namespaces/finos/patterns/v-no-id/versions/1.0.0")
                .then().statusCode(400).body(containsString("$id is required"));
    }

    // --- GET latest (removed — only explicit versioned GET is supported) ---

    @Test
    void return_400_when_title_is_missing_on_new_resource_create() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "no-title")).thenThrow(new MappingNotFoundException());
        // Body has $id and version 1.0.0 but NO title field
        String body = "{\"$id\":\"http://localhost:8080/calm/namespaces/finos/patterns/no-title/versions/1.0.0\"}";

        given().header("Content-Type", "application/json").body(body).when()
                .post("/calm")
                .then().statusCode(400).body(containsString("'title' is required"));
    }

    @Test
    void return_400_when_a_pattern_has_a_name_and_no_title() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "named")).thenThrow(new MappingNotFoundException());
        // Only a flow may use name in place of title.
        String body = "{\"$id\":\"http://localhost:8080/calm/namespaces/finos/patterns/named/versions/1.0.0\",\"name\":\"Named\"}";

        given().header("Content-Type", "application/json").body(body).when()
                .post("/calm")
                .then().statusCode(400).body(containsString("'title' is required"));
        verify(mockPatternStore, never()).createPatternForNamespace(any(CreatePatternRequest.class), anyString(), anyString());
    }

    @Test
    void return_400_when_a_flow_has_no_title_or_name() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.FLOW, "no-name")).thenThrow(new MappingNotFoundException());
        String body = "{\"$id\":\"http://localhost:8080/calm/namespaces/finos/flows/no-name/versions/1.0.0\",\"unique-id\":\"no-name\"}";

        given().header("Content-Type", "application/json").body(body).when()
                .post("/calm")
                .then().statusCode(400).body(containsString("'title' or 'name' is required"));
    }

    // --- GET list versions ---

    @Test
    void return_200_with_version_list() throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("api-gateway")
                .setResourceType(ResourceType.PATTERN).setNumericId(1).build();
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "api-gateway")).thenReturn(mapping);
        when(mockPatternStore.getPatternVersions(anyString(), any(ResourceId.class))).thenReturn(List.of("1.0.0", "1.1.0"));

        given().when().get("/calm/namespaces/finos/patterns/api-gateway/versions")
                .then().statusCode(200)
                .body("values", hasSize(2))
                .body("values[0]", is("1.0.0"))
                .body("values[1]", is("1.1.0"));
    }

    @Test
    void return_a_snapshot_before_the_release_it_belongs_to() throws Exception {
        // Semver.tryParse strips the -SNAPSHOT suffix, so a release and its snapshot tie and
        // fall back to storage order. Ordering must come from SemanticVersionOrder.
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("snapshot-sort-test")
                .setResourceType(ResourceType.PATTERN).setNumericId(1).build();
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "snapshot-sort-test")).thenReturn(mapping);
        when(mockPatternStore.getPatternVersions(anyString(), any(ResourceId.class)))
                .thenReturn(List.of("1.0.0", "1.0.0-SNAPSHOT"));

        given().when().get("/calm/namespaces/finos/patterns/snapshot-sort-test/versions")
                .then().statusCode(200)
                .body("values", hasSize(2))
                .body("values[0]", is("1.0.0-SNAPSHOT"))
                .body("values[1]", is("1.0.0"));
    }

    @Test
    void return_versions_sorted_by_semver() throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("sorted-test")
                .setResourceType(ResourceType.PATTERN).setNumericId(1).build();
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "sorted-test")).thenReturn(mapping);
        when(mockPatternStore.getPatternVersions(anyString(), any(ResourceId.class)))
                .thenReturn(List.of("2.0.0", "1.0.0", "1.1.0", "1.0.1"));

        given().when().get("/calm/namespaces/finos/patterns/sorted-test/versions")
                .then().statusCode(200)
                .body("values", hasSize(4))
                .body("values[0]", is("1.0.0"))
                .body("values[1]", is("1.0.1"))
                .body("values[2]", is("1.1.0"))
                .body("values[3]", is("2.0.0"));
    }

    @Test
    void keep_backend_order_when_the_versions_are_commit_shas() throws Exception {
        // Semver sorting would put the SHA first (it parses as 0.0.0); backend order is history order.
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("sha-test")
                .setResourceType(ResourceType.PATTERN).setNumericId(1).build();
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "sha-test")).thenReturn(mapping);
        when(mockPatternStore.getPatternVersions(anyString(), any(ResourceId.class)))
                .thenReturn(List.of("2.0.0", "abc1234", "1.0.0"));

        given().when().get("/calm/namespaces/finos/patterns/sha-test/versions")
                .then().statusCode(200)
                .body("values", hasSize(3))
                .body("values[0]", is("2.0.0"))
                .body("values[1]", is("abc1234"))
                .body("values[2]", is("1.0.0"));
    }

    @Test
    void still_semver_sort_when_an_all_digit_version_is_not_a_real_sha() throws Exception {
        // "1234567" is SHA-shaped but also valid under VERSION_REGEX, so it must not switch off sorting.
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("digits-test")
                .setResourceType(ResourceType.PATTERN).setNumericId(1).build();
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "digits-test")).thenReturn(mapping);
        when(mockPatternStore.getPatternVersions(anyString(), any(ResourceId.class)))
                .thenReturn(List.of("1.0.0", "1234567"));

        given().when().get("/calm/namespaces/finos/patterns/digits-test/versions")
                .then().statusCode(200)
                .body("values[0]", is("1234567"))
                .body("values[1]", is("1.0.0"));
    }

    @Test
    void return_404_when_mapping_not_found_on_list_versions() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "nonexistent")).thenThrow(new MappingNotFoundException());

        given().when().get("/calm/namespaces/finos/patterns/nonexistent/versions")
                .then().statusCode(404);
    }

    @Test
    void return_404_when_pattern_not_found_on_list_versions() throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("missing-versions")
                .setResourceType(ResourceType.PATTERN).setNumericId(1).build();
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "missing-versions")).thenReturn(mapping);
        when(mockPatternStore.getPatternVersions(anyString(), any(ResourceId.class))).thenThrow(new PatternNotFoundException());

        given().when().get("/calm/namespaces/finos/patterns/missing-versions/versions")
                .then().statusCode(404).body(containsString("missing-versions"));
    }

    @Test
    void return_500_when_unexpected_error_on_list_versions() throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("err-list-versions")
                .setResourceType(ResourceType.PATTERN).setNumericId(1).build();
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "err-list-versions")).thenReturn(mapping);
        when(mockPatternStore.getPatternVersions(anyString(), any(ResourceId.class))).thenThrow(new RuntimeException("boom"));

        given().when().get("/calm/namespaces/finos/patterns/err-list-versions/versions")
                .then().statusCode(500);
    }

    @Test
    void verify_store_called_on_list_versions() throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("api-gateway")
                .setResourceType(ResourceType.PATTERN).setNumericId(1).build();
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "api-gateway")).thenReturn(mapping);
        when(mockPatternStore.getPatternVersions(anyString(), any(ResourceId.class))).thenReturn(List.of("1.0.0"));

        given().when().get("/calm/namespaces/finos/patterns/api-gateway/versions").then().statusCode(200);
        verify(mockPatternStore).getPatternVersions(anyString(), any(ResourceId.class));
    }

    // --- GET specific version ---

    @Test
    void return_200_for_specific_pattern_version() throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("api-gateway")
                .setResourceType(ResourceType.PATTERN).setNumericId(1).build();
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "api-gateway")).thenReturn(mapping);
        when(mockPatternStore.getPatternForVersion(anyString(), any(ResourceId.class), anyString())).thenReturn("{\"version\": \"1.0.0\"}");

        given().when().get("/calm/namespaces/finos/patterns/api-gateway/versions/1.0.0")
                .then().statusCode(200).body(containsString("1.0.0"));
    }

    @Test
    void return_200_for_a_commit_sha_pattern_version() throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("api-gateway")
                .setResourceType(ResourceType.PATTERN).setNumericId(1).build();
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "api-gateway")).thenReturn(mapping);
        when(mockPatternStore.getPatternForVersion(anyString(), any(ResourceId.class), anyString())).thenReturn("{\"version\": \"abc1234\"}");

        given().when().get("/calm/namespaces/finos/patterns/api-gateway/versions/abc1234")
                .then().statusCode(200).body(containsString("abc1234"));
    }

    @Test
    void return_400_when_latest_is_requested_as_a_version_on_the_shared_front_controller() {
        // "latest" is not a version anywhere on this backend-agnostic route - it never
        // reaches parseTypePlural/the store, it's rejected by bean validation before
        // either is invoked.
        given().when().get("/calm/namespaces/finos/patterns/api-gateway/versions/latest")
                .then().statusCode(400).body(containsString(ResourceValidationConstants.SNAPSHOT_VERSION_OR_SHA_MESSAGE));
    }

    @Test
    void return_200_for_specific_architecture_version() throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("my-arch")
                .setResourceType(ResourceType.ARCHITECTURE).setNumericId(2).build();
        when(mockMappingStore.getMapping("finos", ResourceType.ARCHITECTURE, "my-arch")).thenReturn(mapping);
        when(mockArchitectureStore.getArchitectureForVersion(anyString(), any(ResourceId.class), anyString())).thenReturn("{\"v\": \"1.0.0\"}");

        given().when().get("/calm/namespaces/finos/architectures/my-arch/versions/1.0.0")
                .then().statusCode(200).body(containsString("1.0.0"));
    }

    @Test
    void return_200_for_specific_flow_version() throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("my-flow")
                .setResourceType(ResourceType.FLOW).setNumericId(5).build();
        when(mockMappingStore.getMapping("finos", ResourceType.FLOW, "my-flow")).thenReturn(mapping);
        when(mockFlowStore.getFlowForVersion(anyString(), any(ResourceId.class), anyString())).thenReturn("{\"v\": \"1.0.0\"}");

        given().when().get("/calm/namespaces/finos/flows/my-flow/versions/1.0.0")
                .then().statusCode(200).body(containsString("1.0.0"));
    }

    @Test
    void return_200_for_specific_standard_version() throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("my-standard")
                .setResourceType(ResourceType.STANDARD).setNumericId(3).build();
        when(mockMappingStore.getMapping("finos", ResourceType.STANDARD, "my-standard")).thenReturn(mapping);
        when(mockStandardStore.getStandardForVersion(anyString(), any(ResourceId.class), anyString())).thenReturn("{\"v\": \"1.0.0\"}");

        given().when().get("/calm/namespaces/finos/standards/my-standard/versions/1.0.0")
                .then().statusCode(200).body(containsString("1.0.0"));
    }

    @Test
    void return_200_for_specific_interface_version() throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("my-interface")
                .setResourceType(ResourceType.INTERFACE).setNumericId(4).build();
        when(mockMappingStore.getMapping("finos", ResourceType.INTERFACE, "my-interface")).thenReturn(mapping);
        when(mockInterfaceStore.getInterfaceForVersion(anyString(), any(ResourceId.class), anyString())).thenReturn("{\"v\": \"1.0.0\"}");

        given().when().get("/calm/namespaces/finos/interfaces/my-interface/versions/1.0.0")
                .then().statusCode(200).body(containsString("1.0.0"));
    }

    @Test
    void return_404_when_mapping_not_found_on_get_version() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "nonexistent")).thenThrow(new MappingNotFoundException());

        given().when().get("/calm/namespaces/finos/patterns/nonexistent/versions/1.0.0")
                .then().statusCode(404);
    }

    @Test
    void return_404_when_version_not_found_for_specific_version() throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("api-gateway")
                .setResourceType(ResourceType.PATTERN).setNumericId(1).build();
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "api-gateway")).thenReturn(mapping);
        when(mockPatternStore.getPatternForVersion(anyString(), any(ResourceId.class), anyString())).thenThrow(new PatternVersionNotFoundException());

        given().when().get("/calm/namespaces/finos/patterns/api-gateway/versions/9.9.9")
                .then().statusCode(404);
    }

    @Test
    void return_404_when_pattern_not_found_on_get_version() throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("missing-pattern")
                .setResourceType(ResourceType.PATTERN).setNumericId(1).build();
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "missing-pattern")).thenReturn(mapping);
        when(mockPatternStore.getPatternForVersion(anyString(), any(ResourceId.class), anyString())).thenThrow(new PatternNotFoundException());

        given().when().get("/calm/namespaces/finos/patterns/missing-pattern/versions/1.0.0")
                .then().statusCode(404).body(containsString("missing-pattern"));
    }

    @Test
    void return_404_when_namespace_not_found_on_get_version() throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("badns").setCustomId("api-gateway")
                .setResourceType(ResourceType.PATTERN).setNumericId(1).build();
        when(mockMappingStore.getMapping("badns", ResourceType.PATTERN, "api-gateway")).thenReturn(mapping);
        when(mockPatternStore.getPatternForVersion(anyString(), any(ResourceId.class), anyString())).thenThrow(new NamespaceNotFoundException());

        given().when().get("/calm/namespaces/badns/patterns/api-gateway/versions/1.0.0")
                .then().statusCode(404);
    }

    @Test
    void return_500_when_unexpected_error_on_get_version() throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("err-version")
                .setResourceType(ResourceType.PATTERN).setNumericId(1).build();
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "err-version")).thenReturn(mapping);
        when(mockPatternStore.getPatternForVersion(any(Pattern.class))).thenThrow(new RuntimeException("boom"));

        given().when().get("/calm/namespaces/finos/patterns/err-version/versions/1.0.0")
                .then().statusCode(500);
    }

    @Test
    void verify_store_called_on_get_version() throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("api-gateway")
                .setResourceType(ResourceType.PATTERN).setNumericId(1).build();
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "api-gateway")).thenReturn(mapping);
        when(mockPatternStore.getPatternForVersion(anyString(), any(ResourceId.class), anyString())).thenReturn("{}");

        given().when().get("/calm/namespaces/finos/patterns/api-gateway/versions/1.0.0").then().statusCode(200);
        verify(mockPatternStore).getPatternForVersion(anyString(), any(ResourceId.class), anyString());
    }

    // --- GET list resources of type ---

    @Test
    void return_200_with_all_patterns_for_namespace() throws Exception {
        ResourceMapping m1 = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("api-gateway")
                .setResourceType(ResourceType.PATTERN).setNumericId(1).build();
        ResourceMapping m2 = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("event-bus")
                .setResourceType(ResourceType.PATTERN).setNumericId(2).build();
        when(mockMappingStore.listMappings("finos", ResourceType.PATTERN)).thenReturn(List.of(m1, m2));

        given().when().get("/calm/namespaces/finos/patterns")
                .then().statusCode(200).body("values", hasSize(2));
    }

    @Test
    void return_400_when_list_type_is_invalid() {
        given().when().get("/calm/namespaces/finos/bananas")
                .then().statusCode(400).body(containsString("Unsupported resource type"));
    }

    @Test
    void return_404_when_namespace_not_found_on_list() throws Exception {
        when(mockMappingStore.listMappings("invalid", ResourceType.PATTERN))
                .thenThrow(new NamespaceNotFoundException());

        given().when().get("/calm/namespaces/invalid/patterns")
                .then().statusCode(404);
    }

    // =========================================================================
    // User Facing API — Domains
    // =========================================================================

    @Test
    void return_200_with_empty_domain_list_when_no_domains_exist() {
        when(mockDomainStore.getDomains()).thenReturn(List.of());

        given().when().get("/calm/domains")
                .then().statusCode(200).body("values", hasSize(0));

        verify(mockDomainStore).getDomains();
    }

    @Test
    void list_only_the_domains_the_caller_can_read() {
        when(mockUserAccessValidator.getReadableDomains(any())).thenReturn(Optional.of(Set.of("security")));
        when(mockDomainStore.getDomains()).thenReturn(List.of("security", "payments"));

        given().when().get("/calm/domains")
                .then().statusCode(200).body("values", equalTo(List.of("security")));
    }

    @Test
    void return_200_with_domain_list_when_domains_exist() {
        when(mockDomainStore.getDomains()).thenReturn(List.of("security", "payments"));

        given().when().get("/calm/domains")
                .then().statusCode(200)
                .body("values", hasSize(2))
                .body("values[0]", equalTo("security"))
                .body("values[1]", equalTo("payments"));

        verify(mockDomainStore).getDomains();
    }

    @Test
    void return_201_when_creating_a_new_domain() throws DomainAlreadyExistsException {
        when(mockDomainStore.createDomain("risk")).thenReturn(new Domain("risk"));

        given().header("Content-Type", "application/json")
                .body("{\"name\":\"risk\"}")
                .when().post("/calm/domains")
                .then().statusCode(201)
                .header("Location", containsString("/calm/domains/risk"));

        verify(mockDomainStore).createDomain("risk");
    }

    @Test
    void return_409_when_creating_a_domain_that_already_exists() throws DomainAlreadyExistsException {
        when(mockDomainStore.createDomain("risk")).thenThrow(new DomainAlreadyExistsException("already exists"));

        given().header("Content-Type", "application/json")
                .body("{\"name\":\"risk\"}")
                .when().post("/calm/domains")
                .then().statusCode(409);
    }

    // =========================================================================
    // User Facing API — Controls (name-based resolution)
    // =========================================================================

    @Test
    void return_200_with_controls_for_valid_domain() throws DomainNotFoundException {
        ControlDetail detail = new ControlDetail(1, "access-control", "Ensure access control");
        when(mockControlStore.getControlsForDomain("security")).thenReturn(List.of(detail));

        given().when().get("/calm/domains/security/controls")
                .then().statusCode(200)
                .body("values", hasSize(1))
                .body("values[0].name", equalTo("access-control"));

        verify(mockControlStore).getControlsForDomain("security");
    }

    @Test
    void return_404_when_listing_controls_for_unknown_domain() throws DomainNotFoundException {
        when(mockControlStore.getControlsForDomain("unknown")).thenThrow(new DomainNotFoundException("unknown"));

        given().when().get("/calm/domains/unknown/controls")
                .then().statusCode(404);
    }

    @Test
    void return_201_when_creating_new_control_via_versioned_path_post() throws Exception {
        ControlDetail created = new ControlDetail(42, "new-control", "A new control");
        when(mockControlStore.getControlsForDomain("security")).thenReturn(Collections.emptyList());
        when(mockControlStore.createControlRequirement(any(CreateControlRequirement.class), eq("security")))
                .thenReturn(created);

        // No base URL override — default is http://localhost:8080
        String body = "{\"$id\":\"http://localhost:8080/calm/domains/security/controls/new-control/requirement/versions/1.0.0\","
                + "\"description\":\"A new control\"}";

        given().header("Content-Type", "application/json")
                .body(body)
                .when().post("/calm/domains/security/controls/new-control/requirement/versions/1.0.0")
                .then().statusCode(201)
                .header("Location", containsString("/calm/domains/security/controls/new-control/requirement/versions/1.0.0"));
    }

    @Test
    void return_400_when_versioned_path_post_id_mismatches_path() throws Exception {
        // $id references a different control name than the path
        String body = "{\"$id\":\"http://localhost:8080/calm/domains/security/controls/other-control/requirement/versions/1.0.0\"}";

        given().header("Content-Type", "application/json")
                .body(body)
                .when().post("/calm/domains/security/controls/new-control/requirement/versions/1.0.0")
                .then().statusCode(400)
                .body(containsString("does not match"));
    }

    @Test
    void return_400_when_versioned_path_post_has_no_id() throws Exception {
        given().header("Content-Type", "application/json")
                .body("{\"description\":\"no id\"}")
                .when().post("/calm/domains/security/controls/new-control/requirement/versions/1.0.0")
                .then().statusCode(400)
                .body(containsString("$id"));
    }

    @Test
    void return_400_when_versioned_path_post_first_version_is_not_1_0_0() throws Exception {
        when(mockControlStore.getControlsForDomain("security")).thenReturn(Collections.emptyList());

        String body = "{\"$id\":\"http://localhost:8080/calm/domains/security/controls/new-control/requirement/versions/2.0.0\","
                + "\"description\":\"A new control\"}";

        given().header("Content-Type", "application/json")
                .body(body)
                .when().post("/calm/domains/security/controls/new-control/requirement/versions/2.0.0")
                .then().statusCode(400)
                .body(containsString("first version"));
    }

    @Test
    void return_201_when_adding_version_to_existing_control_via_versioned_path_post() throws Exception {
        ControlDetail existing = new ControlDetail(5, "new-control", "Desc");
        when(mockControlStore.getControlsForDomain("security")).thenReturn(List.of(existing));

        String body = "{\"$id\":\"http://localhost:8080/calm/domains/security/controls/new-control/requirement/versions/2.0.0\","
                + "\"description\":\"Updated\"}";

        given().header("Content-Type", "application/json")
                .body(body)
                .when().post("/calm/domains/security/controls/new-control/requirement/versions/2.0.0")
                .then().statusCode(201)
                .header("Location", containsString("/calm/domains/security/controls/new-control/requirement/versions/2.0.0"));
    }

    @Test
    void return_201_when_creating_new_config_via_versioned_path_post() throws Exception {
        ControlDetail control = new ControlDetail(5, "access-control", "Desc");
        when(mockControlStore.getControlsForDomain("security")).thenReturn(List.of(control));
        // Empty list → resolveConfigId throws ControlConfigurationNotFoundException → new config path
        when(mockControlStore.getConfigurationDetailsForControl("security", new NumericResourceId(5)))
                .thenReturn(Collections.emptyList());
        when(mockControlStore.createControlConfiguration(any(CreateControlConfiguration.class), eq("security"), eq(5)))
                .thenReturn(99);

        String body = "{\"$id\":\"http://localhost:8080/calm/domains/security/controls/access-control/configurations/tls-config/versions/1.0.0\"}";

        given().header("Content-Type", "application/json")
                .body(body)
                .when().post("/calm/domains/security/controls/access-control/configurations/tls-config/versions/1.0.0")
                .then().statusCode(201)
                .header("Location", containsString("/calm/domains/security/controls/access-control/configurations/tls-config/versions/1.0.0"));
    }

    @Test
    void return_201_when_adding_version_to_existing_config_via_versioned_path_post() throws Exception {
        ControlDetail control = new ControlDetail(5, "access-control", "Desc");
        when(mockControlStore.getControlsForDomain("security")).thenReturn(List.of(control));
        when(mockControlStore.getConfigurationDetailsForControl("security", new NumericResourceId(5)))
                .thenReturn(List.of(new ControlConfigDetail(99, "tls-config")));

        String body = "{\"$id\":\"http://localhost:8080/calm/domains/security/controls/access-control/configurations/tls-config/versions/2.0.0\"}";

        given().header("Content-Type", "application/json")
                .body(body)
                .when().post("/calm/domains/security/controls/access-control/configurations/tls-config/versions/2.0.0")
                .then().statusCode(201)
                .header("Location", containsString("/calm/domains/security/controls/access-control/configurations/tls-config/versions/2.0.0"));
    }

    @Test
    void return_404_when_creating_control_for_unknown_domain() throws DomainNotFoundException {
        when(mockControlStore.getControlsForDomain("unknown")).thenThrow(new DomainNotFoundException("unknown"));

        String body = "{\"$id\":\"http://localhost:8080/calm/domains/unknown/controls/new-control/requirement/versions/1.0.0\","
                + "\"description\":\"A new control\"}";

        given().header("Content-Type", "application/json")
                .body(body)
                .when().post("/calm/domains/unknown/controls/new-control/requirement/versions/1.0.0")
                .then().statusCode(404);
    }

    @Test
    void return_200_with_requirement_versions_resolved_by_control_name() throws Exception {
        ControlDetail detail = new ControlDetail(5, "access-control", "Desc");
        when(mockControlStore.getControlsForDomain("security")).thenReturn(List.of(detail));
        when(mockControlStore.getRequirementVersions("security", new NumericResourceId(5))).thenReturn(List.of("1.0.0", "2.0.0"));

        given().when().get("/calm/domains/security/controls/access-control/requirement/versions")
                .then().statusCode(200)
                .body("values", hasSize(2));
    }

    @Test
    void return_404_when_control_name_not_found_on_requirement_versions() throws Exception {
        when(mockControlStore.getControlsForDomain("security")).thenReturn(List.of());

        given().when().get("/calm/domains/security/controls/nonexistent/requirement/versions")
                .then().statusCode(404);
    }

    @Test
    void return_200_with_requirement_at_version_resolved_by_control_name() throws Exception {
        ControlDetail detail = new ControlDetail(5, "access-control", "Desc");
        when(mockControlStore.getControlsForDomain("security")).thenReturn(List.of(detail));
        when(mockControlStore.getRequirementForVersion("security", new NumericResourceId(5), "1.0.0")).thenReturn("{\"type\":\"req\"}");

        given().when().get("/calm/domains/security/controls/access-control/requirement/versions/1.0.0")
                .then().statusCode(200)
                .body("type", equalTo("req"));
    }

    @Test
    void return_200_with_configurations_resolved_by_control_name() throws Exception {
        ControlDetail detail = new ControlDetail(5, "access-control", "Desc");
        when(mockControlStore.getControlsForDomain("security")).thenReturn(List.of(detail));
        when(mockControlStore.getConfigurationDetailsForControl("security", new NumericResourceId(5)))
                .thenReturn(List.of(
                        new ControlConfigDetail(10, "encryption-config"),
                        new ControlConfigDetail(20, "tls-config")));

        given().when().get("/calm/domains/security/controls/access-control/configurations")
                .then().statusCode(200)
                .body("values", hasSize(2));
    }

    @Test
    void return_200_with_configuration_versions_resolved_by_config_name() throws Exception {
        ControlDetail detail = new ControlDetail(5, "access-control", "Desc");
        when(mockControlStore.getControlsForDomain("security")).thenReturn(List.of(detail));
        when(mockControlStore.getConfigurationDetailsForControl("security", new NumericResourceId(5)))
                .thenReturn(List.of(new ControlConfigDetail(10, "encryption-config")));
        when(mockControlStore.getConfigurationVersions("security", new NumericResourceId(5), new NumericResourceId(10)))
                .thenReturn(List.of("1.0.0"));

        given().when().get("/calm/domains/security/controls/access-control/configurations/encryption-config/versions")
                .then().statusCode(200)
                .body("values", hasSize(1));
    }

    @Test
    void return_200_with_configuration_at_version_resolved_by_config_name() throws Exception {
        ControlDetail detail = new ControlDetail(5, "access-control", "Desc");
        when(mockControlStore.getControlsForDomain("security")).thenReturn(List.of(detail));
        when(mockControlStore.getConfigurationDetailsForControl("security", new NumericResourceId(5)))
                .thenReturn(List.of(new ControlConfigDetail(10, "encryption-config")));
        when(mockControlStore.getConfigurationForVersion("security", new NumericResourceId(5), new NumericResourceId(10), "1.0.0"))
                .thenReturn("{\"key\":\"val\"}");

        given().when().get("/calm/domains/security/controls/access-control/configurations/encryption-config/versions/1.0.0")
                .then().statusCode(200)
                .body("key", equalTo("val"));
    }

    @Test
    void return_404_when_configuration_name_not_found() throws Exception {
        ControlDetail detail = new ControlDetail(5, "access-control", "Desc");
        when(mockControlStore.getControlsForDomain("security")).thenReturn(List.of(detail));
        when(mockControlStore.getConfigurationDetailsForControl("security", new NumericResourceId(5)))
                .thenReturn(List.of(new ControlConfigDetail(10, "encryption-config")));

        given().when().get("/calm/domains/security/controls/access-control/configurations/nonexistent/versions")
                .then().statusCode(404);
    }

    // =========================================================================
    // POST /calm — null body, invalid JSON, and permission-denied branches
    // =========================================================================

    @Test
    void return_400_when_post_calm_body_is_blank() {
        given().header("Content-Type", "application/json")
                .body("   ")
                .when().post("/calm")
                .then().statusCode(400).body(containsString("Invalid JSON"));
    }

    @Test
    void return_400_when_post_calm_body_is_invalid_json() {
        given().header("Content-Type", "application/json")
                .body("{invalid-json")
                .when().post("/calm")
                .then().statusCode(400);
    }

    @Test
    void return_400_when_post_calm_has_malformed_domain_control_id() {
        // $id starts with domain prefix but the path structure is invalid
        String body = "{\"$id\":\"http://localhost:8080/calm/domains/security/bad-format\"}";
        given().header("Content-Type", "application/json")
                .body(body)
                .when().post("/calm")
                .then().statusCode(400);
    }

    @Test
    void return_403_when_writing_requirement_to_domain_without_permission() {
        when(mockPermissionChecker.canWriteByDomain(any(), eq("security"))).thenReturn(false);
        String body = "{\"$id\":\"http://localhost:8080/calm/domains/security/controls/my-ctrl/requirement/versions/1.0.0\"}";
        given().header("Content-Type", "application/json")
                .body(body)
                .when().post("/calm")
                .then().statusCode(403).body(containsString("security"));
    }

    @Test
    void return_403_when_writing_configuration_to_domain_without_permission() {
        when(mockPermissionChecker.canWriteByDomain(any(), eq("security"))).thenReturn(false);
        String body = "{\"$id\":\"http://localhost:8080/calm/domains/security/controls/my-ctrl/configurations/my-cfg/versions/1.0.0\"}";
        given().header("Content-Type", "application/json")
                .body(body)
                .when().post("/calm")
                .then().statusCode(403).body(containsString("security"));
    }

    @Test
    void return_403_when_writing_to_namespace_without_write_permission() {
        when(mockPermissionChecker.canWrite(any(), eq("finos"))).thenReturn(false);
        given().header("Content-Type", "application/json")
                .body(versionedDoc("finos", "patterns", "my-pattern", "1.0.0"))
                .when().post("/calm")
                .then().statusCode(403).body(containsString("finos"));
    }

    // =========================================================================
    // POST /calm/namespaces/{ns}/{type}/{name}/versions/{version} edge cases
    // =========================================================================

    @Test
    void return_400_when_versioned_post_has_invalid_resource_type() {
        given().header("Content-Type", "application/json")
                .body("{}")
                .when().post("/calm/namespaces/finos/bananas/my-res/versions/1.0.0")
                .then().statusCode(400).body(containsString("Unsupported resource type"));
    }

    @Test
    void return_400_when_versioned_post_body_is_blank() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "my-res")).thenThrow(new MappingNotFoundException());
        given().header("Content-Type", "application/json")
                .body("   ")
                .when().post("/calm/namespaces/finos/patterns/my-res/versions/1.0.0")
                .then().statusCode(400);
    }

    @Test
    void return_404_when_namespace_not_found_on_versioned_post_via_namespace_exception() throws Exception {
        when(mockMappingStore.getMapping("badns", ResourceType.PATTERN, "v-test")).thenThrow(new NamespaceNotFoundException());
        given().header("Content-Type", "application/json")
                .body(versionedDoc("badns", "patterns", "v-test", "1.0.0"))
                .when().post("/calm/namespaces/badns/patterns/v-test/versions/1.0.0")
                .then().statusCode(404);
    }

    // =========================================================================
    // GET list versions — additional error cases
    // =========================================================================

    @Test
    void return_400_when_list_versions_has_invalid_resource_type() {
        given().when().get("/calm/namespaces/finos/bananas/my-res/versions")
                .then().statusCode(400).body(containsString("Unsupported resource type"));
    }

    @Test
    void return_404_when_namespace_exception_on_list_versions() throws Exception {
        when(mockMappingStore.getMapping("badns", ResourceType.PATTERN, "api-gateway")).thenThrow(new NamespaceNotFoundException());
        given().when().get("/calm/namespaces/badns/patterns/api-gateway/versions")
                .then().statusCode(404);
    }

    // =========================================================================
    // GET specific version — invalid resource type
    // =========================================================================

    @Test
    void return_400_when_get_version_has_invalid_resource_type() {
        given().when().get("/calm/namespaces/finos/bananas/my-res/versions/1.0.0")
                .then().statusCode(400).body(containsString("Unsupported resource type"));
    }

    // =========================================================================
    // Namespace-scoped "controls" is not a supported type on the generic front
    // controller - controls are domain-scoped (/calm/domains/{domain}/controls/...,
    // tested above), not namespace-scoped. A prior revision wired CONTROL into
    // ResourceType/TYPE_MAP here; that was reverted because a control mapping can
    // never carry a domain through this namespace-keyed dispatch (see MappingControllerService
    // and GitHubResourceMappingStore, which no longer produce a CONTROL arm).
    // =========================================================================

    @Test
    void return_400_when_posting_a_control_via_the_namespace_scoped_front_controller() {
        given().header("Content-Type", "application/json")
                .body("{\"$id\":\"http://localhost:8080/calm/namespaces/finos/controls/access-control/versions/1.0.0\"}")
                .when().post("/calm/namespaces/finos/controls/access-control/versions/1.0.0")
                .then().statusCode(400).body(containsString("Unsupported resource type"));
    }

    @Test
    void return_400_when_listing_control_versions_via_the_namespace_scoped_front_controller() {
        given().when().get("/calm/namespaces/finos/controls/access-control/versions")
                .then().statusCode(400).body(containsString("Unsupported resource type"));
    }

    @Test
    void return_400_when_getting_a_control_version_via_the_namespace_scoped_front_controller() {
        given().when().get("/calm/namespaces/finos/controls/access-control/versions/1.0.0")
                .then().statusCode(400).body(containsString("Unsupported resource type"));
    }

    // =========================================================================
    // createNewResource — NamespaceNotFoundException from createMapping
    // =========================================================================

    @Test
    void return_404_when_namespace_not_found_in_mapping_store_on_create() throws Exception {
        when(mockMappingStore.getMapping("badns", ResourceType.PATTERN, "new-res")).thenThrow(new MappingNotFoundException());
        when(mockMappingStore.createMapping(eq("badns"), eq("new-res"), eq(ResourceType.PATTERN), eq(0)))
                .thenThrow(new NamespaceNotFoundException());
        given().header("Content-Type", "application/json")
                .body(versionedDoc("badns", "patterns", "new-res", "1.0.0"))
                .when().post("/calm")
                .then().statusCode(404);
    }

    // =========================================================================
    // createDomain — reserved domain name
    // =========================================================================

    @Test
    void return_400_when_creating_domain_with_reserved_name_global() {
        given().header("Content-Type", "application/json")
                .body("{\"name\":\"GLOBAL\"}")
                .when().post("/calm/domains")
                .then().statusCode(400).body(containsString("reserved"));
    }

    // =========================================================================
    // getRequirementVersionsByControlName — error cases
    // =========================================================================

    @Test
    void return_404_when_domain_not_found_on_requirement_versions() throws Exception {
        when(mockControlStore.getControlsForDomain("unknown")).thenThrow(new DomainNotFoundException("unknown"));
        given().when().get("/calm/domains/unknown/controls/access-control/requirement/versions")
                .then().statusCode(404);
    }

    // =========================================================================
    // getRequirementForVersionByControlName — error cases
    // =========================================================================

    @Test
    void return_404_when_domain_not_found_on_requirement_at_version() throws Exception {
        when(mockControlStore.getControlsForDomain("unknown")).thenThrow(new DomainNotFoundException("unknown"));
        given().when().get("/calm/domains/unknown/controls/access-control/requirement/versions/1.0.0")
                .then().statusCode(404);
    }

    @Test
    void return_404_when_control_not_found_on_requirement_at_version() throws Exception {
        when(mockControlStore.getControlsForDomain("security")).thenReturn(Collections.emptyList());
        given().when().get("/calm/domains/security/controls/nonexistent/requirement/versions/1.0.0")
                .then().statusCode(404);
    }

    @Test
    void return_404_when_requirement_version_not_found() throws Exception {
        ControlDetail detail = new ControlDetail(5, "access-control", "Desc");
        when(mockControlStore.getControlsForDomain("security")).thenReturn(List.of(detail));
        when(mockControlStore.getRequirementForVersion("security", new NumericResourceId(5), "9.9.9"))
                .thenThrow(new ControlRequirementVersionNotFoundException());
        given().when().get("/calm/domains/security/controls/access-control/requirement/versions/9.9.9")
                .then().statusCode(404);
    }

    // =========================================================================
    // getConfigurationsForControlByName — error cases
    // =========================================================================

    @Test
    void return_404_when_domain_not_found_on_get_configurations() throws Exception {
        when(mockControlStore.getControlsForDomain("unknown")).thenThrow(new DomainNotFoundException("unknown"));
        given().when().get("/calm/domains/unknown/controls/access-control/configurations")
                .then().statusCode(404);
    }

    @Test
    void return_404_when_control_not_found_on_get_configurations() throws Exception {
        when(mockControlStore.getControlsForDomain("security")).thenReturn(Collections.emptyList());
        given().when().get("/calm/domains/security/controls/nonexistent/configurations")
                .then().statusCode(404);
    }

    // =========================================================================
    // getConfigurationVersionsByControlName — error cases
    // =========================================================================

    @Test
    void return_404_when_domain_not_found_on_get_config_versions() throws Exception {
        when(mockControlStore.getControlsForDomain("unknown")).thenThrow(new DomainNotFoundException("unknown"));
        given().when().get("/calm/domains/unknown/controls/access-control/configurations/my-cfg/versions")
                .then().statusCode(404);
    }

    @Test
    void return_404_when_control_not_found_on_get_config_versions() throws Exception {
        when(mockControlStore.getControlsForDomain("security")).thenReturn(Collections.emptyList());
        given().when().get("/calm/domains/security/controls/nonexistent/configurations/my-cfg/versions")
                .then().statusCode(404);
    }

    // =========================================================================
    // getConfigurationForVersionByControlName — error cases
    // =========================================================================

    @Test
    void return_404_when_domain_not_found_on_get_config_at_version() throws Exception {
        when(mockControlStore.getControlsForDomain("unknown")).thenThrow(new DomainNotFoundException("unknown"));
        given().when().get("/calm/domains/unknown/controls/access-control/configurations/my-cfg/versions/1.0.0")
                .then().statusCode(404);
    }

    @Test
    void return_404_when_control_not_found_on_get_config_at_version() throws Exception {
        when(mockControlStore.getControlsForDomain("security")).thenReturn(Collections.emptyList());
        given().when().get("/calm/domains/security/controls/nonexistent/configurations/my-cfg/versions/1.0.0")
                .then().statusCode(404);
    }

    @Test
    void return_404_when_config_not_found_on_get_config_at_version() throws Exception {
        ControlDetail detail = new ControlDetail(5, "access-control", "Desc");
        when(mockControlStore.getControlsForDomain("security")).thenReturn(List.of(detail));
        when(mockControlStore.getConfigurationDetailsForControl("security", new NumericResourceId(5)))
                .thenReturn(Collections.emptyList());
        given().when().get("/calm/domains/security/controls/access-control/configurations/nonexistent-cfg/versions/1.0.0")
                .then().statusCode(404);
    }

    @Test
    void return_404_when_config_version_not_found() throws Exception {
        ControlDetail detail = new ControlDetail(5, "access-control", "Desc");
        when(mockControlStore.getControlsForDomain("security")).thenReturn(List.of(detail));
        when(mockControlStore.getConfigurationDetailsForControl("security", new NumericResourceId(5)))
                .thenReturn(List.of(new ControlConfigDetail(10, "tls-config")));
        when(mockControlStore.getConfigurationForVersion("security", new NumericResourceId(5), new NumericResourceId(10), "9.9.9"))
                .thenThrow(new ControlConfigurationVersionNotFoundException());
        given().when().get("/calm/domains/security/controls/access-control/configurations/tls-config/versions/9.9.9")
                .then().statusCode(404);
    }

    // =========================================================================
    // handleControlRequirementPost — additional error cases (via path endpoint)
    // =========================================================================

    @Test
    void return_400_when_requirement_path_post_body_is_blank() {
        given().header("Content-Type", "application/json")
                .body("   ")
                .when().post("/calm/domains/security/controls/access-control/requirement/versions/1.0.0")
                .then().statusCode(400);
    }

    @Test
    void return_400_when_requirement_path_post_body_is_invalid_json() {
        given().header("Content-Type", "application/json")
                .body("{invalid-json")
                .when().post("/calm/domains/security/controls/access-control/requirement/versions/1.0.0")
                .then().statusCode(400).body(containsString("Cannot parse request body as JSON"));
    }

    @Test
    void return_409_when_requirement_version_already_exists() throws Exception {
        ControlDetail existing = new ControlDetail(5, "access-control", "Desc");
        when(mockControlStore.getControlsForDomain("security")).thenReturn(List.of(existing));
        doThrow(new ControlRequirementVersionExistsException()).when(mockControlStore)
                .createRequirementForVersion(eq("security"), eq(5), eq("2.0.0"), any(CreateControlRequirement.class));
        String body = "{\"$id\":\"http://localhost:8080/calm/domains/security/controls/access-control/requirement/versions/2.0.0\"}";
        given().header("Content-Type", "application/json")
                .body(body)
                .when().post("/calm/domains/security/controls/access-control/requirement/versions/2.0.0")
                .then().statusCode(409).body(containsString("already exists"));
    }

    @Test
    void return_404_when_control_not_found_adding_requirement_version() throws Exception {
        ControlDetail existing = new ControlDetail(5, "access-control", "Desc");
        when(mockControlStore.getControlsForDomain("security")).thenReturn(List.of(existing));
        doThrow(new ControlNotFoundException()).when(mockControlStore)
                .createRequirementForVersion(eq("security"), eq(5), eq("2.0.0"), any(CreateControlRequirement.class));
        String body = "{\"$id\":\"http://localhost:8080/calm/domains/security/controls/access-control/requirement/versions/2.0.0\"}";
        given().header("Content-Type", "application/json")
                .body(body)
                .when().post("/calm/domains/security/controls/access-control/requirement/versions/2.0.0")
                .then().statusCode(404);
    }

    // =========================================================================
    // handleControlConfigurationPost — additional error cases (via path endpoint)
    // =========================================================================

    @Test
    void return_400_when_config_path_post_body_is_blank() {
        given().header("Content-Type", "application/json")
                .body("   ")
                .when().post("/calm/domains/security/controls/access-control/configurations/my-cfg/versions/1.0.0")
                .then().statusCode(400);
    }

    @Test
    void return_400_when_config_path_post_body_is_invalid_json() {
        given().header("Content-Type", "application/json")
                .body("{invalid-json")
                .when().post("/calm/domains/security/controls/access-control/configurations/my-cfg/versions/1.0.0")
                .then().statusCode(400).body(containsString("Cannot parse request body as JSON"));
    }

    @Test
    void return_400_when_config_path_post_has_no_id() {
        given().header("Content-Type", "application/json")
                .body("{}")
                .when().post("/calm/domains/security/controls/access-control/configurations/my-cfg/versions/1.0.0")
                .then().statusCode(400).body(containsString("$id is required"));
    }

    @Test
    void return_400_when_config_path_post_id_mismatches_path() {
        String body = "{\"$id\":\"http://localhost:8080/calm/domains/security/controls/other-ctrl/configurations/my-cfg/versions/1.0.0\"}";
        given().header("Content-Type", "application/json")
                .body(body)
                .when().post("/calm/domains/security/controls/access-control/configurations/my-cfg/versions/1.0.0")
                .then().statusCode(400).body(containsString("does not match"));
    }

    @Test
    void return_400_when_config_path_post_first_version_is_not_1_0_0_for_new_config() throws Exception {
        ControlDetail control = new ControlDetail(5, "access-control", "Desc");
        when(mockControlStore.getControlsForDomain("security")).thenReturn(List.of(control));
        when(mockControlStore.getConfigurationDetailsForControl("security", new NumericResourceId(5)))
                .thenReturn(Collections.emptyList());
        String body = "{\"$id\":\"http://localhost:8080/calm/domains/security/controls/access-control/configurations/new-cfg/versions/2.0.0\"}";
        given().header("Content-Type", "application/json")
                .body(body)
                .when().post("/calm/domains/security/controls/access-control/configurations/new-cfg/versions/2.0.0")
                .then().statusCode(400).body(containsString("first version"));
    }

    @Test
    void return_409_when_config_version_already_exists() throws Exception {
        ControlDetail control = new ControlDetail(5, "access-control", "Desc");
        when(mockControlStore.getControlsForDomain("security")).thenReturn(List.of(control));
        when(mockControlStore.getConfigurationDetailsForControl("security", new NumericResourceId(5)))
                .thenReturn(List.of(new ControlConfigDetail(10, "tls-config")));
        doThrow(new ControlConfigurationVersionExistsException()).when(mockControlStore)
                .createConfigurationForVersion(eq("security"), eq(5), eq(10), eq("2.0.0"), any(CreateControlConfiguration.class));
        String body = "{\"$id\":\"http://localhost:8080/calm/domains/security/controls/access-control/configurations/tls-config/versions/2.0.0\"}";
        given().header("Content-Type", "application/json")
                .body(body)
                .when().post("/calm/domains/security/controls/access-control/configurations/tls-config/versions/2.0.0")
                .then().statusCode(409).body(containsString("already exists"));
    }

    @Test
    void return_404_when_config_not_found_adding_config_version() throws Exception {
        ControlDetail control = new ControlDetail(5, "access-control", "Desc");
        when(mockControlStore.getControlsForDomain("security")).thenReturn(List.of(control));
        when(mockControlStore.getConfigurationDetailsForControl("security", new NumericResourceId(5)))
                .thenReturn(List.of(new ControlConfigDetail(10, "tls-config")));
        doThrow(new ControlConfigurationNotFoundException()).when(mockControlStore)
                .createConfigurationForVersion(eq("security"), eq(5), eq(10), eq("2.0.0"), any(CreateControlConfiguration.class));
        String body = "{\"$id\":\"http://localhost:8080/calm/domains/security/controls/access-control/configurations/tls-config/versions/2.0.0\"}";
        given().header("Content-Type", "application/json")
                .body(body)
                .when().post("/calm/domains/security/controls/access-control/configurations/tls-config/versions/2.0.0")
                .then().statusCode(404);
    }

    @Test
    void return_404_when_domain_not_found_on_config_path_post() throws Exception {
        when(mockControlStore.getControlsForDomain("unknown")).thenThrow(new DomainNotFoundException("unknown"));
        String body = "{\"$id\":\"http://localhost:8080/calm/domains/unknown/controls/access-control/configurations/my-cfg/versions/1.0.0\"}";
        given().header("Content-Type", "application/json")
                .body(body)
                .when().post("/calm/domains/unknown/controls/access-control/configurations/my-cfg/versions/1.0.0")
                .then().statusCode(404);
    }

    @Test
    void return_404_when_control_not_found_on_config_path_post() throws Exception {
        when(mockControlStore.getControlsForDomain("security")).thenReturn(Collections.emptyList());
        String body = "{\"$id\":\"http://localhost:8080/calm/domains/security/controls/unknown-ctrl/configurations/my-cfg/versions/1.0.0\"}";
        given().header("Content-Type", "application/json")
                .body(body)
                .when().post("/calm/domains/security/controls/unknown-ctrl/configurations/my-cfg/versions/1.0.0")
                .then().statusCode(404);
    }

    // --- Snapshot version acceptance on namespace resource endpoints ---

    @Test
    void accept_a_snapshot_version_in_the_path() throws Exception {
        // Only checks the version is not rejected by validation. Mocking an existing mapping
        // and its versions lets the request reach the handler and complete the add-version
        // path, proving the -SNAPSHOT suffix passed the @Pattern check on {version}.
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("snapshot-arch")
                .setResourceType(ResourceType.ARCHITECTURE).setNumericId(20).build();
        when(mockMappingStore.getMapping("finos", ResourceType.ARCHITECTURE, "snapshot-arch")).thenReturn(existing);
        when(mockArchitectureStore.getArchitectureVersions(any(Architecture.class))).thenReturn(List.of("1.0.0"));

        given().header("Content-Type", "application/json")
                .body(versionedDoc("finos", "architectures", "snapshot-arch", "1.0.0-SNAPSHOT")).when()
                .post("/calm/namespaces/finos/architectures/snapshot-arch/versions/1.0.0-SNAPSHOT")
                .then().statusCode(not(400));
    }

    @Test
    void reject_a_lowercase_snapshot_suffix() {
        given().header("Content-Type", "application/json").body("{}").when()
                .post("/calm/namespaces/finos/architectures/test/versions/1.0.0-snapshot")
                .then().statusCode(400);
    }

    // --- Promotion: publishing a release deletes its snapshot ---

    private static final int PROMOTION_ARCHITECTURE_ID = 60;

    /** Sets up an existing architecture mapping whose only known version is {@code version}. */
    private void givenAnExistingArchitecture(String name, String version) throws Exception {
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId(name)
                .setResourceType(ResourceType.ARCHITECTURE).setNumericId(PROMOTION_ARCHITECTURE_ID).build();
        when(mockMappingStore.getMapping("finos", ResourceType.ARCHITECTURE, name)).thenReturn(existing);
        when(mockArchitectureStore.getArchitectureVersions(any(Architecture.class))).thenReturn(List.of(version));
    }

    private static String architectureBody(String name, String version) {
        return versionedDoc("finos", "architectures", name, version);
    }

    @Test
    void delete_the_snapshot_when_its_release_version_is_published() throws Exception {
        givenAnExistingArchitecture("test", "1.0.0-SNAPSHOT");

        given()
                .contentType("application/json")
                .body(architectureBody("test", "1.0.0"))
        .when()
                .post("/calm/namespaces/finos/architectures/test/versions/1.0.0")
        .then()
                .statusCode(201);

        verify(mockArchitectureStore).deleteArchitectureVersion("finos", PROMOTION_ARCHITECTURE_ID, "1.0.0-SNAPSHOT");
    }

    @Test
    void publish_a_release_normally_when_there_was_never_a_snapshot() throws Exception {
        // A release POST for a resource with no snapshot must be exactly the operation it was
        // before this feature, so no client needs promotion-specific code.
        givenAnExistingArchitecture("test", "1.0.0");

        given()
                .contentType("application/json")
                .body(architectureBody("test", "1.1.0"))
        .when()
                .post("/calm/namespaces/finos/architectures/test/versions/1.1.0")
        .then()
                .statusCode(201);

        verify(mockArchitectureStore, never()).deleteArchitectureVersion(any(), anyInt(), any());
    }

    @Test
    void still_publish_the_release_when_deleting_the_snapshot_fails() throws Exception {
        // Promotion is not atomic. The release is what the user asked for; a stranded
        // snapshot is recoverable, a lost release is not.
        givenAnExistingArchitecture("test", "1.0.0-SNAPSHOT");
        doThrow(new RuntimeException("mongo down"))
                .when(mockArchitectureStore).deleteArchitectureVersion(any(), anyInt(), any());

        given()
                .contentType("application/json")
                .body(architectureBody("test", "1.0.0"))
        .when()
                .post("/calm/namespaces/finos/architectures/test/versions/1.0.0")
        .then()
                .statusCode(201);
    }

    @Test
    void delete_the_snapshot_when_publishing_a_non_canonical_release_spelling() throws Exception {
        // VERSION_REGEX accepts several spellings of one version ("100" == "1.0.0"). The
        // release spelling must be canonicalised before it's compared against — and used to
        // delete — the canonically stored snapshot, or the snapshot is silently orphaned.
        givenAnExistingArchitecture("test", "1.0.0-SNAPSHOT");

        given()
                .contentType("application/json")
                .body(architectureBody("test", "100"))
        .when()
                .post("/calm/namespaces/finos/architectures/test/versions/100")
        .then()
                .statusCode(201);

        verify(mockArchitectureStore).deleteArchitectureVersion("finos", PROMOTION_ARCHITECTURE_ID, "1.0.0-SNAPSHOT");
    }

    @Test
    void write_the_release_before_deleting_its_snapshot() throws Exception {
        // Promotion is deliberately not atomic, and the order is load-bearing: reversing it
        // would delete the snapshot before knowing the release write succeeds.
        givenAnExistingArchitecture("test", "1.0.0-SNAPSHOT");

        given()
                .contentType("application/json")
                .body(architectureBody("test", "1.0.0"))
        .when()
                .post("/calm/namespaces/finos/architectures/test/versions/1.0.0")
        .then()
                .statusCode(201);

        InOrder order = inOrder(mockArchitectureStore);
        order.verify(mockArchitectureStore).createArchitectureForVersion(any(Architecture.class));
        order.verify(mockArchitectureStore).deleteArchitectureVersion("finos", PROMOTION_ARCHITECTURE_ID, "1.0.0-SNAPSHOT");
    }

    @Test
    void delete_the_snapshot_when_publishing_a_pattern_release() throws Exception {
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("promo-pattern")
                .setResourceType(ResourceType.PATTERN).setNumericId(61).build();
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "promo-pattern")).thenReturn(existing);
        when(mockPatternStore.getPatternVersions(any(Pattern.class))).thenReturn(List.of("1.0.0-SNAPSHOT"));

        given().header("Content-Type", "application/json")
                .body(versionedDoc("finos", "patterns", "promo-pattern", "1.0.0")).when()
                .post("/calm/namespaces/finos/patterns/promo-pattern/versions/1.0.0")
                .then().statusCode(201);

        verify(mockPatternStore).deletePatternVersion("finos", 61, "1.0.0-SNAPSHOT");
    }

    @Test
    void delete_the_snapshot_when_publishing_a_flow_release() throws Exception {
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("promo-flow")
                .setResourceType(ResourceType.FLOW).setNumericId(62).build();
        when(mockMappingStore.getMapping("finos", ResourceType.FLOW, "promo-flow")).thenReturn(existing);
        when(mockFlowStore.getFlowVersions(any(Flow.class))).thenReturn(List.of("1.0.0-SNAPSHOT"));

        given().header("Content-Type", "application/json")
                .body(versionedDoc("finos", "flows", "promo-flow", "1.0.0")).when()
                .post("/calm/namespaces/finos/flows/promo-flow/versions/1.0.0")
                .then().statusCode(201);

        verify(mockFlowStore).deleteFlowVersion("finos", 62, "1.0.0-SNAPSHOT");
    }

    @Test
    void delete_the_snapshot_when_publishing_a_standard_release() throws Exception {
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("promo-standard")
                .setResourceType(ResourceType.STANDARD).setNumericId(63).build();
        when(mockMappingStore.getMapping("finos", ResourceType.STANDARD, "promo-standard")).thenReturn(existing);
        when(mockStandardStore.getStandardVersions("finos", 63)).thenReturn(List.of("1.0.0-SNAPSHOT"));

        given().header("Content-Type", "application/json")
                .body(versionedDoc("finos", "standards", "promo-standard", "1.0.0")).when()
                .post("/calm/namespaces/finos/standards/promo-standard/versions/1.0.0")
                .then().statusCode(201);

        verify(mockStandardStore).deleteStandardVersion("finos", 63, "1.0.0-SNAPSHOT");
    }

    @Test
    void delete_the_snapshot_when_publishing_an_interface_release() throws Exception {
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("promo-interface")
                .setResourceType(ResourceType.INTERFACE).setNumericId(64).build();
        when(mockMappingStore.getMapping("finos", ResourceType.INTERFACE, "promo-interface")).thenReturn(existing);
        when(mockInterfaceStore.getInterfaceVersions("finos", 64)).thenReturn(List.of("1.0.0-SNAPSHOT"));

        given().header("Content-Type", "application/json")
                .body(versionedDoc("finos", "interfaces", "promo-interface", "1.0.0")).when()
                .post("/calm/namespaces/finos/interfaces/promo-interface/versions/1.0.0")
                .then().statusCode(201);

        verify(mockInterfaceStore).deleteInterfaceVersion("finos", 64, "1.0.0-SNAPSHOT");
    }

    // --- A new resource may start at a snapshot ---

    @Test
    void create_a_brand_new_resource_at_a_snapshot_version() throws Exception {
        // Iterating before the first publish is the main flow the feature exists for. The
        // "first version must be 1.0.0" rule is about the release version.
        when(mockMappingStore.getMapping("finos", ResourceType.ARCHITECTURE, "brand-new")).thenThrow(new MappingNotFoundException());
        when(mockMappingStore.createMapping(eq("finos"), eq("brand-new"), eq(ResourceType.ARCHITECTURE), eq(0)))
                .thenReturn(new ResourceMapping.ResourceMappingBuilder()
                        .setNamespace("finos").setCustomId("brand-new")
                        .setResourceType(ResourceType.ARCHITECTURE).setNumericId(0).build());
        Architecture arch = new Architecture.ArchitectureBuilder()
                .setNamespace("finos").setId(70).setVersion("1.0.0-SNAPSHOT").setArchitecture("{}").build();
        when(mockArchitectureStore.createArchitectureForNamespace(any(Architecture.class))).thenReturn(arch);

        given()
                .contentType("application/json")
                .body(architectureBody("brand-new", "1.0.0-SNAPSHOT"))
        .when()
                .post("/calm/namespaces/finos/architectures/brand-new/versions/1.0.0-SNAPSHOT")
        .then()
                .statusCode(201)
                .header("Location", containsString("/versions/1.0.0-SNAPSHOT"));
    }

    @Test
    void refuse_a_brand_new_resource_at_a_later_snapshot_version() throws Exception {
        // The release-version rule still applies: 2.0.0-SNAPSHOT is not a first version.
        when(mockMappingStore.getMapping("finos", ResourceType.ARCHITECTURE, "brand-new")).thenThrow(new MappingNotFoundException());

        given()
                .contentType("application/json")
                .body(architectureBody("brand-new", "2.0.0-SNAPSHOT"))
        .when()
                .post("/calm/namespaces/finos/architectures/brand-new/versions/2.0.0-SNAPSHOT")
        .then()
                .statusCode(400)
                .body(containsString("first version of a resource must be 1.0.0"));
    }

    @Test
    void accept_a_non_canonically_spelled_first_snapshot() throws Exception {
        // VERSION_REGEX accepts several spellings of one version ("100" == "1.0.0"), and the
        // guard must canonicalise the release spelling before comparing it against "1.0.0" —
        // releaseVersion alone leaves "100-SNAPSHOT" as "100", which would be wrongly refused.
        when(mockMappingStore.getMapping("finos", ResourceType.ARCHITECTURE, "brand-new-2")).thenThrow(new MappingNotFoundException());
        when(mockMappingStore.createMapping(eq("finos"), eq("brand-new-2"), eq(ResourceType.ARCHITECTURE), eq(0)))
                .thenReturn(new ResourceMapping.ResourceMappingBuilder()
                        .setNamespace("finos").setCustomId("brand-new-2")
                        .setResourceType(ResourceType.ARCHITECTURE).setNumericId(0).build());
        Architecture arch = new Architecture.ArchitectureBuilder()
                .setNamespace("finos").setId(71).setVersion("100-SNAPSHOT").setArchitecture("{}").build();
        when(mockArchitectureStore.createArchitectureForNamespace(any(Architecture.class))).thenReturn(arch);

        given()
                .contentType("application/json")
                .body(architectureBody("brand-new-2", "100-SNAPSHOT"))
        .when()
                .post("/calm/namespaces/finos/architectures/brand-new-2/versions/100-SNAPSHOT")
        .then()
                .statusCode(201)
                .header("Location", containsString("/versions/1.0.0-SNAPSHOT"));
    }

    @Test
    void thread_the_requested_snapshot_version_into_the_architecture_passed_to_the_store() throws Exception {
        // The stores no longer always initialise the first version as 1.0.0 — the requested
        // version must actually reach the store, not a hardcoded literal.
        when(mockMappingStore.getMapping("finos", ResourceType.ARCHITECTURE, "brand-new-3")).thenThrow(new MappingNotFoundException());
        when(mockMappingStore.createMapping(eq("finos"), eq("brand-new-3"), eq(ResourceType.ARCHITECTURE), eq(0)))
                .thenReturn(new ResourceMapping.ResourceMappingBuilder()
                        .setNamespace("finos").setCustomId("brand-new-3")
                        .setResourceType(ResourceType.ARCHITECTURE).setNumericId(0).build());
        Architecture arch = new Architecture.ArchitectureBuilder()
                .setNamespace("finos").setId(72).setVersion("1.0.0-SNAPSHOT").setArchitecture("{}").build();
        ArgumentCaptor<Architecture> captor = ArgumentCaptor.forClass(Architecture.class);
        when(mockArchitectureStore.createArchitectureForNamespace(captor.capture())).thenReturn(arch);

        given()
                .contentType("application/json")
                .body(architectureBody("brand-new-3", "1.0.0-SNAPSHOT"))
        .when()
                .post("/calm/namespaces/finos/architectures/brand-new-3/versions/1.0.0-SNAPSHOT")
        .then()
                .statusCode(201);

        assertThat("the requested version must reach the store, not a hardcoded 1.0.0",
                captor.getValue().getDotVersion(), is("1.0.0-SNAPSHOT"));
    }

    // --- Audit: promotion must not clobber the release write's own audit row ---

    /** The most recently recorded {@link AuditLogEntry} passed to {@code AuditService.record}. */
    private AuditLogEntry lastRecordedAuditEntry() {
        ArgumentCaptor<AuditLogEntry> captor = ArgumentCaptor.forClass(AuditLogEntry.class);
        verify(mockAuditService, atLeastOnce()).record(captor.capture());
        List<AuditLogEntry> entries = captor.getAllValues();
        return entries.get(entries.size() - 1);
    }

    @Test
    void keep_the_releases_own_audit_row_when_promotion_deletes_a_snapshot() throws Exception {
        // AuditRequestFilter records exactly one row per request. deleteSnapshotForVersion must
        // NOT stage a DELETE for the snapshot it removes, or it would overwrite the release
        // write's own row — leaving no record of the release itself. The release write is the
        // durable event; the snapshot delete is cleanup of the same request.
        givenAnExistingArchitecture("test", "1.0.0-SNAPSHOT");

        given()
            .contentType("application/json")
            .body(architectureBody("test", "1.0.0"))
        .when()
            .post("/calm/namespaces/finos/architectures/test/versions/1.0.0")
        .then()
            .statusCode(201);

        AuditLogEntry entry = lastRecordedAuditEntry();
        assertThat(entry.getAction(), is(not(AuditAction.DELETE)));
        assertThat(entry.getVersion(), is("1.0.0"));
    }

    // --- Snapshot scope: generic POST /calm accepts it for namespace resources, but domain
    // --- controls (out of scope for this feature) must keep rejecting it.

    @Test
    void accept_a_snapshot_id_for_a_namespace_resource_via_generic_post() throws Exception {
        // The $id-driven POST /calm is a separate validation path (CalmDocumentParser#parseCanonicalId)
        // from the path-driven POST .../versions/{version} (which already accepted snapshots).
        // The two must agree on what's a valid version.
        when(mockMappingStore.getMapping("finos", ResourceType.ARCHITECTURE, "snap-generic"))
                .thenThrow(new MappingNotFoundException());
        when(mockMappingStore.createMapping(eq("finos"), eq("snap-generic"), eq(ResourceType.ARCHITECTURE), eq(0)))
                .thenReturn(new ResourceMapping.ResourceMappingBuilder()
                        .setNamespace("finos").setCustomId("snap-generic")
                        .setResourceType(ResourceType.ARCHITECTURE).setNumericId(80).build());
        Architecture arch = new Architecture.ArchitectureBuilder()
                .setNamespace("finos").setId(80).setVersion("1.0.0-SNAPSHOT").setArchitecture("{}").build();
        when(mockArchitectureStore.createArchitectureForNamespace(any(Architecture.class))).thenReturn(arch);

        given().header("Content-Type", "application/json")
                .body(versionedDoc("finos", "architectures", "snap-generic", "1.0.0-SNAPSHOT")).when()
                .post("/calm")
                .then().statusCode(201)
                .header("Location", containsString("/versions/1.0.0-SNAPSHOT"));
    }

    @Test
    void record_a_snapshot_overwrite_via_generic_post_as_an_update_not_a_create() throws Exception {
        // Now that the generic /calm endpoint can reach a snapshot at all (the fix above),
        // this exercises the addNewVersion overwrite branch's AuditRequestFilter.restageAction
        // call through the ONE endpoint that both accepts snapshots AND stages a context
        // (createResourceFromDocument stages CREATE; the specific-version-path endpoint never
        // stages anything at all, so it can't exercise this).
        givenAnExistingArchitecture("test", "2.0.0-SNAPSHOT");

        given()
            .contentType("application/json")
            .body(architectureBody("test", "2.0.0-SNAPSHOT"))
        .when()
            .post("/calm")
        .then()
            .statusCode(200);

        assertThat(lastRecordedAuditEntry().getAction(), is(AuditAction.UPDATE));
    }

    @Test
    void still_reject_a_snapshot_id_for_a_control_requirement_via_generic_post() throws Exception {
        // Domain controls are deliberately out of snapshot scope — validateVersion (a
        // different check from parseCanonicalId's) must keep rejecting -SNAPSHOT here.
        //
        // The control is mocked as already EXISTING so that, if validateVersion's own gate
        // were ever bypassed, the request would fall through to the "add a version to an
        // existing control" success path (201) rather than coincidentally hitting the
        // unrelated "a new control's first version must be 1.0.0" 400 — isolating this test
        // to the version-format check it's meant to pin.
        when(mockControlStore.getControlsForDomain("security"))
                .thenReturn(List.of(new ControlDetail(5, "my-ctrl", "Desc")));

        String body = "{\"$id\":\"http://localhost:8080/calm/domains/security/controls/my-ctrl/requirement/versions/1.0.0-SNAPSHOT\"}";
        given().header("Content-Type", "application/json")
                .body(body)
                .when().post("/calm")
                .then().statusCode(400);
    }

    @Test
    void still_reject_a_snapshot_id_for_a_control_configuration_via_generic_post() throws Exception {
        // Same isolation rationale as the requirement test above: mock both the control and
        // the configuration as already existing.
        when(mockControlStore.getControlsForDomain("security"))
                .thenReturn(List.of(new ControlDetail(5, "my-ctrl", "Desc")));
        when(mockControlStore.getConfigurationDetailsForControl("security", new NumericResourceId(5)))
                .thenReturn(List.of(new ControlConfigDetail(10, "my-cfg")));

        String body = "{\"$id\":\"http://localhost:8080/calm/domains/security/controls/my-ctrl/configurations/my-cfg/versions/1.0.0-SNAPSHOT\"}";
        given().header("Content-Type", "application/json")
                .body(body)
                .when().post("/calm")
                .then().statusCode(400);
    }

    // --- Timelines ---

    @Test
    void return_201_when_creating_a_new_timeline_resource() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.TIMELINE, "my-timeline")).thenThrow(new MappingNotFoundException());
        when(mockMappingStore.createMapping(eq("finos"), eq("my-timeline"), eq(ResourceType.TIMELINE), eq(0)))
                .thenReturn(new ResourceMapping.ResourceMappingBuilder()
                        .setNamespace("finos").setCustomId("my-timeline")
                        .setResourceType(ResourceType.TIMELINE).setNumericId(0).build());
        Timeline timeline = new Timeline.TimelineBuilder()
                .setNamespace("finos").setId(6).setVersion("1.0.0").setTimeline("{}").build();
        when(mockTimelineStore.createTimelineForNamespace(any(CreateTimelineRequest.class), eq("finos"), eq("1.0.0"))).thenReturn(timeline);

        given().header("Content-Type", "application/json").body(versionedDoc("finos", "timelines", "my-timeline", "1.0.0")).when()
                .post("/calm")
                .then().statusCode(201)
                .header("Location", containsString("/calm/namespaces/finos/timelines/my-timeline/versions/1.0.0"));

        verify(mockMappingStore).updateMappingNumericId("finos", ResourceType.TIMELINE, "my-timeline", 6);
    }

    @Test
    void return_201_when_adding_explicit_version_to_existing_timeline() throws Exception {
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("my-timeline")
                .setResourceType(ResourceType.TIMELINE).setNumericId(6).build();
        when(mockMappingStore.getMapping("finos", ResourceType.TIMELINE, "my-timeline")).thenReturn(existing);
        when(mockTimelineStore.getTimelineVersions(any(Timeline.class))).thenReturn(List.of("1.0.0"));

        given().header("Content-Type", "application/json").body(versionedDoc("finos", "timelines", "my-timeline", "2.0.0")).when()
                .post("/calm")
                .then().statusCode(201)
                .header("Location", containsString("/calm/namespaces/finos/timelines/my-timeline/versions/2.0.0"));

        verify(mockTimelineStore).createTimelineForVersion(any(Timeline.class));
    }

    @Test
    void overwrite_a_timeline_snapshot_that_already_exists() throws Exception {
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("snap-timeline")
                .setResourceType(ResourceType.TIMELINE).setNumericId(50).build();
        when(mockMappingStore.getMapping("finos", ResourceType.TIMELINE, "snap-timeline")).thenReturn(existing);
        when(mockTimelineStore.getTimelineVersions(any(Timeline.class))).thenReturn(List.of("2.0.0-SNAPSHOT"));

        given().header("Content-Type", "application/json")
                .body(versionedDoc("finos", "timelines", "snap-timeline", "2.0.0-SNAPSHOT")).when()
                .post("/calm/namespaces/finos/timelines/snap-timeline/versions/2.0.0-SNAPSHOT")
                .then().statusCode(200);

        verify(mockTimelineStore).updateTimelineForVersion(any(Timeline.class));
        verify(mockTimelineStore, never()).createTimelineForVersion(any(Timeline.class));
    }

    @Test
    void delete_the_snapshot_when_publishing_a_timeline_release() throws Exception {
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("promo-timeline")
                .setResourceType(ResourceType.TIMELINE).setNumericId(65).build();
        when(mockMappingStore.getMapping("finos", ResourceType.TIMELINE, "promo-timeline")).thenReturn(existing);
        when(mockTimelineStore.getTimelineVersions(any(Timeline.class))).thenReturn(List.of("1.0.0-SNAPSHOT"));

        given().header("Content-Type", "application/json")
                .body(versionedDoc("finos", "timelines", "promo-timeline", "1.0.0")).when()
                .post("/calm/namespaces/finos/timelines/promo-timeline/versions/1.0.0")
                .then().statusCode(201);

        verify(mockTimelineStore).deleteTimelineVersion("finos", 65, "1.0.0-SNAPSHOT");
    }

    @Test
    void return_200_with_timeline_version_list() throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("my-timeline")
                .setResourceType(ResourceType.TIMELINE).setNumericId(6).build();
        when(mockMappingStore.getMapping("finos", ResourceType.TIMELINE, "my-timeline")).thenReturn(mapping);
        when(mockTimelineStore.getTimelineVersions(anyString(), any(ResourceId.class))).thenReturn(List.of("1.0.0", "1.1.0"));

        given().when().get("/calm/namespaces/finos/timelines/my-timeline/versions")
                .then().statusCode(200)
                .body("values", hasSize(2))
                .body("values[0]", is("1.0.0"))
                .body("values[1]", is("1.1.0"));
    }

    @Test
    void return_404_when_timeline_not_found_on_list_versions() throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("missing-timeline")
                .setResourceType(ResourceType.TIMELINE).setNumericId(6).build();
        when(mockMappingStore.getMapping("finos", ResourceType.TIMELINE, "missing-timeline")).thenReturn(mapping);
        when(mockTimelineStore.getTimelineVersions(anyString(), any(ResourceId.class))).thenThrow(new TimelineNotFoundException());

        given().when().get("/calm/namespaces/finos/timelines/missing-timeline/versions")
                .then().statusCode(404).body(containsString("missing-timeline"));
    }

    @Test
    void return_200_for_specific_timeline_version() throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("my-timeline")
                .setResourceType(ResourceType.TIMELINE).setNumericId(6).build();
        when(mockMappingStore.getMapping("finos", ResourceType.TIMELINE, "my-timeline")).thenReturn(mapping);
        when(mockTimelineStore.getTimelineForVersion(anyString(), any(ResourceId.class), anyString())).thenReturn("{\"v\": \"1.0.0\"}");

        given().when().get("/calm/namespaces/finos/timelines/my-timeline/versions/1.0.0")
                .then().statusCode(200).body(containsString("1.0.0"));
    }

    @Test
    void return_404_when_timeline_not_found_on_get_version() throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("missing-timeline")
                .setResourceType(ResourceType.TIMELINE).setNumericId(6).build();
        when(mockMappingStore.getMapping("finos", ResourceType.TIMELINE, "missing-timeline")).thenReturn(mapping);
        when(mockTimelineStore.getTimelineForVersion(anyString(), any(ResourceId.class), anyString())).thenThrow(new TimelineNotFoundException());

        given().when().get("/calm/namespaces/finos/timelines/missing-timeline/versions/1.0.0")
                .then().statusCode(404).body(containsString("missing-timeline"));
    }

    @Test
    void return_404_when_timeline_version_not_found_on_get_version() throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("my-timeline")
                .setResourceType(ResourceType.TIMELINE).setNumericId(6).build();
        when(mockMappingStore.getMapping("finos", ResourceType.TIMELINE, "my-timeline")).thenReturn(mapping);
        when(mockTimelineStore.getTimelineForVersion(anyString(), any(ResourceId.class), anyString())).thenThrow(new TimelineVersionNotFoundException());

        given().when().get("/calm/namespaces/finos/timelines/my-timeline/versions/9.9.9")
                .then().statusCode(404);
    }

    @Test
    void return_400_when_a_timeline_has_no_title() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.TIMELINE, "no-title-timeline"))
                .thenThrow(new MappingNotFoundException());
        String body = "{\"$id\":\"http://localhost:8080/calm/namespaces/finos/timelines/no-title-timeline/versions/1.0.0\","
                + "\"moments\":[],\"metadata\":{\"title\":\"Nested Title\"}}";

        given().header("Content-Type", "application/json").body(body).when()
                .post("/calm")
                .then().statusCode(400).body(containsString("'title' is required"));
        verify(mockTimelineStore, never()).createTimelineForNamespace(any(CreateTimelineRequest.class), anyString(), anyString());
    }

    @Test
    void return_200_with_all_timelines_for_namespace() throws Exception {
        ResourceMapping m1 = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("arch-timeline")
                .setResourceType(ResourceType.TIMELINE).setNumericId(1).build();
        ResourceMapping m2 = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("payments-timeline")
                .setResourceType(ResourceType.TIMELINE).setNumericId(2).build();
        when(mockMappingStore.listMappings("finos", ResourceType.TIMELINE)).thenReturn(List.of(m1, m2));

        given().when().get("/calm/namespaces/finos/timelines")
                .then().statusCode(200)
                .body("values", hasSize(2))
                .body("values[0].customId", equalTo("arch-timeline"))
                .body("values[1].customId", equalTo("payments-timeline"));
    }

    // --- write stamps (#3912) ---

    private static final WriteStamps STAMPS =
            new WriteStamps("2026-11-30T10:15:30.123Z", "alice", "2026-11-30T11:15:30.000Z", "bob");

    private void givenAStampedPattern() throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("stamped").setResourceType(ResourceType.PATTERN).setNumericId(1).build();
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "stamped")).thenReturn(mapping);
        when(mockPatternStore.getPatternVersions(anyString(), any(ResourceId.class))).thenReturn(List.of("1.0.0"));
        when(mockPatternStore.getPatternForVersion(anyString(), any(ResourceId.class), anyString()))
                .thenReturn(versionedDoc("finos", "patterns", "stamped", "1.0.0"));
        when(mockWriteStamps.getVersionStamps(eq(StampedFamily.PATTERN), isNull(), eq("finos"), any(ResourceId.class)))
                .thenReturn(Map.of("1.0.0", STAMPS));
        when(mockWriteStamps.getVersionStamps(eq(StampedFamily.PATTERN), isNull(), eq("finos"), any(ResourceId.class),
                eq("1.0.0"))).thenReturn(STAMPS);
        when(mockWriteStamps.getCachedVersionStamps(eq(StampedFamily.PATTERN), isNull(), eq("finos"),
                any(ResourceId.class), eq("1.0.0"))).thenReturn(STAMPS);
        when(mockResourceMetadata.getVersionMetadata(eq(StampedFamily.PATTERN), isNull(), eq("finos"),
                any(ResourceId.class), eq("1.0.0"))).thenReturn(ItemMetadata.ofDocument(MetadataState.EMPTY));
        when(mockResourceMetadata.getDocumentMetadata(eq(StampedFamily.PATTERN), isNull(), eq("finos"),
                any(ResourceId.class))).thenReturn(ItemMetadata.ofDocument(MetadataState.EMPTY));
    }

    private static final String MERGE_PATCH = "application/merge-patch+json";
    private static final ItemMetadata ARCHIVED_ITEM = new ItemMetadata(ArchiveStatus.ARCHIVED, java.util.Map.of("owner", "team"),
            "2026-12-01T10:00:00.000Z", "carol", ItemMetadata.VIA_VERSION);

    @Test
    void return_the_status_user_data_and_archive_fields_of_a_version_of_a_named_resource() throws Exception {
        givenAStampedPattern();
        when(mockResourceMetadata.getVersionMetadata(eq(StampedFamily.PATTERN), isNull(), eq("finos"),
                any(ResourceId.class), eq("1.0.0"))).thenReturn(ARCHIVED_ITEM);

        given().when().get("/calm/namespaces/finos/patterns/stamped/versions/1.0.0/metadata")
                .then().statusCode(200)
                .body("status", is("ARCHIVED"))
                .body("user.owner", is("team"))
                .body("calm.archivedBy", is("carol"))
                .body("calm.archivedVia", is("version"))
                .body("calm.createdBy", is("alice"));
    }

    @Test
    void return_the_metadata_of_a_named_resource() throws Exception {
        givenAStampedPattern();

        given().when().get("/calm/namespaces/finos/patterns/stamped/metadata")
                .then().statusCode(200)
                .body("status", is("ACTIVE"));
    }

    @Test
    void patch_the_metadata_of_a_named_resource() throws Exception {
        givenAStampedPattern();
        when(mockResourceMetadata.patchDocumentMetadata(eq(StampedFamily.PATTERN), isNull(), eq("finos"),
                any(ResourceId.class), any(MetadataPatch.class))).thenReturn(true);

        given().contentType(MERGE_PATCH).body("{\"status\":\"ARCHIVED\"}")
                .when().patch("/calm/namespaces/finos/patterns/stamped/metadata")
                .then().statusCode(200);

        ArgumentCaptor<MetadataPatch> patch = ArgumentCaptor.forClass(MetadataPatch.class);
        verify(mockResourceMetadata).patchDocumentMetadata(eq(StampedFamily.PATTERN), isNull(), eq("finos"),
                any(ResourceId.class), patch.capture());
        assertThat(patch.getValue().status(), is(ArchiveStatus.ARCHIVED));
    }

    @Test
    void patch_the_metadata_of_a_version_of_a_named_resource() throws Exception {
        givenAStampedPattern();
        when(mockResourceMetadata.patchVersionMetadata(eq(StampedFamily.PATTERN), isNull(), eq("finos"),
                any(ResourceId.class), eq("1.0.0"), any(MetadataPatch.class))).thenReturn(true);
        when(mockResourceMetadata.getVersionMetadata(eq(StampedFamily.PATTERN), isNull(), eq("finos"),
                any(ResourceId.class), eq("1.0.0"))).thenReturn(ARCHIVED_ITEM);

        given().contentType(MERGE_PATCH).body("{\"user\":{\"owner\":\"team\"}}")
                .when().patch("/calm/namespaces/finos/patterns/stamped/versions/1.0.0/metadata")
                .then().statusCode(200)
                .body("status", is("ARCHIVED"));
    }

    @Test
    void refuse_a_patch_of_a_named_resource_that_is_not_a_merge_patch_or_sets_a_key_hub_owns() throws Exception {
        givenAStampedPattern();

        given().contentType("application/json").body("{\"status\":\"ARCHIVED\"}")
                .when().patch("/calm/namespaces/finos/patterns/stamped/metadata").then().statusCode(415);
        given().contentType(MERGE_PATCH).body("{\"calm\":{}}")
                .when().patch("/calm/namespaces/finos/patterns/stamped/metadata").then().statusCode(400);
        verify(mockResourceMetadata, never()).patchDocumentMetadata(any(), any(), any(), any(), any());
    }

    @Test
    void answer_404_to_a_metadata_patch_of_a_named_resource_that_does_not_exist() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "missing")).thenThrow(new MappingNotFoundException());

        given().contentType(MERGE_PATCH).body("{\"status\":\"ARCHIVED\"}")
                .when().patch("/calm/namespaces/finos/patterns/missing/metadata").then().statusCode(404);
    }

    @Test
    void list_the_versions_of_a_named_resource_with_their_stamps_when_detail_is_set() throws Exception {
        givenAStampedPattern();

        given().when().get("/calm/namespaces/finos/patterns/stamped/versions?detail=true")
                .then().statusCode(200)
                .body("values[0].version", is("1.0.0"))
                .body("values[0].createdBy", is("alice"))
                .body("values[0].updatedBy", is("bob"));
    }

    @Test
    void send_last_modified_with_a_version_of_a_named_resource() throws Exception {
        givenAStampedPattern();

        given().when().get("/calm/namespaces/finos/patterns/stamped/versions/1.0.0")
                .then().statusCode(200)
                .header("Last-Modified", "Mon, 30 Nov 2026 11:15:30 GMT");
    }

    @Test
    void return_the_stamps_of_a_version_of_a_named_resource_under_the_calm_key() throws Exception {
        givenAStampedPattern();

        given().when().get("/calm/namespaces/finos/patterns/stamped/versions/1.0.0/metadata")
                .then().statusCode(200)
                .body("calm.createdBy", is("alice"))
                .body("calm.updateDateTime", is("2026-11-30T11:15:30.000Z"));
    }

    @Test
    void answer_a_metadata_request_for_a_missing_named_version_as_the_version_request() throws Exception {
        givenAStampedPattern();
        when(mockPatternStore.getPatternForVersion(anyString(), any(ResourceId.class), anyString()))
                .thenThrow(new PatternVersionNotFoundException());

        given().when().get("/calm/namespaces/finos/patterns/stamped/versions/2.0.0/metadata")
                .then().statusCode(404)
                .body(containsString("Invalid version provided"));
    }

    @Test
    void answer_404_when_the_mapping_is_removed_between_the_version_read_and_the_metadata_read() throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("removed").setResourceType(ResourceType.PATTERN).setNumericId(1).build();
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "removed"))
                .thenReturn(mapping)
                .thenThrow(new MappingNotFoundException());
        when(mockPatternStore.getPatternForVersion(anyString(), any(ResourceId.class), anyString()))
                .thenReturn(versionedDoc("finos", "patterns", "removed", "1.0.0"));

        given().when().get("/calm/namespaces/finos/patterns/removed/versions/1.0.0/metadata")
                .then().statusCode(404)
                .body(containsString("Resource not found: removed"));
    }

    private void givenAPatternNamed(String name) throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId(name).setResourceType(ResourceType.PATTERN).setNumericId(1).build();
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, name)).thenReturn(mapping);
    }

    @Test
    void answer_400_when_the_store_refuses_the_resource_id_on_list_versions() throws Exception {
        givenAPatternNamed("bad-id");
        when(mockPatternStore.getPatternVersions(anyString(), any(ResourceId.class)))
                .thenThrow(new InvalidResourceIdException("Invalid resource id"));

        given().when().get("/calm/namespaces/finos/patterns/bad-id/versions").then().statusCode(400);
    }

    @Test
    void answer_404_when_the_resource_id_is_ambiguous_on_list_versions() throws Exception {
        givenAPatternNamed("two-files");
        when(mockPatternStore.getPatternVersions(anyString(), any(ResourceId.class)))
                .thenThrow(new AmbiguousResourceIdException("Two files match"));

        given().when().get("/calm/namespaces/finos/patterns/two-files/versions").then().statusCode(404);
    }

    @Test
    void answer_400_when_the_store_refuses_the_resource_id_on_get_version() throws Exception {
        givenAPatternNamed("bad-id");
        when(mockPatternStore.getPatternForVersion(anyString(), any(ResourceId.class), anyString()))
                .thenThrow(new InvalidResourceIdException("Invalid resource id"));

        given().when().get("/calm/namespaces/finos/patterns/bad-id/versions/1.0.0").then().statusCode(400);
    }

    @Test
    void answer_404_when_the_resource_id_is_ambiguous_on_get_version() throws Exception {
        givenAPatternNamed("two-files");
        when(mockPatternStore.getPatternForVersion(anyString(), any(ResourceId.class), anyString()))
                .thenThrow(new AmbiguousResourceIdException("Two files match"));

        given().when().get("/calm/namespaces/finos/patterns/two-files/versions/1.0.0").then().statusCode(404);
    }

    // --- archived items on the name-based list routes ---

    @Test
    void leave_out_archived_named_resources_unless_asked() throws Exception {
        ResourceMapping kept = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("api-gateway")
                .setResourceType(ResourceType.PATTERN).setNumericId(1).build();
        ResourceMapping archived = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("event-bus")
                .setResourceType(ResourceType.PATTERN).setNumericId(2).build();
        when(mockMappingStore.listMappings("finos", ResourceType.PATTERN)).thenReturn(List.of(kept, archived));
        when(mockResourceMetadata.archivedDocumentIds(StampedFamily.PATTERN, null, "finos")).thenReturn(java.util.Set.of("2"));

        given().when().get("/calm/namespaces/finos/patterns").then().statusCode(200).body("values", hasSize(1));
        given().when().get("/calm/namespaces/finos/patterns?includeArchived=true").then().statusCode(200)
                .body("values", hasSize(2));
    }

    @Test
    void leave_out_archived_versions_of_a_named_resource_unless_asked() throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("api-gateway")
                .setResourceType(ResourceType.PATTERN).setNumericId(1).build();
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "api-gateway")).thenReturn(mapping);
        when(mockPatternStore.getPatternVersions(anyString(), any(ResourceId.class))).thenReturn(List.of("1.0.0", "1.1.0"));
        when(mockResourceMetadata.hiddenVersions(eq(StampedFamily.PATTERN), isNull(), eq("finos"), any(ResourceId.class)))
                .thenReturn(java.util.Set.of("1.1.0"));

        given().when().get("/calm/namespaces/finos/patterns/api-gateway/versions").then().statusCode(200)
                .body("values", hasSize(1)).body("values[0]", is("1.0.0"));
        given().when().get("/calm/namespaces/finos/patterns/api-gateway/versions?includeArchived=true").then()
                .statusCode(200).body("values", hasSize(2));
    }

    @Test
    void leave_out_archived_controls_unless_asked() throws Exception {
        when(mockControlStore.getControlsForDomain("security")).thenReturn(List.of(
                new ControlDetail(1, "access-control", "Ensure access control"),
                new ControlDetail(2, "encryption", "Encrypt data")));
        when(mockResourceMetadata.archivedDocumentIds(StampedFamily.CONTROL_REQUIREMENT, null, "security"))
                .thenReturn(java.util.Set.of("2"));

        given().when().get("/calm/domains/security/controls").then().statusCode(200)
                .body("values", hasSize(1)).body("values[0].name", equalTo("access-control"));
        given().when().get("/calm/domains/security/controls?includeArchived=true").then().statusCode(200)
                .body("values", hasSize(2));
    }

    @Test
    void leave_out_archived_requirement_versions_of_a_named_control_unless_asked() throws Exception {
        when(mockControlStore.getControlsForDomain("security"))
                .thenReturn(List.of(new ControlDetail(5, "access-control", "Desc")));
        when(mockControlStore.getRequirementVersions("security", new NumericResourceId(5)))
                .thenReturn(List.of("1.0.0", "2.0.0"));
        when(mockResourceMetadata.hiddenVersions(eq(StampedFamily.CONTROL_REQUIREMENT), isNull(), eq("security"),
                any(ResourceId.class))).thenReturn(java.util.Set.of("2.0.0"));

        given().when().get("/calm/domains/security/controls/access-control/requirement/versions").then().statusCode(200)
                .body("values", hasSize(1)).body("values[0]", is("1.0.0"));
        given().when().get("/calm/domains/security/controls/access-control/requirement/versions?includeArchived=true")
                .then().statusCode(200).body("values", hasSize(2));
    }

    @Test
    void leave_out_archived_configurations_of_a_named_control_unless_asked() throws Exception {
        when(mockControlStore.getControlsForDomain("security"))
                .thenReturn(List.of(new ControlDetail(5, "access-control", "Desc")));
        when(mockControlStore.getConfigurationDetailsForControl("security", new NumericResourceId(5))).thenReturn(List.of(
                new ControlConfigDetail(10, "encryption-config"), new ControlConfigDetail(20, "tls-config")));
        when(mockResourceMetadata.archivedDocumentIds(StampedFamily.CONTROL_CONFIGURATION, null, "security::5"))
                .thenReturn(java.util.Set.of("20"));

        given().when().get("/calm/domains/security/controls/access-control/configurations").then().statusCode(200)
                .body("values", hasSize(1)).body("values[0].name", equalTo("encryption-config"));
        given().when().get("/calm/domains/security/controls/access-control/configurations?includeArchived=true").then()
                .statusCode(200).body("values", hasSize(2));
    }

    @Test
    void leave_out_archived_versions_of_a_named_configuration_unless_asked() throws Exception {
        when(mockControlStore.getControlsForDomain("security"))
                .thenReturn(List.of(new ControlDetail(5, "access-control", "Desc")));
        when(mockControlStore.getConfigurationDetailsForControl("security", new NumericResourceId(5)))
                .thenReturn(List.of(new ControlConfigDetail(10, "encryption-config")));
        when(mockControlStore.getConfigurationVersions("security", new NumericResourceId(5), new NumericResourceId(10)))
                .thenReturn(List.of("1.0.0", "2.0.0"));
        when(mockResourceMetadata.hiddenVersions(eq(StampedFamily.CONTROL_CONFIGURATION), isNull(), eq("security::5"),
                any(ResourceId.class))).thenReturn(java.util.Set.of("2.0.0"));

        String path = "/calm/domains/security/controls/access-control/configurations/encryption-config/versions";
        given().when().get(path).then().statusCode(200).body("values", hasSize(1)).body("values[0]", is("1.0.0"));
        given().when().get(path + "?includeArchived=true").then().statusCode(200).body("values", hasSize(2));
    }

    @Test
    void pass_over_an_archived_version_when_the_latest_of_a_named_resource_is_asked_for() throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("my-arch")
                .setResourceType(ResourceType.ARCHITECTURE).setNumericId(2).build();
        when(mockMappingStore.getMapping("finos", ResourceType.ARCHITECTURE, "my-arch")).thenReturn(mapping);
        when(mockArchitectureStore.getArchitectureVersions(anyString(), any(ResourceId.class)))
                .thenReturn(List.of("1.0.0", "2.0.0"));
        when(mockArchitectureStore.getArchitectureForVersion(anyString(), any(ResourceId.class), eq("1.0.0")))
                .thenReturn("{\"v\": \"1.0.0\"}");
        when(mockResourceMetadata.hiddenVersions(eq(StampedFamily.ARCHITECTURE), isNull(), eq("finos"), any(ResourceId.class)))
                .thenReturn(java.util.Set.of("2.0.0"));

        given().when().get("/calm/namespaces/finos/architectures/my-arch").then()
                .statusCode(200).body("v", is("1.0.0"));
    }
}
