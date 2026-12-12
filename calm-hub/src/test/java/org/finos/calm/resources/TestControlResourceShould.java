package org.finos.calm.resources;

import io.quarkus.test.InjectMock;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import org.bson.json.JsonParseException;
import org.finos.calm.domain.NumericResourceId;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.controls.ControlConfigDetail;
import org.finos.calm.domain.controls.ControlDetail;
import org.finos.calm.domain.controls.CreateControlConfiguration;
import org.finos.calm.domain.controls.CreateControlRequirement;
import org.finos.calm.domain.exception.*;
import org.finos.calm.store.ControlStore;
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
import static org.finos.calm.resources.ResourceValidationConstants.DOMAIN_MESSAGE;
import static org.finos.calm.resources.ResourceValidationConstants.VERSION_MESSAGE;
import static org.finos.calm.resources.ResourceValidationConstants.VERSION_OR_SHA_MESSAGE;
import static org.hamcrest.Matchers.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@TestSecurity(authorizationEnabled = false)
@QuarkusTest
@ExtendWith(MockitoExtension.class)
public class TestControlResourceShould {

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

    private static final String INVALID_DOMAIN = "invalid-domain";
    private static final String VALID_DOMAIN = "valid-domain";

    @InjectMock
    ControlStore mockControlStore;

    @Test
    void return_404_when_domain_does_not_exist_on_get() {
        when(mockControlStore.getControlsForDomain(INVALID_DOMAIN)).thenThrow(new DomainNotFoundException(INVALID_DOMAIN));

        given()
                .when()
                .get("/api/calm/domains/" + INVALID_DOMAIN + "/controls")
                .then()
                .statusCode(404);

        verify(mockControlStore).getControlsForDomain(INVALID_DOMAIN);
    }

    @Test    void return_a_400_when_an_invalid_format_of_domain_is_provided_on_get_controls() {
        given()
                .when()
                .get("/api/calm/domains/invalid_domain/controls")
                .then()
                .statusCode(400)
                .body(containsString(DOMAIN_MESSAGE));
    }

    @Test    void return_a_list_of_control_details_for_a_domain() {
        ControlDetail controlDetail = new ControlDetail(1, "Control Name", "Control Description");
        when(mockControlStore.getControlsForDomain(VALID_DOMAIN)).thenReturn(List.of(controlDetail));

        given()
                .when()
                .get("/api/calm/domains/" + VALID_DOMAIN + "/controls")
                .then()
                .statusCode(200)
                .body("values[0].id", equalTo(controlDetail.getId()))
                .body("values[0].name", equalTo(controlDetail.getName()))
                .body("values[0].description", equalTo(controlDetail.getDescription()));

        verify(mockControlStore).getControlsForDomain(VALID_DOMAIN);
    }

    @Test
    void return_an_empty_list_when_no_controls_exist_for_domain() {
        when(mockControlStore.getControlsForDomain(VALID_DOMAIN)).thenReturn(List.of());

        given()
                .when()
                .get("/api/calm/domains/" + VALID_DOMAIN + "/controls")
                .then()
                .statusCode(200)
                .body("values", is(empty()));

        verify(mockControlStore).getControlsForDomain(VALID_DOMAIN);
    }

    @Test
    void return_201_when_control_created_for_valid_domain() {
        ControlDetail createdControl = new ControlDetail(5, "New Control", "New Description");
        when(mockControlStore.createControlRequirement(any(CreateControlRequirement.class), eq(VALID_DOMAIN))).thenReturn(createdControl);

        given()
                .header("Content-Type", "application/json")
                .body(new CreateControlRequirement("New Control", "New Description", "{\"type\": \"control\"}"))
                .when()
                .post("/api/calm/domains/" + VALID_DOMAIN + "/controls")
                .then()
                .statusCode(201)
                .header("Location", containsString("/api/calm/domains/" + VALID_DOMAIN + "/controls/5"))
                .body("id", equalTo("5"))
                .body("name", equalTo("New Control"))
                .body("description", equalTo("New Description"));

        verify(mockControlStore).createControlRequirement(any(CreateControlRequirement.class), eq(VALID_DOMAIN));
    }

