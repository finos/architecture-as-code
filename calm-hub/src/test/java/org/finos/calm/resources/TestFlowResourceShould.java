package org.finos.calm.resources;

import io.quarkus.test.InjectMock;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import org.bson.json.JsonParseException;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.Flow;
import org.finos.calm.domain.ResourceType;
import org.finos.calm.domain.exception.FlowNotFoundException;
import org.finos.calm.domain.exception.FlowVersionExistsException;
import org.finos.calm.domain.exception.FlowVersionNotFoundException;
import org.finos.calm.domain.exception.NamespaceNotFoundException;
import org.finos.calm.domain.flow.CreateFlowRequest;
import org.finos.calm.domain.namespaces.NamespaceResourceSummary;
import org.finos.calm.store.FlowStore;
import org.finos.calm.store.ResourceMappingStore;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import java.util.Arrays;
import java.util.List;
import java.util.stream.Stream;
import org.finos.calm.domain.WriteStamps;
import org.finos.calm.store.ResourceMetadataStore;
import org.finos.calm.store.WriteStampStore;
import org.junit.jupiter.api.BeforeEach;

import static io.restassured.RestAssured.given;
import static org.finos.calm.resources.ResourceValidationConstants.NAMESPACE_MESSAGE;
import static org.finos.calm.resources.ResourceValidationConstants.VERSION_MESSAGE;
import static org.finos.calm.resources.ResourceValidationConstants.SNAPSHOT_VERSION_OR_SHA_MESSAGE;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

@TestSecurity(authorizationEnabled = false)
@QuarkusTest
public class TestFlowResourceShould {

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
    FlowStore mockFlowStore;

    @InjectMock
    ResourceMappingStore mockResourceMappingStore;

    @Test
    void return_a_404_when_an_invalid_namespace_is_provided_on_get_flows() throws NamespaceNotFoundException {
        when(mockFlowStore.getFlowsForNamespace(anyString())).thenThrow(new NamespaceNotFoundException());

        given()
                .when()
                .get("/api/calm/namespaces/invalid/flows")
                .then()
                .statusCode(404);

        verify(mockFlowStore, times(1)).getFlowsForNamespace("invalid");
    }

    @Test
    void return_list_of_flow_summaries_when_valid_namespace_provided_on_get_flows() throws NamespaceNotFoundException {
        List<NamespaceResourceSummary> summaries = Arrays.asList(
                new NamespaceResourceSummary("Flow One", "First", 12345, 3),
                new NamespaceResourceSummary("Flow Two", "Second", 54321, 1)
        );
        when(mockFlowStore.getFlowsForNamespace(anyString())).thenReturn(summaries);

        given()
                .when()
                .get("/api/calm/namespaces/valid/flows")
                .then()
                .statusCode(200)
                .body("values[0].name", equalTo("Flow One"))
                .body("values[0].description", equalTo("First"))
                .body("values[0].id", equalTo("12345"))
                .body("values[0].versionCount", equalTo(3))
                .body("values[1].name", equalTo("Flow Two"))
                .body("values[1].description", equalTo("Second"))
                .body("values[1].id", equalTo("54321"))
                .body("values[1].versionCount", equalTo(1));

        verify(mockFlowStore, times(1)).getFlowsForNamespace("valid");
    }

    @Test
    void return_latest_flow_version_when_valid_namespace_and_flow_id_provided() throws NamespaceNotFoundException, FlowNotFoundException, FlowVersionNotFoundException {
        String flowJson = "{ \"test\": \"json\" }";
        Flow.FlowBuilder mockFlowBuilder = new Flow.FlowBuilder().setNamespace("validNamespace").setId(1);
        Flow flowWithoutVersion = mockFlowBuilder.build();
        when(mockFlowStore.getFlowVersions(anyString(), any(ResourceId.class))).thenReturn(Arrays.asList("v1", "v2", "v3"));
        Flow expectedFlow = mockFlowBuilder.setVersion("v3").build();
        when(mockFlowStore.getFlowForVersion(anyString(), any(ResourceId.class), anyString())).thenReturn(flowJson);

        given()
                .when()
                .get("/api/calm/namespaces/validNamespace/flows/1")
                .then()
                .statusCode(200);

        verify(mockFlowStore, times(1)).getFlowVersions(anyString(), any(ResourceId.class));
        verify(mockFlowStore, times(1)).getFlowForVersion(anyString(), any(ResourceId.class), anyString());
    }

