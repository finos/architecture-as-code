package org.finos.calm.resources;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.quarkus.test.InjectMock;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import org.bson.json.JsonParseException;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.Architecture;
import org.finos.calm.domain.ResourceType;
import org.finos.calm.domain.architecture.ArchitectureRequest;
import org.finos.calm.domain.namespaces.NamespaceResourceSummary;
import org.finos.calm.domain.exception.ArchitectureNotFoundException;
import org.finos.calm.domain.exception.ArchitectureVersionExistsException;
import org.finos.calm.domain.exception.ArchitectureVersionNotFoundException;
import org.finos.calm.domain.exception.NamespaceNotFoundException;
import org.finos.calm.services.ArchitectureTimelineService;
import org.finos.calm.store.ArchitectureStore;
import org.finos.calm.store.LayoutStore;
import org.finos.calm.store.ResourceMappingStore;
import org.finos.calm.store.PageRequest;
import org.finos.calm.store.TimelineStore;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.stream.Stream;
import org.finos.calm.domain.WriteStamps;
import org.finos.calm.store.ResourceMetadataStore;
import org.finos.calm.store.WriteStampStore;
import org.junit.jupiter.api.BeforeEach;

import static io.restassured.RestAssured.given;
import static org.finos.calm.resources.ResourceValidationConstants.LIMIT_MESSAGE;
import static org.finos.calm.resources.ResourceValidationConstants.NAMESPACE_MESSAGE;
import static org.finos.calm.resources.ResourceValidationConstants.OFFSET_MESSAGE;
import static org.finos.calm.resources.ResourceValidationConstants.VERSION_MESSAGE;
import static org.finos.calm.resources.ResourceValidationConstants.SNAPSHOT_VERSION_OR_SHA_MESSAGE;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

@TestSecurity(authorizationEnabled = false)
@QuarkusTest
@ExtendWith(MockitoExtension.class)
public class TestArchitectureResourceShould {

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

    private static final String TEST_NAME = "test-name";
    private static final String TEST_DESCRIPTION = "test description";
    @InjectMock
    ArchitectureStore mockArchitectureStore;

    @InjectMock
    ResourceMappingStore mockResourceMappingStore;

    @InjectMock
    LayoutStore mockLayoutStore;

    @InjectMock
    TimelineStore mockTimelineStore;

    private final ObjectMapper objectMapper = new ObjectMapper();

    @Test
    void return_a_404_when_an_invalid_namespace_is_provided_on_get_architectures() throws NamespaceNotFoundException {
        when(mockArchitectureStore.getArchitecturesForNamespace(anyString(), any())).thenThrow(new NamespaceNotFoundException());

        given()
                .when()
                .get("/api/calm/namespaces/invalid/architectures")
                .then()
                .statusCode(404);

        verify(mockArchitectureStore, times(1)).getArchitecturesForNamespace("invalid", PageRequest.UNPAGED);
    }

    @Test
    void return_a_400_when_an_invalid_format_of_namespace_is_provided_on_get_architectures() throws NamespaceNotFoundException {
        given()
                .when()
                .get("/api/calm/namespaces/fin_os/architectures")
                .then()
                .statusCode(400)
                .body(containsString(NAMESPACE_MESSAGE));
    }

    @Test
    void return_list_of_architecture_ids_when_valid_namespace_provided_on_get_architectures() throws NamespaceNotFoundException {
        List<NamespaceResourceSummary> summaries = List.of(
                new NamespaceResourceSummary("Arch One", "First architecture", 12345, 3),
                new NamespaceResourceSummary("Arch Two", "Second architecture", 54321, 1)
        );
        when(mockArchitectureStore.getArchitecturesForNamespace(anyString(), any())).thenReturn(summaries);

        given()
                .when()
                .get("/api/calm/namespaces/finos/architectures")
                .then()
                .statusCode(200)
                .body("values[0].name", equalTo("Arch One"))
                .body("values[0].description", equalTo("First architecture"))
                .body("values[0].id", equalTo("12345"))
                .body("values[0].versionCount", equalTo(3))
                .body("values[1].name", equalTo("Arch Two"))
                .body("values[1].description", equalTo("Second architecture"))
                .body("values[1].id", equalTo("54321"))
                .body("values[1].versionCount", equalTo(1));

        verify(mockArchitectureStore, times(1)).getArchitecturesForNamespace("finos", PageRequest.UNPAGED);
    }