    @Test
    void return_404_when_creating_control_for_invalid_domain() {
        when(mockControlStore.createControlRequirement(any(CreateControlRequirement.class), eq(INVALID_DOMAIN)))
                .thenThrow(new DomainNotFoundException(INVALID_DOMAIN));

        given()
                .header("Content-Type", "application/json")
                .body(new CreateControlRequirement("Test", "Test Desc", "{}"))
                .when()
                .post("/api/calm/domains/" + INVALID_DOMAIN + "/controls")
                .then()
                .statusCode(404);

        verify(mockControlStore).createControlRequirement(any(CreateControlRequirement.class), eq(INVALID_DOMAIN));
    }
    @Test
    void return_a_400_when_an_invalid_format_of_domain_is_provided_on_create_control() {
        given()
                .header("Content-Type", "application/json")
                .body(new CreateControlRequirement("Test", "Test Desc", "{}"))
                .when()
                .post("/api/calm/domains/invalid_domain/controls")
                .then()
                .statusCode(400)
                .body(containsString(DOMAIN_MESSAGE));
    }
    // --- Requirement Version Endpoints ---

    @Test
    void return_a_400_when_an_invalid_format_of_domain_is_provided_on_get_requirement_versions() {
        given()
                .when()
                .get("/api/calm/domains/invalid_domain/controls/1/requirement/versions")
                .then()
                .statusCode(400)
                .body(containsString(DOMAIN_MESSAGE));
    }

    static Stream<Arguments> provideParametersForRequirementVersionTests() {
        return Stream.of(
                Arguments.of(INVALID_DOMAIN, new DomainNotFoundException(INVALID_DOMAIN), 404),
                Arguments.of(VALID_DOMAIN, new ControlNotFoundException(), 404),
                Arguments.of(VALID_DOMAIN, null, 200)
        );
    }

    @ParameterizedTest
    @MethodSource("provideParametersForRequirementVersionTests")
    void respond_correctly_to_get_requirement_versions_query(String domain, Throwable exceptionToThrow, int expectedStatusCode) throws Exception {
        if (exceptionToThrow != null) {
            when(mockControlStore.getRequirementVersions(anyString(), any(ResourceId.class))).thenThrow(exceptionToThrow);
        } else {
            when(mockControlStore.getRequirementVersions(anyString(), any(ResourceId.class))).thenReturn(List.of("1.0.0"));
        }

        if (expectedStatusCode == 200) {
            given()
                    .when()
                    .get("/api/calm/domains/" + domain + "/controls/1/requirement/versions")
                    .then()
                    .statusCode(expectedStatusCode)
                    .body("values", hasSize(1))
                    .body("values[0]", equalTo("1.0.0"));
        } else {
            given()
                    .when()
                    .get("/api/calm/domains/" + domain + "/controls/1/requirement/versions")
                    .then()
                    .statusCode(expectedStatusCode);
        }

        verify(mockControlStore).getRequirementVersions(eq(domain), any(ResourceId.class));
    }

    // --- Requirement for specific version ---

    @Test
    void return_a_400_when_an_invalid_format_of_domain_is_provided_on_get_requirement_for_version() {
        given()
                .when()
                .get("/api/calm/domains/invalid_domain/controls/1/requirement/versions/1.0.0")
                .then()
                .statusCode(400)
                .body(containsString(DOMAIN_MESSAGE));
    }

    @Test
    void return_a_400_when_an_invalid_format_of_version_is_provided_on_get_requirement_for_version() {
        given()
                .when()
                .get("/api/calm/domains/" + VALID_DOMAIN + "/controls/1/requirement/versions/1.0.invalid0")
                .then()
                .statusCode(400)
                .body(containsString(VERSION_OR_SHA_MESSAGE));
    }

    @Test
    void return_a_400_when_latest_is_requested_as_a_version_on_get_requirement_for_version() {
        given()
                .when()
                .get("/api/calm/domains/" + VALID_DOMAIN + "/controls/1/requirement/versions/latest")
                .then()
                .statusCode(400)
                .body(containsString(VERSION_OR_SHA_MESSAGE));
    }

    @Test
    void return_a_400_when_a_snapshot_version_is_provided_on_get_requirement_for_version() {
        // Control endpoints keep VERSION_OR_SHA_REGEX -- snapshots are scoped to the five
        // namespace resource types only, and must stay refused here.
        given()
                .when()
                .get("/api/calm/domains/" + VALID_DOMAIN + "/controls/1/requirement/versions/1.0.0-SNAPSHOT")
                .then()
                .statusCode(400)
                .body(containsString(VERSION_OR_SHA_MESSAGE));
    }