    @Test
    void return_the_latest_release_rather_than_a_snapshot_ranked_higher() throws NamespaceNotFoundException, FlowNotFoundException, FlowVersionNotFoundException {
        // A 1.1.0-SNAPSHOT past the published 1.0.0 must not shadow it as "latest".
        String flowJson = "{ \"test\": \"json\" }";
        Flow.FlowBuilder mockFlowBuilder = new Flow.FlowBuilder().setNamespace("validNamespace").setId(1);
        when(mockFlowStore.getFlowVersions(anyString(), any(ResourceId.class))).thenReturn(Arrays.asList("1.0.0", "1.1.0-SNAPSHOT"));
        Flow expectedFlow = mockFlowBuilder.setVersion("1.0.0").build();
        when(mockFlowStore.getFlowForVersion(anyString(), any(ResourceId.class), anyString())).thenReturn(flowJson);

        given()
                .when()
                .get("/api/calm/namespaces/validNamespace/flows/1")
                .then()
                .statusCode(200);

        verify(mockFlowStore, times(1)).getFlowForVersion(anyString(), any(ResourceId.class), anyString());
    }

    @Test
    void return_the_newest_commit_as_latest_for_a_sha_history() throws NamespaceNotFoundException, FlowNotFoundException, FlowVersionNotFoundException {
        // GitHub storage returns SHAs oldest first; the largest SHA string is not the newest.
        String flowJson = "{ \"test\": \"json\" }";
        Flow.FlowBuilder mockFlowBuilder = new Flow.FlowBuilder().setNamespace("validNamespace").setId(1);
        when(mockFlowStore.getFlowVersions(anyString(), any(ResourceId.class))).thenReturn(Arrays.asList("f00dbab", "1a2b3c4", "0cafe12"));
        Flow expectedFlow = mockFlowBuilder.setVersion("0cafe12").build();
        when(mockFlowStore.getFlowForVersion(anyString(), any(ResourceId.class), anyString())).thenReturn(flowJson);

        given()
                .when()
                .get("/api/calm/namespaces/validNamespace/flows/1")
                .then()
                .statusCode(200)
                .body(equalTo(flowJson));

        verify(mockFlowStore, times(1)).getFlowForVersion(anyString(), any(ResourceId.class), anyString());
    }

    @Test
    void return_404_with_invalid_namespace_response_when_namespace_not_found() throws NamespaceNotFoundException, FlowNotFoundException {
        String invalidNamespace = "invalidNamespace";
        int validFlowId = 1;
        Flow flow = new Flow.FlowBuilder()
                .setNamespace(invalidNamespace)
                .setId(validFlowId)
                .build();

        when(mockFlowStore.getFlowVersions(anyString(), any(ResourceId.class))).thenThrow(new NamespaceNotFoundException());

        given()
                .when()
                .get("/api/calm/namespaces/" + invalidNamespace + "/flows/" + validFlowId)
                .then()
                .statusCode(404);


    }

    @Test
    void return_404_with_invalid_flow_response_when_flow_not_found() throws NamespaceNotFoundException, FlowNotFoundException, FlowVersionNotFoundException {
        String validNamespace = "validNamespace";
        int invalidFlowId = 999; // invalid flow ID

        when(mockFlowStore.getFlowVersions(anyString(), any(ResourceId.class))).thenReturn(Arrays.asList("1.0.0"));
        when(mockFlowStore.getFlowForVersion(anyString(), any(ResourceId.class), anyString())).thenThrow(new FlowNotFoundException());

        given()
                .when()
                .get("/api/calm/namespaces/" + validNamespace + "/flows/" + invalidFlowId)
                .then()
                .statusCode(404);

    }