    @Test
    void pass_limit_and_offset_to_store_when_provided_on_get_architectures() throws NamespaceNotFoundException {
        when(mockArchitectureStore.getArchitecturesForNamespace(anyString(), any())).thenReturn(List.of());

        given()
                .when()
                .get("/api/calm/namespaces/finos/architectures?limit=3&offset=6")
                .then()
                .statusCode(200);

        verify(mockArchitectureStore, times(1)).getArchitecturesForNamespace("finos", new PageRequest(3, 6));
    }

    @Test
    void return_a_400_when_limit_is_less_than_one_on_get_architectures() {
        given()
                .when()
                .get("/api/calm/namespaces/finos/architectures?limit=0")
                .then()
                .statusCode(400)
                .body(containsString(LIMIT_MESSAGE));
    }

    @Test
    void return_a_400_when_offset_is_negative_on_get_architectures() {
        given()
                .when()
                .get("/api/calm/namespaces/finos/architectures?offset=-1")
                .then()
                .statusCode(400)
                .body(containsString(OFFSET_MESSAGE));
    }

    @Test
    void return_a_404_when_invalid_namespace_is_provided_on_create_architecture() throws NamespaceNotFoundException, JsonProcessingException {
        when(mockArchitectureStore.createArchitectureForNamespace(any(Architecture.class)))
                .thenThrow(new NamespaceNotFoundException());

        String architectureJson = "{ \"test\": \"json\" }";

        ArchitectureRequest architectureRequest = new ArchitectureRequest();
        architectureRequest.setName(TEST_NAME);
        architectureRequest.setDescription(TEST_DESCRIPTION);
        architectureRequest.setArchitectureJson(architectureJson);

        given()
                .header("Content-Type", "application/json")
                .body(objectMapper.writeValueAsString(architectureRequest))
                .when()
                .post("/api/calm/namespaces/invalid/architectures")
                .then()
                .statusCode(404);

        Architecture expectedArchitecture = new Architecture.ArchitectureBuilder()
                .setArchitecture(architectureJson)
                .setName(TEST_NAME)
                .setDescription(TEST_DESCRIPTION)
                .setNamespace("invalid")
                .build();

        verify(mockArchitectureStore, times(1)).createArchitectureForNamespace(expectedArchitecture);
    }

    @Test
    void return_a_400_when_invalid_architecture_json_is_provided_on_create_architecture() throws NamespaceNotFoundException {
        when(mockArchitectureStore.createArchitectureForNamespace(any(Architecture.class)))
                .thenThrow(new JsonParseException());

        String architecture = "{ \"test\": im invalid json";

        given()
                .header("Content-Type", "application/json")
                .body(architecture)
                .when()
                .post("/api/calm/namespaces/invalid/architectures")
                .then()
                .statusCode(400);

    }

    @Test
    void return_a_400_when_an_invalid_format_of_namespace_is_provided_on_create_architecture() throws NamespaceNotFoundException {
        given()
                .header("Content-Type", "application/json")
                .body("{ \"test\": \"json\" }")
                .when()
                .post("/api/calm/namespaces/fin_os/architectures")
                .then()
                .statusCode(400)
                .body(containsString(NAMESPACE_MESSAGE));
    }

    @Test
    void return_a_created_with_location_of_architecture_when_creating_architecture() throws NamespaceNotFoundException, JsonProcessingException {
        String architectureJson = "{ \"test\": \"json\" }";
        String namespace = "finos";

        Architecture stubbedReturnArchitecture = new Architecture.ArchitectureBuilder()
                .setArchitecture(architectureJson)
                .setVersion("1.0.0")
                .setId(12)
                .setName(TEST_NAME)
                .setDescription(TEST_DESCRIPTION)
                .setNamespace(namespace)
                .build();

        ArchitectureRequest architectureRequest = new ArchitectureRequest();
        architectureRequest.setName(TEST_NAME);
        architectureRequest.setDescription(TEST_DESCRIPTION);
        architectureRequest.setArchitectureJson(architectureJson);

        when(mockArchitectureStore.createArchitectureForNamespace(any(Architecture.class))).thenReturn(stubbedReturnArchitecture);

        given()
                .header("Content-Type", "application/json")
                .body(objectMapper.writeValueAsString(architectureRequest))
                .when()
                .post("/api/calm/namespaces/finos/architectures")
                .then()
                .statusCode(201)
                //Derived from stubbed architecture in resource
                .header("Location", containsString("/api/calm/namespaces/finos/architectures/12/versions/1.0.0"));

        Architecture expectedArchitectureToCreate = new Architecture.ArchitectureBuilder()
                .setArchitecture(architectureJson)
                .setNamespace(namespace)
                .setName(TEST_NAME)
                .setDescription(TEST_DESCRIPTION)
                .build();

        verify(mockArchitectureStore, times(1)).createArchitectureForNamespace(expectedArchitectureToCreate);
    }