    static Stream<Arguments> provideParametersForGetRequirementTests() {
        return Stream.of(
                Arguments.of(INVALID_DOMAIN, new DomainNotFoundException(INVALID_DOMAIN), 404),
                Arguments.of(VALID_DOMAIN, new ControlNotFoundException(), 404),
                Arguments.of(VALID_DOMAIN, new ControlRequirementVersionNotFoundException(), 404),
                Arguments.of(VALID_DOMAIN, null, 200)
        );
    }

    @ParameterizedTest
    @MethodSource("provideParametersForGetRequirementTests")
    void respond_correctly_to_get_requirement_for_version(String domain, Throwable exceptionToThrow, int expectedStatusCode) throws Exception {
        if (exceptionToThrow != null) {
            when(mockControlStore.getRequirementForVersion(anyString(), any(ResourceId.class), anyString())).thenThrow(exceptionToThrow);
        } else {
            when(mockControlStore.getRequirementForVersion(anyString(), any(ResourceId.class), anyString())).thenReturn("{\"type\": \"requirement\"}");
        }

        if (expectedStatusCode == 200) {
            given()
                    .when()
                    .get("/api/calm/domains/" + domain + "/controls/1/requirement/versions/1.0.0")
                    .then()
                    .statusCode(expectedStatusCode)
                    .body("type", equalTo("requirement"));
        } else {
            given()
                    .when()
                    .get("/api/calm/domains/" + domain + "/controls/1/requirement/versions/1.0.0")
                    .then()
                    .statusCode(expectedStatusCode);
        }

        verify(mockControlStore).getRequirementForVersion(eq(domain), any(ResourceId.class), eq("1.0.0"));
    }

    // --- Configuration Endpoints ---

    @Test
    void return_a_400_when_an_invalid_format_of_domain_is_provided_on_get_configurations() {
        given()
                .when()
                .get("/api/calm/domains/invalid_domain/controls/1/configurations")
                .then()
                .statusCode(400)
                .body(containsString(DOMAIN_MESSAGE));
    }

    static Stream<Arguments> provideParametersForGetConfigurationsTests() {
        return Stream.of(
                Arguments.of(INVALID_DOMAIN, new DomainNotFoundException(INVALID_DOMAIN), 404),
                Arguments.of(VALID_DOMAIN, new ControlNotFoundException(), 404),
                Arguments.of(VALID_DOMAIN, null, 200)
        );
    }

    @ParameterizedTest
    @MethodSource("provideParametersForGetConfigurationsTests")
    void respond_correctly_to_get_configurations(String domain, Throwable exceptionToThrow, int expectedStatusCode) throws Exception {
        if (exceptionToThrow != null) {
            when(mockControlStore.getConfigurationDetailsForControl(anyString(), any(ResourceId.class))).thenThrow(exceptionToThrow);
        } else {
            when(mockControlStore.getConfigurationDetailsForControl(anyString(), any(ResourceId.class)))
                    .thenReturn(List.of(
                            new ControlConfigDetail(10, "config-a", "Config A Title"),
                            new ControlConfigDetail(20, "config-b", null)));
        }

        if (expectedStatusCode == 200) {
            given()
                    .when()
                    .get("/api/calm/domains/" + domain + "/controls/1/configurations")
                    .then()
                    .statusCode(expectedStatusCode)
                    .body("values", hasSize(2))
                    .body("values[0].id", equalTo("10"))
                    .body("values[0].name", equalTo("config-a"))
                    .body("values[0].title", equalTo("Config A Title"))
                    .body("values[1].id", equalTo("20"))
                    .body("values[1].name", equalTo("config-b"));
        } else {
            given()
                    .when()
                    .get("/api/calm/domains/" + domain + "/controls/1/configurations")
                    .then()
                    .statusCode(expectedStatusCode);
        }

        verify(mockControlStore).getConfigurationDetailsForControl(domain, new NumericResourceId(1));
    }

    @Test
    void return_empty_configurations_for_control_with_none() throws Exception {
        when(mockControlStore.getConfigurationDetailsForControl(VALID_DOMAIN, new NumericResourceId(1))).thenReturn(List.of());

        given()
                .when()
                .get("/api/calm/domains/" + VALID_DOMAIN + "/controls/1/configurations")
                .then()
                .statusCode(200)
                .body("values", is(empty()));

        verify(mockControlStore).getConfigurationDetailsForControl(VALID_DOMAIN, new NumericResourceId(1));
    }