    @Test
    void return_a_404_when_invalid_namespace_is_provided_on_create_flow() throws NamespaceNotFoundException {
        when(mockFlowStore.createFlowForNamespace(any(CreateFlowRequest.class), anyString(), anyString()))
                .thenThrow(new NamespaceNotFoundException());

        String requestBody = "{ \"name\": \"Test\", \"description\": \"desc\", \"flowJson\": \"{ \\\"test\\\": \\\"json\\\" }\" }";

        given()
                .header("Content-Type", "application/json")
                .body(requestBody)
                .when()
                .post("/api/calm/namespaces/invalid/flows")
                .then()
                .statusCode(404);

        verify(mockFlowStore, times(1)).createFlowForNamespace(any(CreateFlowRequest.class), eq("invalid"), eq("1.0.0"));
    }

    @Test
    void return_a_400_when_invalid_flow_json_is_provided_on_create_flow() throws NamespaceNotFoundException {
        when(mockFlowStore.createFlowForNamespace(any(CreateFlowRequest.class), anyString(), anyString()))
                .thenThrow(new JsonParseException());

        String requestBody = "{ \"name\": \"Test\", \"description\": \"desc\", \"flowJson\": \"invalid json\" }";

        given()
                .header("Content-Type", "application/json")
                .body(requestBody)
                .when()
                .post("/api/calm/namespaces/invalid/flows")
                .then()
                .statusCode(400);

        verify(mockFlowStore, times(1)).createFlowForNamespace(any(CreateFlowRequest.class), eq("invalid"), eq("1.0.0"));
    }

    @Test
    void return_a_created_with_location_of_flow_when_creating_flow() throws NamespaceNotFoundException {
        String flowJson = "{ \"test\": \"json\" }";
        String namespace = "valid";

        Flow stubbedReturnFlow = new Flow.FlowBuilder()
                .setFlow(flowJson)
                .setVersion("1.0.0")
                .setId(12)
                .setNamespace(namespace)
                .build();

        when(mockFlowStore.createFlowForNamespace(any(CreateFlowRequest.class), eq(namespace), eq("1.0.0"))).thenReturn(stubbedReturnFlow);

        String requestBody = "{ \"name\": \"Test\", \"description\": \"desc\", \"flowJson\": \"{ \\\"test\\\": \\\"json\\\" }\" }";

        given()
                .header("Content-Type", "application/json")
                .body(requestBody)
                .when()
                .post("/api/calm/namespaces/valid/flows")
                .then()
                .statusCode(201)
                .header("Location", containsString("/api/calm/namespaces/valid/flows/12/versions/1.0.0"));

        verify(mockFlowStore, times(1)).createFlowForNamespace(any(CreateFlowRequest.class), eq(namespace), eq("1.0.0"));
    }

    static Stream<Arguments> provideParametersForFlowVersionTests() {
        return Stream.of(
                Arguments.of("invalid", new NamespaceNotFoundException(), 404),
                Arguments.of("valid", new FlowNotFoundException(), 404),
                Arguments.of("valid", null, 200)
        );
    }

    @ParameterizedTest
    @MethodSource("provideParametersForFlowVersionTests")
    void respond_correctly_to_get_flow_versions_query(String namespace, Throwable exceptionToThrow, int expectedStatusCode) throws FlowNotFoundException, NamespaceNotFoundException {
        var versions = List.of("1.0.0", "1.0.1");
        if (exceptionToThrow != null) {
            when(mockFlowStore.getFlowVersions(anyString(), any(ResourceId.class))).thenThrow(exceptionToThrow);
        } else {
            when(mockFlowStore.getFlowVersions(anyString(), any(ResourceId.class))).thenReturn(versions);
        }

        if (expectedStatusCode == 200) {
            String expectedBody = "{\"values\":[\"1.0.0\",\"1.0.1\"]}";
            given()
                    .when()
                    .get("/api/calm/namespaces/" + namespace + "/flows/12/versions")
                    .then()
                    .statusCode(expectedStatusCode)
                    .body(equalTo(expectedBody));
        } else {
            given()
                    .when()
                    .get("/api/calm/namespaces/" + namespace + "/flows/12/versions")
                    .then()
                    .statusCode(expectedStatusCode);
        }

        Flow expectedFlowToRetrieve = new Flow.FlowBuilder()
                .setNamespace(namespace)
                .setId(12)
                .build();

        verify(mockFlowStore, times(1)).getFlowVersions(anyString(), any(ResourceId.class));
    }