    @Test
    void return_a_400_when_an_invalid_format_of_namespace_is_provided_on_get_architecture_versions() throws NamespaceNotFoundException {
        given()
                .when()
                .get("/api/calm/namespaces/fin_os/architectures/12/versions")
                .then()
                .statusCode(400)
                .body(containsString(NAMESPACE_MESSAGE));
    }

    private void verifyExpectedArchitectureForVersions(String namespace) throws NamespaceNotFoundException, ArchitectureNotFoundException {
        Architecture expectedArchitectureToRetrieve = new Architecture.ArchitectureBuilder()
                .setNamespace(namespace)
                .setId(12)
                .build();

        verify(mockArchitectureStore, times(1)).getArchitectureVersions(anyString(), any(ResourceId.class));
    }

    static Stream<Arguments> provideParametersForArchitectureVersionTests() {
        return Stream.of(
                Arguments.of("invalid", new NamespaceNotFoundException(), 404),
                Arguments.of("valid", new ArchitectureNotFoundException(), 404),
                Arguments.of("valid", null, 200)
        );
    }

    @ParameterizedTest
    @MethodSource("provideParametersForArchitectureVersionTests")
    void respond_correctly_to_get_architecture_versions_query(String namespace, Throwable exceptionToThrow, int expectedStatusCode) throws ArchitectureNotFoundException, NamespaceNotFoundException {
        var versions = List.of("1.0.0", "1.0.1");
        if (exceptionToThrow != null) {
            when(mockArchitectureStore.getArchitectureVersions(anyString(), any(ResourceId.class))).thenThrow(exceptionToThrow);
        } else {
            when(mockArchitectureStore.getArchitectureVersions(anyString(), any(ResourceId.class))).thenReturn(versions);
        }

        if (expectedStatusCode == 200) {
            String expectedBody = "{\"values\":[\"1.0.0\",\"1.0.1\"]}";
            given()
                    .when()
                    .get("/api/calm/namespaces/" + namespace + "/architectures/12/versions")
                    .then()
                    .statusCode(expectedStatusCode)
                    .body(equalTo(expectedBody));
        } else {
            given()
                    .when()
                    .get("/api/calm/namespaces/" + namespace + "/architectures/12/versions")
                    .then()
                    .statusCode(expectedStatusCode);
        }

        verifyExpectedArchitectureForVersions(namespace);
    }

    @Test
    void return_a_400_when_an_invalid_format_of_namespace_is_provided_on_get_architecture() throws NamespaceNotFoundException {
        given()
                .when()
                .get("/api/calm/namespaces/fin_os/architectures/12/versions/1.0.0")
                .then()
                .statusCode(400)
                .body(containsString(NAMESPACE_MESSAGE));
    }

    @Test
    void return_a_400_when_an_invalid_format_of_version_is_provided_on_get_architecture() throws NamespaceNotFoundException {
        given()
                .when()
                .get("/api/calm/namespaces/finos/architectures/12/versions/1.0.invalid0")
                .then()
                .statusCode(400)
                .body(containsString(SNAPSHOT_VERSION_OR_SHA_MESSAGE));
    }

    @Test
    void return_a_400_when_latest_is_requested_as_a_version_on_get_architecture() {
        given()
                .when()
                .get("/api/calm/namespaces/finos/architectures/12/versions/latest")
                .then()
                .statusCode(400)
                .body(containsString(SNAPSHOT_VERSION_OR_SHA_MESSAGE));
    }

    @Test
    void return_the_architecture_for_a_commit_sha_version() throws Exception {
        when(mockArchitectureStore.getArchitectureForVersion(anyString(), any(ResourceId.class), anyString()))
                .thenReturn("{ \"test\": \"json\" }");

        given()
                .when()
                .get("/api/calm/namespaces/finos/architectures/12/versions/abc1234")
                .then()
                .statusCode(200)
                .body(equalTo("{ \"test\": \"json\" }"));

        verify(mockArchitectureStore, times(1)).getArchitectureForVersion(anyString(), any(ResourceId.class), anyString());
    }