    // --- Configuration Version Endpoints ---

    @Test
    void return_a_400_when_an_invalid_format_of_domain_is_provided_on_get_configuration_versions() {
        given()
                .when()
                .get("/api/calm/domains/invalid_domain/controls/1/configurations/10/versions")
                .then()
                .statusCode(400)
                .body(containsString(DOMAIN_MESSAGE));
    }

    static Stream<Arguments> provideParametersForGetConfigurationVersionsTests() {
        return Stream.of(
                Arguments.of(INVALID_DOMAIN, new DomainNotFoundException(INVALID_DOMAIN), 404),
                Arguments.of(VALID_DOMAIN, new ControlNotFoundException(), 404),
                Arguments.of(VALID_DOMAIN, new ControlConfigurationNotFoundException(), 404),
                Arguments.of(VALID_DOMAIN, null, 200)
        );
    }

    @ParameterizedTest
    @MethodSource("provideParametersForGetConfigurationVersionsTests")
    void respond_correctly_to_get_configuration_versions(String domain, Throwable exceptionToThrow, int expectedStatusCode) throws Exception {
        if (exceptionToThrow != null) {
            when(mockControlStore.getConfigurationVersions(anyString(), any(ResourceId.class), any(ResourceId.class))).thenThrow(exceptionToThrow);
        } else {
            when(mockControlStore.getConfigurationVersions(anyString(), any(ResourceId.class), any(ResourceId.class))).thenReturn(List.of("1.0.0", "2.0.0"));
        }

        if (expectedStatusCode == 200) {
            given()
                    .when()
                    .get("/api/calm/domains/" + domain + "/controls/1/configurations/10/versions")
                    .then()
                    .statusCode(expectedStatusCode)
                    .body("values", hasSize(2))
                    .body("values[0]", equalTo("1.0.0"))
                    .body("values[1]", equalTo("2.0.0"));
        } else {
            given()
                    .when()
                    .get("/api/calm/domains/" + domain + "/controls/1/configurations/10/versions")
                    .then()
                    .statusCode(expectedStatusCode);
        }

        verify(mockControlStore).getConfigurationVersions(domain, new NumericResourceId(1), new NumericResourceId(10));
    }

    // --- Configuration for specific version ---

    @Test
    void return_a_400_when_an_invalid_format_of_domain_is_provided_on_get_configuration_for_version() {
        given()
                .when()
                .get("/api/calm/domains/invalid_domain/controls/1/configurations/10/versions/1.0.0")
                .then()
                .statusCode(400)
                .body(containsString(DOMAIN_MESSAGE));
    }

    @Test
    void return_a_400_when_an_invalid_format_of_version_is_provided_on_get_configuration_for_version() {
        given()
                .when()
                .get("/api/calm/domains/" + VALID_DOMAIN + "/controls/1/configurations/10/versions/1.0.invalid0")
                .then()
                .statusCode(400)
                .body(containsString(VERSION_MESSAGE));
    }

    @Test
    void return_a_400_when_a_snapshot_version_is_provided_on_get_configuration_for_version() {
        given()
                .when()
                .get("/api/calm/domains/" + VALID_DOMAIN + "/controls/1/configurations/10/versions/1.0.0-SNAPSHOT")
                .then()
                .statusCode(400)
                .body(containsString(VERSION_MESSAGE));
    }

    static Stream<Arguments> provideParametersForGetConfigurationForVersionTests() {
        return Stream.of(
                Arguments.of(INVALID_DOMAIN, new DomainNotFoundException(INVALID_DOMAIN), 404),
                Arguments.of(VALID_DOMAIN, new ControlNotFoundException(), 404),
                Arguments.of(VALID_DOMAIN, new ControlConfigurationNotFoundException(), 404),
                Arguments.of(VALID_DOMAIN, new ControlConfigurationVersionNotFoundException(), 404),
                Arguments.of(VALID_DOMAIN, null, 200)
        );
    }

