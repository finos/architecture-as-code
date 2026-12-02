package org.finos.calm.resources;

import io.quarkus.test.InjectMock;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;
import io.quarkus.test.security.TestSecurity;
import org.finos.calm.domain.Architecture;
import org.finos.calm.domain.Flow;
import org.finos.calm.domain.NumericResourceId;
import org.finos.calm.domain.Pattern;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.ResourceMapping;
import org.finos.calm.domain.ResourceType;
import org.finos.calm.domain.controls.ControlConfigDetail;
import org.finos.calm.domain.controls.ControlDetail;
import org.finos.calm.domain.controls.CreateControlConfiguration;
import org.finos.calm.domain.controls.CreateControlRequirement;
import org.finos.calm.domain.exception.MappingNotFoundException;
import org.finos.calm.domain.pattern.CreatePatternRequest;
import org.finos.calm.store.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.finos.calm.security.CalmHubPermissionChecker;
import org.mockito.ArgumentCaptor;

import java.util.Collections;
import java.util.List;
import org.finos.calm.domain.WriteStamps;
import org.finos.calm.store.ResourceMetadataStore;
import org.finos.calm.store.WriteStampStore;
import org.junit.jupiter.api.BeforeEach;

import static io.restassured.RestAssured.given;
import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.not;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@TestSecurity(authorizationEnabled = false)
@QuarkusTest
@TestProfile(BaseUrlConfiguredProfile.class)
public class TestMappingControllerResourceWithBaseUrlShould {

    @InjectMock
    WriteStampStore mockWriteStamps;
    @InjectMock
    ResourceMetadataStore mockResourceMetadata;

    // A real reader gives no stamps rather than null.
    @BeforeEach
    void stubNoWriteStamps() {
        when(mockWriteStamps.getVersionStamps(any(), any(), any(), any(ResourceId.class), any()))
                .thenReturn(WriteStamps.NONE);
        when(mockWriteStamps.getCachedVersionStamps(any(), any(), any(), any(ResourceId.class), any()))
                .thenReturn(WriteStamps.NONE);
    }

    @InjectMock
    ResourceMappingStore mockMappingStore;

    @InjectMock
    PatternStore mockPatternStore;

    @InjectMock
    ArchitectureStore mockArchitectureStore;

    @InjectMock
    StandardStore mockStandardStore;

    @InjectMock
    InterfaceStore mockInterfaceStore;

    @InjectMock
    FlowStore mockFlowStore;

    @InjectMock
    DomainStore mockDomainStore;

    @InjectMock
    ControlStore mockControlStore;

    @InjectMock
    CalmHubPermissionChecker mockPermissionChecker;

    @org.junit.jupiter.api.BeforeEach
    void allowWritesByDefault() {
        when(mockPermissionChecker.canWrite(any(), any())).thenReturn(true);
        when(mockPermissionChecker.canWriteByDomain(any(), any())).thenReturn(true);
    }