    @Test
    void return_a_400_when_a_version_is_too_short_to_be_a_commit_sha() {
        given()
                .when()
                .get("/api/calm/namespaces/finos/architectures/12/versions/abc123")
                .then()
                .statusCode(400)
                .body(containsString(SNAPSHOT_VERSION_OR_SHA_MESSAGE));
    }

    private void verifyExpectedGetArchitecture(String namespace) throws ArchitectureNotFoundException, NamespaceNotFoundException, ArchitectureVersionNotFoundException {
        Architecture expectedArchitectureToRetrieve = new Architecture.ArchitectureBuilder()
                .setNamespace(namespace)
                .setId(12)
                .setVersion("1.0.0")
                .build();

        verify(mockArchitectureStore, times(1)).getArchitectureForVersion(anyString(), any(ResourceId.class), anyString());
    }

    static Stream<Arguments> provideParametersForGetArchitectureTests() {
        return Stream.of(
                Arguments.of("invalid", new NamespaceNotFoundException(), 404),
                Arguments.of("valid", new ArchitectureNotFoundException(), 404),
                Arguments.of("valid", new ArchitectureVersionNotFoundException(), 404),
                Arguments.of("valid", null, 200)
        );
    }

    @ParameterizedTest
    @MethodSource("provideParametersForGetArchitectureTests")
    void respond_correctly_to_get_architecture_for_a_specific_version_correctly(String namespace, Throwable exceptionToThrow, int expectedStatusCode) throws ArchitectureVersionNotFoundException, ArchitectureNotFoundException, NamespaceNotFoundException {
        if (exceptionToThrow != null) {
            when(mockArchitectureStore.getArchitectureForVersion(anyString(), any(ResourceId.class), anyString())).thenThrow(exceptionToThrow);
        } else {
            String architecture = "{ \"test\": \"json\" }";
            when(mockArchitectureStore.getArchitectureForVersion(anyString(), any(ResourceId.class), anyString())).thenReturn(architecture);
        }

        if (expectedStatusCode == 200) {
            given()
                    .when()
                    .get("/api/calm/namespaces/" + namespace + "/architectures/12/versions/1.0.0")
                    .then()
                    .statusCode(expectedStatusCode)
                    .body(equalTo("{ \"test\": \"json\" }"));
        } else {
            given()
                    .when()
                    .get("/api/calm/namespaces/" + namespace + "/architectures/12/versions/1.0.0")
                    .then()
                    .statusCode(expectedStatusCode);
        }

        verifyExpectedGetArchitecture(namespace);
    }

    @Test
    void return_a_400_when_an_invalid_format_of_namespace_is_provided_on_create_new_version_of_architecture() throws NamespaceNotFoundException {
        given()
                .header("Content-Type", "application/json")
                .body("{ \"test\": \"json\" }")
                .when()
                .post("/api/calm/namespaces/fin_os/architectures/20/versions/1.0.1")
                .then()
                .statusCode(400)
                .body(containsString(NAMESPACE_MESSAGE));
    }

    @Test
    void return_a_400_when_an_invalid_format_of_version_is_provided_on_create_new_version_of_architecture() throws NamespaceNotFoundException {
        given()
                .header("Content-Type", "application/json")
                .body("{ \"test\": \"json\" }")
                .when()
                .post("/api/calm/namespaces/finos/architectures/20/versions/1.0.invalid1")
                .then()
                .statusCode(400)
                .body(containsString(VERSION_MESSAGE));
    }

    @Test
    void return_a_400_when_a_snapshot_version_is_provided_on_create_new_version_of_architecture() throws NamespaceNotFoundException {
        // POST/PUT on the numeric API keep the strict VERSION_REGEX -- snapshots are only
        // accepted through the name-based /calm/... API, which holds the snapshot rules.
        given()
                .header("Content-Type", "application/json")
                .body("{ \"test\": \"json\" }")
                .when()
                .post("/api/calm/namespaces/finos/architectures/20/versions/1.0.0-SNAPSHOT")
                .then()
                .statusCode(400)
                .body(containsString(VERSION_MESSAGE));
    }