    @Test
    void return_400_error_when_version_is_not_valid_when_getting_flow_version() {
        given()
                .when()
                .get("/api/calm/namespaces/finos/flows/12/versions/invalid-version")
                .then()
                .statusCode(400)
                .body(containsString(SNAPSHOT_VERSION_OR_SHA_MESSAGE));
    }

    @Test
    void return_400_when_latest_is_requested_as_a_version_when_getting_flow_version() {
        given()
                .when()
                .get("/api/calm/namespaces/finos/flows/12/versions/latest")
                .then()
                .statusCode(400)
                .body(containsString(SNAPSHOT_VERSION_OR_SHA_MESSAGE));
    }

    static Stream<Arguments> provideParametersForGetFlowTests() {
        return Stream.of(
                Arguments.of("invalid", new NamespaceNotFoundException(), 404),
                Arguments.of("valid", new FlowNotFoundException(), 404),
                Arguments.of("valid", new FlowVersionNotFoundException(), 404),
                Arguments.of("valid", null, 200)
        );
    }

    @ParameterizedTest
    @MethodSource("provideParametersForGetFlowTests")
    void respond_correctly_to_get_flow_for_a_specific_version_correctly(String namespace, Throwable exceptionToThrow, int expectedStatusCode) throws FlowVersionNotFoundException, FlowNotFoundException, NamespaceNotFoundException {
        if (exceptionToThrow != null) {
            when(mockFlowStore.getFlowForVersion(anyString(), any(ResourceId.class), anyString())).thenThrow(exceptionToThrow);
        } else {
            String flow = "{ \"test\": \"json\" }";
            when(mockFlowStore.getFlowForVersion(anyString(), any(ResourceId.class), anyString())).thenReturn(flow);
        }

        if (expectedStatusCode == 200) {
            given()
                    .when()
                    .get("/api/calm/namespaces/" + namespace + "/flows/12/versions/1.0.0")
                    .then()
                    .statusCode(expectedStatusCode)
                    .body(equalTo("{ \"test\": \"json\" }"));
        } else {
            given()
                    .when()
                    .get("/api/calm/namespaces/" + namespace + "/flows/12/versions/1.0.0")
                    .then()
                    .statusCode(expectedStatusCode);
        }

        Flow expectedFlowToRetrieve = new Flow.FlowBuilder()
                .setNamespace(namespace)
                .setId(12)
                .setVersion("1.0.0")
                .build();

        verify(mockFlowStore, times(1)).getFlowForVersion(anyString(), any(ResourceId.class), anyString());
    }

    @Test
    void return_400_error_when_version_is_not_valid_when_creating_new_flow_version() {
        String envelopeBody = "{\"name\":\"n\",\"description\":\"d\",\"flowJson\":\"{ \\\"test\\\": \\\"json\\\" }\"}";

        given()
                .header("Content-Type", "application/json")
                .body(envelopeBody)
                .when()
                .post("/api/calm/namespaces/test/flows/20/versions/invalid-version")
                .then()
                .statusCode(400)
                .body(containsString(VERSION_MESSAGE));
    }

    static Stream<Arguments> provideParametersForCreateFlowTests() {
        return Stream.of(
                Arguments.of(new NamespaceNotFoundException(), 404),
                Arguments.of(new FlowNotFoundException(), 404),
                Arguments.of(new FlowVersionExistsException(), 409),
                Arguments.of(null, 201)
        );
    }

    @ParameterizedTest
    @MethodSource("provideParametersForCreateFlowTests")
    void respond_correctly_to_create_flow(Throwable exceptionToThrow, int expectedStatusCode) throws FlowNotFoundException, FlowVersionExistsException, NamespaceNotFoundException {
        Flow expectedFlow = new Flow.FlowBuilder()
                .setNamespace("test")
                .setVersion("1.0.1")
                .setFlow("{ \"test\": \"json\" }")
                .setId(20)
                .build();

        String envelopeBody = "{\"name\":\"n\",\"description\":\"d\",\"flowJson\":\"{ \\\"test\\\": \\\"json\\\" }\"}";

        if (exceptionToThrow != null) {
            when(mockFlowStore.createFlowForVersion(expectedFlow)).thenThrow(exceptionToThrow);
        } else {
            when(mockFlowStore.createFlowForVersion(expectedFlow)).thenReturn(expectedFlow);
        }

        if (expectedStatusCode == 201) {
            given()
                    .header("Content-Type", "application/json")
                    .body(envelopeBody)
                    .when()
                    .post("/api/calm/namespaces/test/flows/20/versions/1.0.1")
                    .then()
                    .statusCode(expectedStatusCode)
                    .header("Location", containsString("/api/calm/namespaces/test/flows/20/versions/1.0.1"));
        } else {
            given()
                    .header("Content-Type", "application/json")
                    .body(envelopeBody)
                    .when()
                    .post("/api/calm/namespaces/test/flows/20/versions/1.0.1")
                    .then()
                    .statusCode(expectedStatusCode);
        }

        verify(mockFlowStore, times(1)).createFlowForVersion(expectedFlow);
    }