    @ParameterizedTest
    @MethodSource("provideParametersForGetConfigurationForVersionTests")
    void respond_correctly_to_get_configuration_for_version(String domain, Throwable exceptionToThrow, int expectedStatusCode) throws Exception {
        if (exceptionToThrow != null) {
            when(mockControlStore.getConfigurationForVersion(anyString(), any(ResourceId.class), any(ResourceId.class), anyString())).thenThrow(exceptionToThrow);
        } else {
            when(mockControlStore.getConfigurationForVersion(anyString(), any(ResourceId.class), any(ResourceId.class), anyString())).thenReturn("{\"version\": \"specific\"}");
        }

        if (expectedStatusCode == 200) {
            given()
                    .when()
                    .get("/api/calm/domains/" + domain + "/controls/1/configurations/10/versions/1.0.0")
                    .then()
                    .statusCode(expectedStatusCode)
                    .body("version", equalTo("specific"));
        } else {
            given()
                    .when()
                    .get("/api/calm/domains/" + domain + "/controls/1/configurations/10/versions/1.0.0")
                    .then()
                    .statusCode(expectedStatusCode);
        }

        verify(mockControlStore).getConfigurationForVersion(domain, new NumericResourceId(1), new NumericResourceId(10), "1.0.0");
    }

    // --- createRequirementForVersion ---

    @Test
    void return_a_400_when_an_invalid_format_of_domain_is_provided_on_create_requirement_version() {
        given()
                .header("Content-Type", "application/json")
                .body(new CreateControlRequirement("n", "d", "{}"))
                .when()
                .post("/api/calm/domains/invalid_domain/controls/1/requirement/versions/2.0.0")
                .then()
                .statusCode(400)
                .body(containsString(DOMAIN_MESSAGE));
    }

    @Test
    void return_a_400_when_an_invalid_format_of_version_is_provided_on_create_requirement_version() {
        given()
                .header("Content-Type", "application/json")
                .body(new CreateControlRequirement("n", "d", "{}"))
                .when()
                .post("/api/calm/domains/" + VALID_DOMAIN + "/controls/1/requirement/versions/1.0invalid.1")
                .then()
                .statusCode(400)
                .body(containsString(VERSION_MESSAGE));
    }

    @Test
    void return_a_400_when_a_snapshot_version_is_provided_on_create_requirement_version() {
        given()
                .header("Content-Type", "application/json")
                .body(new CreateControlRequirement("n", "d", "{}"))
                .when()
                .post("/api/calm/domains/" + VALID_DOMAIN + "/controls/1/requirement/versions/1.0.0-SNAPSHOT")
                .then()
                .statusCode(400)
                .body(containsString(VERSION_MESSAGE));
    }

    static Stream<Arguments> provideParametersForCreateRequirementVersionTests() {
        return Stream.of(
                Arguments.of(new DomainNotFoundException(INVALID_DOMAIN), 404),
                Arguments.of(new ControlNotFoundException(), 404),
                Arguments.of(new ControlRequirementVersionExistsException(), 409),
                Arguments.of(new JsonParseException(), 400),
                Arguments.of(StorageWriteException.capacityExceeded(new RuntimeException("too big")), 413),
                Arguments.of(StorageWriteException.writeFailed(new RuntimeException("write failed")), 500),
                Arguments.of(null, 201)
        );
    }

    @ParameterizedTest
    @MethodSource("provideParametersForCreateRequirementVersionTests")
    void respond_correctly_to_create_requirement_version(Throwable exceptionToThrow, int expectedStatusCode) throws Exception {
        if (exceptionToThrow != null) {
            doThrow(exceptionToThrow).when(mockControlStore)
                    .createRequirementForVersion(anyString(), anyInt(), anyString(), any(CreateControlRequirement.class));
        } else {
            doNothing().when(mockControlStore)
                    .createRequirementForVersion(anyString(), anyInt(), anyString(), any(CreateControlRequirement.class));
        }

        Object envelopeBody = new CreateControlRequirement("n", "d", "{\"type\": \"req-v2\"}");

        if (expectedStatusCode == 201) {
            given()
                    .header("Content-Type", "application/json")
                    .body(envelopeBody)
                    .when()
                    .post("/api/calm/domains/" + VALID_DOMAIN + "/controls/1/requirement/versions/2.0.0")
                    .then()
                    .statusCode(expectedStatusCode)
                    .header("Location", containsString("/api/calm/domains/" + VALID_DOMAIN + "/controls/1/requirement/versions/2.0.0"));
        } else {
            given()
                    .header("Content-Type", "application/json")
                    .body(envelopeBody)
                    .when()
                    .post("/api/calm/domains/" + VALID_DOMAIN + "/controls/1/requirement/versions/2.0.0")
                    .then()
                    .statusCode(expectedStatusCode);
        }
    }