    @Test
    void not_reject_a_snapshot_version_on_get_architecture() throws NamespaceNotFoundException, ArchitectureNotFoundException, ArchitectureVersionNotFoundException {
        // GET keeps SNAPSHOT_VERSION_REGEX, so a snapshot created via the name-based API stays
        // readable here. A 404 (not 400) proves the path param passed validation and reached
        // the store.
        when(mockArchitectureStore.getArchitectureForVersion(anyString(), any(ResourceId.class), anyString())).thenThrow(new ArchitectureVersionNotFoundException());

        given()
                .when()
                .get("/api/calm/namespaces/finos/architectures/12/versions/1.0.0-SNAPSHOT")
                .then()
                .statusCode(404);
    }

    static Stream<Arguments> provideParametersForCreateArchitectureTests() {
        return Stream.of(
                Arguments.of(new NamespaceNotFoundException(), 404),
                Arguments.of(new ArchitectureNotFoundException(), 404),
                Arguments.of(new ArchitectureVersionExistsException(), 409),
                Arguments.of(new JsonParseException(), 400),
                Arguments.of(null, 201)
        );
    }

    @ParameterizedTest
    @MethodSource("provideParametersForCreateArchitectureTests")
    void respond_correctly_to_create_architecture(Throwable exceptionToThrow, int expectedStatusCode) throws ArchitectureNotFoundException, ArchitectureVersionExistsException, NamespaceNotFoundException, JsonProcessingException {
        Architecture expectedArchitecture = new Architecture.ArchitectureBuilder()
                .setNamespace("test")
                .setVersion("1.0.1")
                .setName(TEST_NAME)
                .setDescription(TEST_DESCRIPTION)
                .setArchitecture("{ \"test\": \"json\" }")
                .setId(20)
                .build();

        ArchitectureRequest architectureRequest = new ArchitectureRequest();
        architectureRequest.setName(TEST_NAME);
        architectureRequest.setDescription(TEST_DESCRIPTION);
        architectureRequest.setArchitectureJson(expectedArchitecture.getArchitectureJson());

        if (exceptionToThrow != null) {
            when(mockArchitectureStore.createArchitectureForVersion(expectedArchitecture)).thenThrow(exceptionToThrow);
        } else {
            when(mockArchitectureStore.createArchitectureForVersion(expectedArchitecture)).thenReturn(expectedArchitecture);
        }

        if (expectedStatusCode == 201) {
            given()
                    .header("Content-Type", "application/json")
                    .body(architectureRequest)
                    .when()
                    .post("/api/calm/namespaces/test/architectures/20/versions/1.0.1")
                    .then()
                    .statusCode(expectedStatusCode)
                    //Derived from stubbed architecture in resource
                    .header("Location", containsString("/api/calm/namespaces/test/architectures/20/versions/1.0.1"));
        } else {
            given()
                    .header("Content-Type", "application/json")
                    .body(architectureRequest)
                    .when()
                    .post("/api/calm/namespaces/test/architectures/20/versions/1.0.1")
                    .then()
                    .statusCode(expectedStatusCode);
        }

        verify(mockArchitectureStore, times(1)).createArchitectureForVersion(expectedArchitecture);
    }

    @Test
    void return_forbidden_for_put_operations_on_architectures_default_and_when_configured() {
        given()
                .header("Content-Type", "application/json")
                .body("{ \"test\": \"json\" }")
                .when()
                .put("/api/calm/namespaces/test/architectures/20/versions/1.0.1")
                .then()
                .statusCode(403);
    }

    @Test
    void return_a_404_when_an_invalid_namespace_is_provided_on_get_architecture_timeline() throws NamespaceNotFoundException, ArchitectureNotFoundException {
        when(mockTimelineStore.getTimelinesForNamespace(any())).thenReturn(List.of());
        when(mockArchitectureStore.getArchitectureVersions(anyString(), any(ResourceId.class))).thenThrow(new NamespaceNotFoundException());

        given()
                .when()
                .get("/api/calm/namespaces/invalid/architectures/42/timeline")
                .then()
                .statusCode(404);
    }

    @Test
    void return_a_404_when_an_invalid_architecture_is_provided_on_get_architecture_timeline() throws NamespaceNotFoundException, ArchitectureNotFoundException {
        when(mockTimelineStore.getTimelinesForNamespace(any())).thenReturn(List.of());
        when(mockArchitectureStore.getArchitectureVersions(anyString(), any(ResourceId.class))).thenThrow(new ArchitectureNotFoundException());

        given()
                .when()
                .get("/api/calm/namespaces/finos/architectures/42/timeline")
                .then()
                .statusCode(404);
    }