    /** GET specific version rewrites $id to the versioned canonical URL. */
    @Test
    void rewrite_id_with_versioned_url_on_get_version() throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("api-gateway").setResourceType(ResourceType.PATTERN).setNumericId(1).build();
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "api-gateway")).thenReturn(mapping);
        when(mockPatternStore.getPatternForVersion(anyString(), any(ResourceId.class), anyString()))
                .thenReturn("{ \"$id\": \"old-id\", \"name\": \"original\" }");

        given()
                .when()
                .get("/calm/namespaces/finos/patterns/api-gateway/versions/1.0.0")
                .then()
                .statusCode(200)
                .body(containsString("https://hub.example.com/calm/namespaces/finos/patterns/api-gateway/versions/1.0.0"));
    }

    /** A capitalised type in the path still gives the lowercase canonical $id that the CALM tooling reads. */
    @Test
    void rewrite_id_with_a_lowercase_type_on_get_through_a_capitalised_path() throws Exception {
        ResourceMapping mapping = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("api-gateway").setResourceType(ResourceType.PATTERN).setNumericId(1).build();
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "api-gateway")).thenReturn(mapping);
        when(mockPatternStore.getPatternForVersion(anyString(), any(ResourceId.class), anyString()))
                .thenReturn("{ \"name\": \"original\" }");

        given()
                .when()
                .get("/calm/namespaces/finos/Patterns/api-gateway/versions/1.0.0")
                .then()
                .statusCode(200)
                .body(containsString("\"$id\":\"https://hub.example.com/calm/namespaces/finos/patterns/api-gateway/versions/1.0.0\""));
    }

    /** Every resource type gets the lowercase plural in its $id, whatever case the path uses. */
    @ParameterizedTest
    @CsvSource({"PATTERN,PATTERNS,patterns", "ARCHITECTURE,Architectures,architectures", "FLOW,FLOWS,flows",
            "STANDARD,Standards,standards", "INTERFACE,INTERFACES,interfaces"})
    void rewrite_id_with_the_lowercase_plural_for_every_type_on_get_through_a_capitalised_path(
            ResourceType type, String pathType, String plural) throws Exception {
        when(mockMappingStore.getMapping("finos", type, "my-resource")).thenReturn(new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("my-resource").setResourceType(type).setNumericId(1).build());
        when(mockPatternStore.getPatternForVersion(anyString(), any(ResourceId.class), anyString())).thenReturn("{}");
        when(mockArchitectureStore.getArchitectureForVersion(anyString(), any(ResourceId.class), anyString())).thenReturn("{}");
        when(mockFlowStore.getFlowForVersion(anyString(), any(ResourceId.class), anyString())).thenReturn("{}");
        when(mockStandardStore.getStandardForVersion(anyString(), any(ResourceId.class), anyString())).thenReturn("{}");
        when(mockInterfaceStore.getInterfaceForVersion(anyString(), any(ResourceId.class), anyString())).thenReturn("{}");

        given()
                .when()
                .get("/calm/namespaces/finos/" + pathType + "/my-resource/versions/1.0.0")
                .then()
                .statusCode(200)
                .body(containsString("\"$id\":\"https://hub.example.com/calm/namespaces/finos/" + plural + "/my-resource/versions/1.0.0\""));
    }

    private void givenANewPattern() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "api-gateway")).thenThrow(new MappingNotFoundException());
        when(mockMappingStore.createMapping(eq("finos"), eq("api-gateway"), eq(ResourceType.PATTERN), eq(0)))
                .thenReturn(new ResourceMapping.ResourceMappingBuilder()
                        .setNamespace("finos").setCustomId("api-gateway")
                        .setResourceType(ResourceType.PATTERN).setNumericId(0).build());
        when(mockPatternStore.createPatternForNamespace(any(), eq("finos"), eq("1.0.0"))).thenReturn(new Pattern.PatternBuilder()
                .setNamespace("finos").setId(1).setVersion("1.0.0").setPattern("{}").build());
    }

    /** A capitalised path accepts a $id in its own spelling or the canonical one, and returns a lowercase Location. */
    @ParameterizedTest
    @ValueSource(strings = {"Patterns", "patterns"})
    void return_a_lowercase_location_when_post_through_a_capitalised_path(String idType) throws Exception {
        givenANewPattern();
        String body = "{ \"$id\": \"https://hub.example.com/calm/namespaces/finos/" + idType + "/api-gateway/versions/1.0.0\","
                + " \"title\": \"API Gateway Pattern\" }";

        given()
                .header("Content-Type", "application/json")
                .body(body)
                .when()
                .post("/calm/namespaces/finos/Patterns/api-gateway/versions/1.0.0")
                .then()
                .statusCode(201)
                .header("Location", containsString("/calm/namespaces/finos/patterns/api-gateway/versions/1.0.0"));
    }

    /** A new version of an existing resource, posted through a capitalised path, also returns a lowercase Location. */
    @Test
    void return_a_lowercase_location_when_post_adds_a_version_through_a_capitalised_path() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "api-gateway")).thenReturn(new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("api-gateway")
                .setResourceType(ResourceType.PATTERN).setNumericId(1).build());
        when(mockPatternStore.getPatternVersions(any(Pattern.class))).thenReturn(List.of("1.0.0"));
        String body = "{ \"$id\": \"https://hub.example.com/calm/namespaces/finos/PATTERNS/api-gateway/versions/2.0.0\","
                + " \"title\": \"API Gateway Pattern\" }";

        given()
                .header("Content-Type", "application/json")
                .body(body)
                .when()
                .post("/calm/namespaces/finos/PATTERNS/api-gateway/versions/2.0.0")
                .then()
                .statusCode(201)
                .header("Location", containsString("/calm/namespaces/finos/patterns/api-gateway/versions/2.0.0"));
    }

    /** POST to /calm with a capitalised type in the $id returns a lowercase Location. */
    @Test
    void return_a_lowercase_location_when_post_to_calm_with_a_capitalised_type() throws Exception {
        givenANewPattern();
        String body = "{ \"$id\": \"https://hub.example.com/calm/namespaces/finos/PATTERNS/api-gateway/versions/1.0.0\","
                + " \"title\": \"API Gateway Pattern\" }";

        given()
                .header("Content-Type", "application/json")
                .body(body)
                .when()
                .post("/calm")
                .then()
                .statusCode(201)
                .header("Location", containsString("/calm/namespaces/finos/patterns/api-gateway/versions/1.0.0"));
    }

    /** POST to /calm with a versioned $id of 1.0.0 matching the canonical URL creates the resource. */
    @Test
    void return_201_when_post_to_calm_with_versioned_id_matching_canonical_url() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "api-gateway")).thenThrow(new MappingNotFoundException());
        when(mockMappingStore.createMapping(eq("finos"), eq("api-gateway"), eq(ResourceType.PATTERN), eq(0)))
                .thenReturn(new ResourceMapping.ResourceMappingBuilder()
                        .setNamespace("finos").setCustomId("api-gateway")
                        .setResourceType(ResourceType.PATTERN).setNumericId(0).build());
        Pattern pattern = new Pattern.PatternBuilder()
                .setNamespace("finos").setId(1).setVersion("1.0.0").setPattern("{}").build();
        when(mockPatternStore.createPatternForNamespace(any(), eq("finos"), eq("1.0.0"))).thenReturn(pattern);

        String body = "{ \"$id\": \"https://hub.example.com/calm/namespaces/finos/patterns/api-gateway/versions/1.0.0\","
                + " \"title\": \"API Gateway Pattern\" }";

        given()
                .header("Content-Type", "application/json")
                .body(body)
                .when()
                .post("/calm")
                .then()
                .statusCode(201)
                .header("Location", containsString("/versions/1.0.0"));
    }

    /** POST to /calm with a versionless $id is rejected with 400 (version is required). */
    @Test
    void return_400_when_post_body_id_has_no_version() throws Exception {
        String body = "{ \"$id\": \"https://hub.example.com/calm/namespaces/finos/patterns/api-gateway\" }";

        given()
                .header("Content-Type", "application/json")
                .body(body)
                .when()
                .post("/calm")
                .then()
                .statusCode(400)
                .body(containsString("must include a version"));
    }

    /** POST to /calm with missing $id is rejected with 400 when base-url is configured. */
    @Test
    void return_400_when_post_with_missing_id() throws Exception {
        given()
                .header("Content-Type", "application/json")
                .body("{ \"name\": \"no id here\" }")
                .when()
                .post("/calm")
                .then()
                .statusCode(400)
                .body(containsString("$id"));
    }

    /**
     * POST to /calm with a versioned $id of 2.0.0 on a brand-new resource is rejected with 400
     * because the first version must be 1.0.0.
     */
    @Test
    void return_400_when_post_with_versioned_id_above_1_0_0_on_new_resource() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "api-gateway")).thenThrow(new MappingNotFoundException());

        String body = "{ \"$id\": \"https://hub.example.com/calm/namespaces/finos/patterns/api-gateway/versions/2.0.0\" }";

        given()
                .header("Content-Type", "application/json")
                .body(body)
                .when()
                .post("/calm")
                .then()
                .statusCode(400)
                .body(containsString("first version of a resource must be 1.0.0"));
    }

    /**
     * POST to /calm with a versioned $id of 1.0.0 on a brand-new resource is accepted.
     */
    @Test
    void return_201_when_post_with_versioned_id_of_1_0_0_on_new_resource() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "api-gateway")).thenThrow(new MappingNotFoundException());
        when(mockMappingStore.createMapping(eq("finos"), eq("api-gateway"), eq(ResourceType.PATTERN), eq(0)))
                .thenReturn(new ResourceMapping.ResourceMappingBuilder()
                        .setNamespace("finos").setCustomId("api-gateway")
                        .setResourceType(ResourceType.PATTERN).setNumericId(0).build());
        Pattern pattern = new Pattern.PatternBuilder()
                .setNamespace("finos").setId(1).setVersion("1.0.0").setPattern("{}").build();
        when(mockPatternStore.createPatternForNamespace(any(), eq("finos"), eq("1.0.0"))).thenReturn(pattern);

        String body = "{ \"$id\": \"https://hub.example.com/calm/namespaces/finos/patterns/api-gateway/versions/1.0.0\","
                + " \"title\": \"API Gateway Pattern\" }";

        given()
                .header("Content-Type", "application/json")
                .body(body)
                .when()
                .post("/calm")
                .then()
                .statusCode(201)
                .header("Location", containsString("/versions/1.0.0"));
    }

    // --- POST specific version endpoint ---

    /** Specific-version endpoint creates 1.0.0 on a brand-new resource. */
    @Test
    void return_201_when_specific_version_endpoint_creates_1_0_0_on_new_resource() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "api-gateway")).thenThrow(new MappingNotFoundException());
        when(mockMappingStore.createMapping(eq("finos"), eq("api-gateway"), eq(ResourceType.PATTERN), eq(0)))
                .thenReturn(new ResourceMapping.ResourceMappingBuilder()
                        .setNamespace("finos").setCustomId("api-gateway")
                        .setResourceType(ResourceType.PATTERN).setNumericId(0).build());
        Pattern pattern = new Pattern.PatternBuilder()
                .setNamespace("finos").setId(1).setVersion("1.0.0").setPattern("{}").build();
        when(mockPatternStore.createPatternForNamespace(any(), eq("finos"), eq("1.0.0"))).thenReturn(pattern);

        String body = "{ \"$id\": \"https://hub.example.com/calm/namespaces/finos/patterns/api-gateway/versions/1.0.0\","
                + " \"title\": \"API Gateway Pattern\" }";

        given()
                .header("Content-Type", "application/json")
                .body(body)
                .when()
                .post("/calm/namespaces/finos/patterns/api-gateway/versions/1.0.0")
                .then()
                .statusCode(201)
                .header("Location", containsString("/versions/1.0.0"));
    }

    /** Specific-version endpoint rejects a first version other than 1.0.0. */
    @Test
    void return_400_when_specific_version_endpoint_seeds_above_1_0_0() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "api-gateway")).thenThrow(new MappingNotFoundException());

        String body = "{ \"$id\": \"https://hub.example.com/calm/namespaces/finos/patterns/api-gateway/versions/2.0.0\" }";

        given()
                .header("Content-Type", "application/json")
                .body(body)
                .when()
                .post("/calm/namespaces/finos/patterns/api-gateway/versions/2.0.0")
                .then()
                .statusCode(400)
                .body(containsString("first version of a resource must be 1.0.0"));
    }

    /** Specific-version endpoint adds the requested version to an existing resource. */
    @Test
    void return_201_when_specific_version_endpoint_adds_version_to_existing_resource() throws Exception {
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("api-gateway")
                .setResourceType(ResourceType.PATTERN).setNumericId(1).build();
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "api-gateway")).thenReturn(existing);
        when(mockPatternStore.getPatternVersions(any(Pattern.class))).thenReturn(List.of("1.0.0"));

        String body = "{ \"$id\": \"https://hub.example.com/calm/namespaces/finos/patterns/api-gateway/versions/2.0.0\", \"title\": \"API gateway pattern\" }";

        given()
                .header("Content-Type", "application/json")
                .body(body)
                .when()
                .post("/calm/namespaces/finos/patterns/api-gateway/versions/2.0.0")
                .then()
                .statusCode(201)
                .header("Location", containsString("/versions/2.0.0"));

        verify(mockPatternStore).createPatternForVersion(any(Pattern.class));
    }

    /** Specific-version endpoint returns 409 when the requested version already exists. */
    @Test
    void return_409_when_specific_version_endpoint_version_exists() throws Exception {
        ResourceMapping existing = new ResourceMapping.ResourceMappingBuilder()
                .setNamespace("finos").setCustomId("api-gateway")
                .setResourceType(ResourceType.PATTERN).setNumericId(1).build();
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "api-gateway")).thenReturn(existing);
        when(mockPatternStore.getPatternVersions(any(Pattern.class))).thenReturn(List.of("1.0.0", "2.0.0"));

        String body = "{ \"$id\": \"https://hub.example.com/calm/namespaces/finos/patterns/api-gateway/versions/2.0.0\" }";

        given()
                .header("Content-Type", "application/json")
                .body(body)
                .when()
                .post("/calm/namespaces/finos/patterns/api-gateway/versions/2.0.0")
                .then()
                .statusCode(409)
                .body(containsString("already exists"));
    }

    /** Specific-version endpoint rejects a $id whose version differs from the path version. */
    @Test
    void return_400_when_specific_version_endpoint_id_version_mismatches_path() throws Exception {
        String body = "{ \"$id\": \"https://hub.example.com/calm/namespaces/finos/patterns/api-gateway/versions/3.0.0\" }";

        given()
                .header("Content-Type", "application/json")
                .body(body)
                .when()
                .post("/calm/namespaces/finos/patterns/api-gateway/versions/2.0.0")
                .then()
                .statusCode(400)
                .body(containsString("does not match"));
    }

    /** Specific-version endpoint requires a $id. */
    @Test
    void return_400_when_specific_version_endpoint_has_no_id() throws Exception {
        given()
                .header("Content-Type", "application/json")
                .body("{ \"name\": \"no id\" }")
                .when()
                .post("/calm/namespaces/finos/patterns/api-gateway/versions/1.0.0")
                .then()
                .statusCode(400)
                .body(containsString("$id"));
    }

    /**
     * POST to /calm strips the (already verified) $id before persisting, while preserving all other
     * document content. The canonical $id is re-derived on read, so it must not be stored.
     */
    @Test
    void post_strips_id_but_preserves_document_content() throws Exception {
        when(mockMappingStore.getMapping("finos", ResourceType.PATTERN, "api-gateway")).thenThrow(new MappingNotFoundException());
        when(mockMappingStore.createMapping(eq("finos"), eq("api-gateway"), eq(ResourceType.PATTERN), eq(0)))
                .thenReturn(new ResourceMapping.ResourceMappingBuilder()
                        .setNamespace("finos").setCustomId("api-gateway")
                        .setResourceType(ResourceType.PATTERN).setNumericId(0).build());
        Pattern pattern = new Pattern.PatternBuilder()
                .setNamespace("finos").setId(1).setVersion("1.0.0").setPattern("{}").build();
        ArgumentCaptor<CreatePatternRequest> captor = ArgumentCaptor.forClass(CreatePatternRequest.class);
        when(mockPatternStore.createPatternForNamespace(captor.capture(), eq("finos"), eq("1.0.0"))).thenReturn(pattern);

        String body = "{ \"$id\": \"https://hub.example.com/calm/namespaces/finos/patterns/api-gateway/versions/1.0.0\","
                + " \"title\": \"API Gateway\", \"name\": \"my-pattern\" }";

        given()
                .header("Content-Type", "application/json")
                .body(body)
                .when()
                .post("/calm")
                .then()
                .statusCode(201);

        verify(mockPatternStore).createPatternForNamespace(any(), eq("finos"), eq("1.0.0"));
        assertThat("store does not receive the $id field (stripped before persistence)",
                captor.getValue().getPatternJson(), not(containsString("$id")));
        assertThat("store receives the full document content",
                captor.getValue().getPatternJson(), containsString("my-pattern"));
    }

    // =========================================================================
    // POST /calm — domain-control document-driven endpoints
    // =========================================================================

    /** POST /calm with a control requirement $id creates a new control at version 1.0.0. */
    @Test
    void return_201_when_post_to_calm_creates_new_control_requirement_1_0_0() throws Exception {
        // No existing control → resolveControlId returns empty list → new control branch
        when(mockControlStore.getControlsForDomain("security")).thenReturn(Collections.emptyList());
        ControlDetail created = new ControlDetail(10, "data-encryption", "Desc");
        when(mockControlStore.createControlRequirement(any(CreateControlRequirement.class), eq("security")))
                .thenReturn(created);

        String body = "{ \"$id\": \"https://hub.example.com/calm/domains/security/controls/data-encryption/requirement/versions/1.0.0\","
                + " \"description\": \"Encryption requirement\" }";

        given()
                .header("Content-Type", "application/json")
                .body(body)
                .when()
                .post("/calm")
                .then()
                .statusCode(201)
                .header("Location", containsString("/calm/domains/security/controls/data-encryption/requirement/versions/1.0.0"));
    }

    /** POST /calm with a control requirement $id > 1.0.0 on a new control is rejected with 400. */
    @Test
    void return_400_when_post_to_calm_creates_new_control_with_version_above_1_0_0() throws Exception {
        when(mockControlStore.getControlsForDomain("security")).thenReturn(Collections.emptyList());

        String body = "{ \"$id\": \"https://hub.example.com/calm/domains/security/controls/data-encryption/requirement/versions/2.0.0\" }";

        given()
                .header("Content-Type", "application/json")
                .body(body)
                .when()
                .post("/calm")
                .then()
                .statusCode(400)
                .body(containsString("first version"));
    }

    /** POST /calm with a control requirement $id adds a new version to an existing control. */
    @Test
    void return_201_when_post_to_calm_adds_requirement_version_to_existing_control() throws Exception {
        ControlDetail existing = new ControlDetail(10, "data-encryption", "Desc");
        when(mockControlStore.getControlsForDomain("security")).thenReturn(List.of(existing));

        String body = "{ \"$id\": \"https://hub.example.com/calm/domains/security/controls/data-encryption/requirement/versions/2.0.0\" }";

        given()
                .header("Content-Type", "application/json")
                .body(body)
                .when()
                .post("/calm")
                .then()
                .statusCode(201)
                .header("Location", containsString("/calm/domains/security/controls/data-encryption/requirement/versions/2.0.0"));
    }

    /** POST /calm with a configuration $id creates a new configuration at version 1.0.0. */
    @Test
    void return_201_when_post_to_calm_creates_new_configuration_1_0_0() throws Exception {
        ControlDetail control = new ControlDetail(10, "data-encryption", "Desc");
        when(mockControlStore.getControlsForDomain("security")).thenReturn(List.of(control));
        // Empty list → resolveConfigId throws → new config branch
        when(mockControlStore.getConfigurationDetailsForControl("security", new NumericResourceId(10)))
                .thenReturn(Collections.emptyList());
        when(mockControlStore.createControlConfiguration(any(CreateControlConfiguration.class), eq("security"), eq(10)))
                .thenReturn(5);

        String body = "{ \"$id\": \"https://hub.example.com/calm/domains/security/controls/data-encryption/configurations/tls-settings/versions/1.0.0\" }";

        given()
                .header("Content-Type", "application/json")
                .body(body)
                .when()
                .post("/calm")
                .then()
                .statusCode(201)
                .header("Location", containsString("/calm/domains/security/controls/data-encryption/configurations/tls-settings/versions/1.0.0"));
    }

    /** POST /calm with a configuration $id adds a new version to an existing configuration. */
    @Test
    void return_201_when_post_to_calm_adds_version_to_existing_configuration() throws Exception {
        ControlDetail control = new ControlDetail(10, "data-encryption", "Desc");
        when(mockControlStore.getControlsForDomain("security")).thenReturn(List.of(control));
        when(mockControlStore.getConfigurationDetailsForControl("security", new NumericResourceId(10)))
                .thenReturn(List.of(new ControlConfigDetail(5, "tls-settings")));

        String body = "{ \"$id\": \"https://hub.example.com/calm/domains/security/controls/data-encryption/configurations/tls-settings/versions/2.0.0\" }";

        given()
                .header("Content-Type", "application/json")
                .body(body)
                .when()
                .post("/calm")
                .then()
                .statusCode(201)
                .header("Location", containsString("/calm/domains/security/controls/data-encryption/configurations/tls-settings/versions/2.0.0"));
    }
}