    // --- createControlConfiguration ---

    @Test
    void return_201_when_creating_configuration_for_valid_control() throws Exception {
        when(mockControlStore.createControlConfiguration(any(CreateControlConfiguration.class), eq(VALID_DOMAIN), eq(1)))
                .thenReturn(42);

        given()
                .header("Content-Type", "application/json")
                .body(new CreateControlConfiguration("{\"setting\": \"enabled\"}"))
                .when()
                .post("/api/calm/domains/" + VALID_DOMAIN + "/controls/1/configurations")
                .then()
                .statusCode(201)
                .header("Location", containsString("/api/calm/domains/" + VALID_DOMAIN + "/controls/1/configurations/42"));
    }

    @Test
    void return_404_when_creating_configuration_for_invalid_domain() throws Exception {
        when(mockControlStore.createControlConfiguration(any(CreateControlConfiguration.class), eq(INVALID_DOMAIN), eq(1)))
                .thenThrow(new DomainNotFoundException(INVALID_DOMAIN));

        given()
                .header("Content-Type", "application/json")
                .body(new CreateControlConfiguration("{}"))
                .when()
                .post("/api/calm/domains/" + INVALID_DOMAIN + "/controls/1/configurations")
                .then()
                .statusCode(404);
    }

    @Test
    void return_404_when_creating_configuration_for_invalid_control() throws Exception {
        when(mockControlStore.createControlConfiguration(any(CreateControlConfiguration.class), eq(VALID_DOMAIN), eq(999)))
                .thenThrow(new ControlNotFoundException());

        given()
                .header("Content-Type", "application/json")
                .body(new CreateControlConfiguration("{}"))
                .when()
                .post("/api/calm/domains/" + VALID_DOMAIN + "/controls/999/configurations")
                .then()
                .statusCode(404);
    }

    @Test
    void return_a_400_when_an_invalid_format_of_domain_is_provided_on_create_configuration() {
        given()
                .header("Content-Type", "application/json")
                .body(new CreateControlConfiguration("{}"))
                .when()
                .post("/api/calm/domains/invalid_domain/controls/1/configurations")
                .then()
                .statusCode(400)
                .body(containsString(DOMAIN_MESSAGE));
    }

    // --- createConfigurationForVersion ---

    @Test
    void return_a_400_when_an_invalid_format_of_domain_is_provided_on_create_configuration_version() {
        given()
                .header("Content-Type", "application/json")
                .body(new CreateControlConfiguration("{}"))
                .when()
                .post("/api/calm/domains/invalid_domain/controls/1/configurations/10/versions/2.0.0")
                .then()
                .statusCode(400)
                .body(containsString(DOMAIN_MESSAGE));
    }

    @Test
    void return_a_400_when_an_invalid_format_of_version_is_provided_on_create_configuration_version() {
        given()
                .header("Content-Type", "application/json")
                .body(new CreateControlConfiguration("{}"))
                .when()
                .post("/api/calm/domains/" + VALID_DOMAIN + "/controls/1/configurations/10/versions/1.0invalid.1")
                .then()
                .statusCode(400)
                .body(containsString(VERSION_MESSAGE));
    }

    @Test
    void return_a_400_when_a_snapshot_version_is_provided_on_create_configuration_version() {
        given()
                .header("Content-Type", "application/json")
                .body(new CreateControlConfiguration("{}"))
                .when()
                .post("/api/calm/domains/" + VALID_DOMAIN + "/controls/1/configurations/10/versions/1.0.0-SNAPSHOT")
                .then()
                .statusCode(400)
                .body(containsString(VERSION_MESSAGE));
    }

    static Stream<Arguments> provideParametersForCreateConfigurationVersionTests() {
        return Stream.of(
                Arguments.of(new DomainNotFoundException(INVALID_DOMAIN), 404),
                Arguments.of(new ControlNotFoundException(), 404),
                Arguments.of(new ControlConfigurationNotFoundException(), 404),
                Arguments.of(new ControlConfigurationVersionExistsException(), 409),
                Arguments.of(new JsonParseException(), 400),
                Arguments.of(StorageWriteException.capacityExceeded(new RuntimeException("too big")), 413),
                Arguments.of(StorageWriteException.writeFailed(new RuntimeException("write failed")), 500),
                Arguments.of(null, 201)
        );
    }