    @Test
    void return_a_400_when_an_invalid_format_of_namespace_is_provided_on_get_architecture_timeline() {
        given()
                .when()
                .get("/api/calm/namespaces/fin_os/architectures/42/timeline")
                .then()
                .statusCode(400)
                .body(containsString(NAMESPACE_MESSAGE));
    }

    @Test
    void return_a_400_when_an_invalid_format_of_namespace_is_provided_on_delete_architecture() {
        given()
                .when()
                .delete("/api/calm/namespaces/fin_os/architectures/12")
                .then()
                .statusCode(400)
                .body(containsString(NAMESPACE_MESSAGE));
    }

    static Stream<Arguments> provideParametersForDeleteArchitectureTests() {
        return Stream.of(
                Arguments.of("invalid", new NamespaceNotFoundException(), 404),
                Arguments.of("valid", new ArchitectureNotFoundException(), 404),
                Arguments.of("valid", null, 204)
        );
    }

    @ParameterizedTest
    @MethodSource("provideParametersForDeleteArchitectureTests")
    void respond_correctly_to_delete_architecture(String namespace, Throwable exceptionToThrow, int expectedStatusCode) throws ArchitectureNotFoundException, NamespaceNotFoundException {
        if (exceptionToThrow != null) {
            doThrow(exceptionToThrow).when(mockArchitectureStore).deleteArchitecture(namespace, 12);
        }

        given()
                .when()
                .delete("/api/calm/namespaces/" + namespace + "/architectures/12")
                .then()
                .statusCode(expectedStatusCode);

        verify(mockArchitectureStore, times(1)).deleteArchitecture(namespace, 12);
    }

    @Test
    void delete_architecture_also_cleans_up_its_resource_mapping() throws Exception {
        given()
                .when()
                .delete("/api/calm/namespaces/valid/architectures/12")
                .then()
                .statusCode(204);

        verify(mockResourceMappingStore, times(1)).deleteMappingByNumericId("valid", ResourceType.ARCHITECTURE, 12);
    }

    @Test
    void not_clean_up_the_resource_mapping_when_deleting_a_missing_architecture() throws Exception {
        doThrow(new ArchitectureNotFoundException()).when(mockArchitectureStore).deleteArchitecture("valid", 12);

        given()
                .when()
                .delete("/api/calm/namespaces/valid/architectures/12")
                .then()
                .statusCode(404);

        verifyNoInteractions(mockResourceMappingStore);
    }

    @Test
    void delete_architecture_also_cleans_up_its_saved_layout() throws Exception {
        given()
                .when()
                .delete("/api/calm/namespaces/valid/architectures/12")
                .then()
                .statusCode(204);

        verify(mockLayoutStore, times(1)).deleteLayout("valid", 12);
    }

    @Test
    void not_clean_up_the_saved_layout_when_deleting_a_missing_architecture() throws Exception {
        doThrow(new ArchitectureNotFoundException()).when(mockArchitectureStore).deleteArchitecture("valid", 12);

        given()
                .when()
                .delete("/api/calm/namespaces/valid/architectures/12")
                .then()
                .statusCode(404);

        verifyNoInteractions(mockLayoutStore);
    }

    @Test
    void return_an_implied_timeline_projection_when_architecture_has_versions() throws NamespaceNotFoundException, ArchitectureNotFoundException {
        when(mockTimelineStore.getTimelinesForNamespace(any())).thenReturn(List.of());
        when(mockArchitectureStore.getArchitectureVersions(anyString(), any(ResourceId.class)))
                .thenReturn(List.of("1.1.0", "1.0.0"));

        given()
                .when()
                .get("/api/calm/namespaces/finos/architectures/42/timeline")
                .then()
                .statusCode(200)
                .body("'$schema'", equalTo(ArchitectureTimelineService.TIMELINE_SCHEMA))
                .body("'current-moment'", equalTo("1.1.0"))
                .body("moments[0].'unique-id'", equalTo("1.0.0"))
                .body("moments[0].'node-type'", equalTo("moment"))
                .body("moments[0].details.'detailed-architecture'",
                        equalTo("/api/calm/namespaces/finos/architectures/42/versions/1.0.0"))
                .body("moments[1].'unique-id'", equalTo("1.1.0"));
    }
}