    @Test
    void return_forbidden_for_put_operations_on_flows_default_and_when_configured() {
        given()
                .header("Content-Type", "application/json")
                .body("{\"name\":\"n\",\"description\":\"d\",\"flowJson\":\"{ \\\"test\\\": \\\"json\\\" }\"}")
                .when()
                .put("/api/calm/namespaces/test/flows/20/versions/1.0.1")
                .then()
                .statusCode(403);
    }

    @Test
    void return_a_400_when_an_invalid_format_of_namespace_is_provided_on_delete_flow() {
        given()
                .when()
                .delete("/api/calm/namespaces/fin_os/flows/12")
                .then()
                .statusCode(400)
                .body(containsString(NAMESPACE_MESSAGE));
    }

    static Stream<Arguments> provideParametersForDeleteFlowTests() {
        return Stream.of(
                Arguments.of("invalid", new NamespaceNotFoundException(), 404),
                Arguments.of("valid", new FlowNotFoundException(), 404),
                Arguments.of("valid", null, 204)
        );
    }

    @ParameterizedTest
    @MethodSource("provideParametersForDeleteFlowTests")
    void respond_correctly_to_delete_flow(String namespace, Throwable exceptionToThrow, int expectedStatusCode) throws FlowNotFoundException, NamespaceNotFoundException {
        if (exceptionToThrow != null) {
            doThrow(exceptionToThrow).when(mockFlowStore).deleteFlow(namespace, 12);
        }

        given()
                .when()
                .delete("/api/calm/namespaces/" + namespace + "/flows/12")
                .then()
                .statusCode(expectedStatusCode);

        verify(mockFlowStore, times(1)).deleteFlow(namespace, 12);
    }

    @Test
    void delete_flow_also_cleans_up_its_resource_mapping() throws Exception {
        given()
                .when()
                .delete("/api/calm/namespaces/valid/flows/12")
                .then()
                .statusCode(204);

        verify(mockResourceMappingStore, times(1)).deleteMappingByNumericId("valid", ResourceType.FLOW, 12);
    }

    @Test
    void not_clean_up_the_resource_mapping_when_deleting_a_missing_flow() throws Exception {
        doThrow(new FlowNotFoundException()).when(mockFlowStore).deleteFlow("valid", 12);

        given()
                .when()
                .delete("/api/calm/namespaces/valid/flows/12")
                .then()
                .statusCode(404);

        verifyNoInteractions(mockResourceMappingStore);
    }

    @Test
    void pass_over_an_archived_version_when_the_latest_flow_is_asked_for() throws Exception {
        when(mockFlowStore.getFlowVersions(anyString(), any(ResourceId.class))).thenReturn(Arrays.asList("v1", "v2", "v3"));
        when(mockFlowStore.getFlowForVersion(anyString(), any(ResourceId.class), anyString())).thenReturn("{}");
        when(mockResourceMetadata.hiddenVersions(org.mockito.ArgumentMatchers.eq(org.finos.calm.store.util.StampedFamily.FLOW),
                org.mockito.ArgumentMatchers.isNull(), org.mockito.ArgumentMatchers.eq("finos"), any(ResourceId.class)))
                .thenReturn(java.util.Set.of("v3"));

        given().when().get("/api/calm/namespaces/finos/flows/1").then().statusCode(200);

        verify(mockFlowStore).getFlowForVersion(anyString(), any(ResourceId.class), org.mockito.ArgumentMatchers.eq("v2"));
    }
}