    @ParameterizedTest
    @MethodSource("provideParametersForCreateConfigurationVersionTests")
    void respond_correctly_to_create_configuration_version(Throwable exceptionToThrow, int expectedStatusCode) throws Exception {
        if (exceptionToThrow != null) {
            doThrow(exceptionToThrow).when(mockControlStore)
                    .createConfigurationForVersion(anyString(), anyInt(), anyInt(), anyString(), any(CreateControlConfiguration.class));
        } else {
            doNothing().when(mockControlStore)
                    .createConfigurationForVersion(anyString(), anyInt(), anyInt(), anyString(), any(CreateControlConfiguration.class));
        }

        Object envelopeBody = new CreateControlConfiguration("{\"setting\": \"v2\"}");

        if (expectedStatusCode == 201) {
            given()
                    .header("Content-Type", "application/json")
                    .body(envelopeBody)
                    .when()
                    .post("/api/calm/domains/" + VALID_DOMAIN + "/controls/1/configurations/10/versions/2.0.0")
                    .then()
                    .statusCode(expectedStatusCode)
                    .header("Location", containsString("/api/calm/domains/" + VALID_DOMAIN + "/controls/1/configurations/10/versions/2.0.0"));
        } else {
            given()
                    .header("Content-Type", "application/json")
                    .body(envelopeBody)
                    .when()
                    .post("/api/calm/domains/" + VALID_DOMAIN + "/controls/1/configurations/10/versions/2.0.0")
                    .then()
                    .statusCode(expectedStatusCode);
        }
    }

    @Test
    void return_a_400_when_an_invalid_format_of_domain_is_provided_on_delete_control_requirement() {
        given()
                .when()
                .delete("/api/calm/domains/invalid_domain/controls/1")
                .then()
                .statusCode(400)
                .body(containsString(DOMAIN_MESSAGE));
    }

    static Stream<Arguments> provideParametersForDeleteControlRequirementTests() {
        return Stream.of(
                Arguments.of(new DomainNotFoundException(INVALID_DOMAIN), 404),
                Arguments.of(new ControlNotFoundException(), 404),
                Arguments.of(new ControlHasConfigurationsException(1, 2), 409),
                Arguments.of(null, 204)
        );
    }

    @ParameterizedTest
    @MethodSource("provideParametersForDeleteControlRequirementTests")
    void respond_correctly_to_delete_control_requirement(Throwable exceptionToThrow, int expectedStatusCode) throws Exception {
        if (exceptionToThrow != null) {
            doThrow(exceptionToThrow).when(mockControlStore).deleteControlRequirement(VALID_DOMAIN, 1);
        }

        given()
                .when()
                .delete("/api/calm/domains/" + VALID_DOMAIN + "/controls/1")
                .then()
                .statusCode(expectedStatusCode);

        verify(mockControlStore, times(1)).deleteControlRequirement(VALID_DOMAIN, 1);
    }

    @Test
    void return_a_400_when_an_invalid_format_of_domain_is_provided_on_delete_control_configuration() {
        given()
                .when()
                .delete("/api/calm/domains/invalid_domain/controls/1/configurations/10")
                .then()
                .statusCode(400)
                .body(containsString(DOMAIN_MESSAGE));
    }

    static Stream<Arguments> provideParametersForDeleteControlConfigurationTests() {
        return Stream.of(
                Arguments.of(new DomainNotFoundException(INVALID_DOMAIN), 404),
                Arguments.of(new ControlNotFoundException(), 404),
                Arguments.of(new ControlConfigurationNotFoundException(), 404),
                Arguments.of(null, 204)
        );
    }

    @ParameterizedTest
    @MethodSource("provideParametersForDeleteControlConfigurationTests")
    void respond_correctly_to_delete_control_configuration(Throwable exceptionToThrow, int expectedStatusCode) throws Exception {
        if (exceptionToThrow != null) {
            doThrow(exceptionToThrow).when(mockControlStore).deleteControlConfiguration(VALID_DOMAIN, 1, 10);
        }

        given()
                .when()
                .delete("/api/calm/domains/" + VALID_DOMAIN + "/controls/1/configurations/10")
                .then()
                .statusCode(expectedStatusCode);

        verify(mockControlStore, times(1)).deleteControlConfiguration(VALID_DOMAIN, 1, 10);
    }
}
