package org.finos.calm.resources;

import io.quarkus.test.InjectMock;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.RestAssured;
import org.finos.calm.domain.adr.Adr;
import org.finos.calm.domain.adr.AdrMeta;
import org.finos.calm.domain.adr.NamespaceAdrSummary;
import org.finos.calm.domain.adr.Status;
import org.finos.calm.domain.exception.*;
import org.finos.calm.store.AdrStore;
import org.hamcrest.Matcher;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.WriteStamps;
import org.finos.calm.store.ResourceMetadataStore;
import org.finos.calm.store.WriteStampStore;
import org.junit.jupiter.api.BeforeEach;

import static io.restassured.RestAssured.given;
import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

@TestSecurity(authorizationEnabled = false)
@QuarkusTest
@ExtendWith(MockitoExtension.class)
public class TestAdrResourceShould {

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
    AdrStore mockAdrStore;
    private final AdrMeta SIMPLE_ADR_META = new AdrMeta.AdrMetaBuilder()
            .setAdr(
                    new Adr.AdrBuilder()
                            .setTitle("My ADR")
                            .setStatus(Status.draft)
                            .setCreationDateTime(LocalDateTime.now())
                            .setUpdateDateTime(LocalDateTime.now())
                            .build()
            )
            .setId(12)
            .setRevision(1)
            .setNamespace("finos")
            .build();

    @Test
    void return_a_404_when_an_invalid_namespace_is_provided_on_get_adrs() throws NamespaceNotFoundException {
        when(mockAdrStore.getAdrsForNamespace(anyString())).thenThrow(new NamespaceNotFoundException());

        given()
                .when()
                .get("/api/calm/namespaces/invalid/adrs")
                .then()
                .statusCode(404);

        verify(mockAdrStore, times(1)).getAdrsForNamespace("invalid");
    }

    @Test
    void return_list_of_adr_summaries_when_valid_namespace_provided_on_get_adrs() throws NamespaceNotFoundException {
        when(mockAdrStore.getAdrsForNamespace(anyString())).thenReturn(Arrays.asList(
                new NamespaceAdrSummary("First ADR", "draft", 12345),
                new NamespaceAdrSummary("Second ADR", "accepted", 54321)
        ));

        given()
                .when()
                .get("/api/calm/namespaces/finos/adrs")
                .then()
                .statusCode(200)
                .body("values[0].title", equalTo("First ADR"))
                .body("values[0].status", equalTo("draft"))
                .body("values[0].id", equalTo(12345))
                .body("values[1].title", equalTo("Second ADR"))
                .body("values[1].status", equalTo("accepted"))
                .body("values[1].id", equalTo(54321));

        verify(mockAdrStore, times(1)).getAdrsForNamespace("finos");
    }

    static Stream<Arguments> provideParametersForCreateAdrTests() {
        return Stream.of(
                Arguments.of("invalid", new NamespaceNotFoundException(), 404, nullValue()),
                Arguments.of("invalid", new AdrParseException(), 500, nullValue()),
                Arguments.of("valid", new AdrSlugExistsException(), 409, nullValue()),
                Arguments.of("valid", null, 201, containsString("/api/calm/namespaces/valid/adrs/12/revisions/1"))
        );
    }

    @ParameterizedTest
    @MethodSource("provideParametersForCreateAdrTests")
    void respond_correctly_when_creating_adr(String namespace, Throwable exceptionToThrow, int expectedStatusCode, Matcher<?> locationHeader) throws NamespaceNotFoundException, AdrParseException, AdrSlugExistsException {
        if (exceptionToThrow != null) {
            when(mockAdrStore.createAdrForNamespace(any(AdrMeta.class))).thenThrow(exceptionToThrow);
        } else {
            AdrMeta adrMeta = new AdrMeta.AdrMetaBuilder(SIMPLE_ADR_META).setNamespace(namespace).build();
            when(mockAdrStore.createAdrForNamespace(any(AdrMeta.class))).thenReturn(adrMeta);
        }

        String adr = "{ \"title\": \"My ADR\" }";

        given()
                .header("Content-Type", "application/json")
                .body(adr)
                .when()
                .post("/api/calm/namespaces/" + namespace +"/adrs")
                .then()
                .statusCode(expectedStatusCode)
                .header("Location", locationHeader);

        AdrMeta expectedAdrMeta = new AdrMeta.AdrMetaBuilder()
                .setAdr(
                        new Adr.AdrBuilder()
                                .setTitle("My ADR")
                                .setStatus(Status.draft)
                                .build())
                .setRevision(1)
                .setNamespace(namespace)
                .build();

        verify(mockAdrStore, times(1)).createAdrForNamespace(expectedAdrMeta);
    }

    @Test
    void pass_the_requested_slug_and_new_fields_to_the_store_on_create() throws Exception {
        when(mockAdrStore.createAdrForNamespace(any(AdrMeta.class))).thenReturn(SIMPLE_ADR_META);

        given()
                .header("Content-Type", "application/json")
                .body("{\"title\": \"My ADR\", \"slug\": \"my-adr\", \"decisionDate\": \"2024-05-01\", "
                        + "\"requesters\": [\"alice\"], \"approvers\": [\"bob\"]}")
                .when()
                .post("/api/calm/namespaces/finos/adrs")
                .then()
                .statusCode(201);

        org.mockito.ArgumentCaptor<AdrMeta> captor = org.mockito.ArgumentCaptor.forClass(AdrMeta.class);
        verify(mockAdrStore).createAdrForNamespace(captor.capture());
        AdrMeta request = captor.getValue();
        org.hamcrest.MatcherAssert.assertThat(request.getSlug(), org.hamcrest.Matchers.is("my-adr"));
        org.hamcrest.MatcherAssert.assertThat(request.getAdr().getDecisionDate(),
                org.hamcrest.Matchers.is(java.time.LocalDate.of(2024, 5, 1)));
        org.hamcrest.MatcherAssert.assertThat(request.getAdr().getRequesters(), org.hamcrest.Matchers.is(java.util.List.of("alice")));
        org.hamcrest.MatcherAssert.assertThat(request.getAdr().getApprovers(), org.hamcrest.Matchers.is(java.util.List.of("bob")));
    }

//    //Update ADR Tests

    static Stream<Arguments> provideParametersForUpdateAdrTests() {
        return Stream.of(
                Arguments.of("invalid", new NamespaceNotFoundException(), 404),
                Arguments.of("valid", new AdrNotFoundException(), 404),
                Arguments.of("valid", new AdrRevisionNotFoundException(), 404),
                Arguments.of("valid", new AdrParseException(), 500),
                Arguments.of("valid", new AdrPersistenceException(), 500),
                Arguments.of("valid", new AdrRevisionExistsException(), 409),
                Arguments.of("valid", StorageWriteException.capacityExceeded(new RuntimeException("too big")), 413),
                Arguments.of("valid", StorageWriteException.writeFailed(new RuntimeException("write failed")), 500),
                Arguments.of("valid", null, 201)
        );
    }

    @ParameterizedTest
    @MethodSource("provideParametersForUpdateAdrTests")
    void respond_correctly_to_update_adr(String namespace, Throwable exceptionToThrow, int expectedStatusCode) throws NamespaceNotFoundException, AdrNotFoundException, AdrRevisionNotFoundException, AdrPersistenceException, AdrParseException, AdrRevisionExistsException {
        String adrJson = "{ \"title\": \"My ADR\" }";
        if (exceptionToThrow != null) {
            when(mockAdrStore.updateAdrForNamespace(any(AdrMeta.class))).thenThrow(exceptionToThrow);
        } else {
            AdrMeta adrMeta = new AdrMeta.AdrMetaBuilder()
                    .setAdr(
                            new Adr.AdrBuilder()
                                    .setTitle("My ADR")
                                    .setStatus(Status.draft)
                                    .setCreationDateTime(LocalDateTime.now())
                                    .setUpdateDateTime(LocalDateTime.now())
                                    .build()
                    )
                    .setId(1)
                    .setRevision(2)
                    .setNamespace(namespace)
                    .build();
            when(mockAdrStore.updateAdrForNamespace(any(AdrMeta.class))).thenReturn(adrMeta);
        }

        given()
                .header("Content-Type", "application/json")
                .body(adrJson)
                .when()
                .post("/api/calm/namespaces/" + namespace +"/adrs/1")
                .then()
                .statusCode(expectedStatusCode);

        AdrMeta expectedAdrMeta = new AdrMeta.AdrMetaBuilder()
                .setAdr(
                        new Adr.AdrBuilder()
                                .setTitle("My ADR")
                                .build())
                .setId(1)
                .setNamespace(namespace)
                .build();

        verify(mockAdrStore, times(1)).updateAdrForNamespace(expectedAdrMeta);
    }

    static Stream<Arguments> provideParametersForAdrRevisionTests() {
        return Stream.of(
                Arguments.of("invalid", new NamespaceNotFoundException(), 404),
                Arguments.of("valid", new AdrNotFoundException(), 404),
                Arguments.of("valid", new AdrRevisionNotFoundException(), 404),
                Arguments.of("valid", null, 200)
        );
    }

    @ParameterizedTest
    @MethodSource("provideParametersForAdrRevisionTests")
    void respond_correctly_to_get_adr_revisions_query(String namespace, Throwable exceptionToThrow, int expectedStatusCode) throws NamespaceNotFoundException, AdrNotFoundException, AdrRevisionNotFoundException {
        var revisions = List.of(1, 2);
        if (exceptionToThrow != null) {
            when(mockAdrStore.getAdrRevisions(any(AdrMeta.class))).thenThrow(exceptionToThrow);
        } else {
            when(mockAdrStore.getAdrRevisions(any(AdrMeta.class))).thenReturn(revisions);
        }

        if (expectedStatusCode == 200 ) {
            String expectedBody = "{\"values\":[1,2]}";
            given()
                    .when()
                    .get("/api/calm/namespaces/" + namespace + "/adrs/12/revisions")
                    .then()
                    .statusCode(expectedStatusCode)
                    .body(equalTo(expectedBody));
        } else {
            given()
                    .when()
                    .get("/api/calm/namespaces/" + namespace + "/adrs/12/revisions")
                    .then()
                    .statusCode(expectedStatusCode);
        }

        verifyExpectedAdrRevisions(namespace);
    }

    private void verifyExpectedAdrRevisions(String namespace) throws NamespaceNotFoundException, AdrNotFoundException, AdrRevisionNotFoundException {
        AdrMeta expectedAdrToRetrieveMeta = new AdrMeta.AdrMetaBuilder()
                .setNamespace(namespace)
                .setId(12)
                .build();

        verify(mockAdrStore, times(1)).getAdrRevisions(expectedAdrToRetrieveMeta);
    }


    static Stream<Arguments> provideParametersForGetAdrRevisionTests() {
        return Stream.of(
                Arguments.of("invalid", new NamespaceNotFoundException(), 404),
                Arguments.of("valid", new AdrNotFoundException(), 404),
                Arguments.of("valid", new AdrRevisionNotFoundException(), 404),
                Arguments.of("valid", new AdrParseException(), 500),
                Arguments.of("valid", null, 200)
        );
    }

    @ParameterizedTest
    @MethodSource("provideParametersForGetAdrRevisionTests")
    void respond_correctly_to_get_adr_revision(String namespace, Throwable exceptionToThrow, int expectedStatusCode) throws NamespaceNotFoundException, AdrNotFoundException, AdrRevisionNotFoundException, AdrParseException {
        AdrMeta adrMeta = new AdrMeta.AdrMetaBuilder()
                .setNamespace(namespace)
                .setId(12)
                .setRevision(1)
                .setAdr(new Adr.AdrBuilder().setTitle("My title").build())
                .build();

        if (exceptionToThrow != null) {
            when(mockAdrStore.getAdrRevision(any(AdrMeta.class))).thenThrow(exceptionToThrow);
        } else {
            when(mockAdrStore.getAdrRevision(any(AdrMeta.class))).thenReturn(adrMeta);
        }

        if (expectedStatusCode == 200) {
            AdrMeta actualAdrMeta = given()
                    .when()
                    .get("/api/calm/namespaces/" + namespace + "/adrs/12/revisions/1")
                    .then()
                    .statusCode(expectedStatusCode)
                    .extract()
                    .body()
                    .as(AdrMeta.class);

            assertThat(actualAdrMeta, is(adrMeta));
        } else {
            given()
                    .when()
                    .get("/api/calm/namespaces/" + namespace + "/adrs/12/revisions/1")
                    .then()
                    .statusCode(expectedStatusCode);
        }

        verifyExpectedGetAdrRevision(namespace);
    }

    @ParameterizedTest
    @MethodSource("provideParametersForGetAdrRevisionTests")
    void respond_correctly_to_get_adr(String namespace, Throwable exceptionToThrow, int expectedStatusCode) throws NamespaceNotFoundException, AdrNotFoundException, AdrRevisionNotFoundException, AdrParseException {
        AdrMeta adrMeta = new AdrMeta.AdrMetaBuilder()
                .setNamespace(namespace)
                .setId(12)
                .setRevision(2)
                .setAdr(new Adr.AdrBuilder().setTitle("My title").build())
                .build();

        if (exceptionToThrow != null) {
            when(mockAdrStore.getAdr(any(AdrMeta.class))).thenThrow(exceptionToThrow);
        } else {
            when(mockAdrStore.getAdr(any(AdrMeta.class))).thenReturn(adrMeta);
        }

        if (expectedStatusCode == 200) {
            AdrMeta actualAdrMeta = given()
                    .when()
                    .get("/api/calm/namespaces/" + namespace + "/adrs/12")
                    .then()
                    .statusCode(expectedStatusCode)
                    .extract()
                    .body()
                    .as(AdrMeta.class);
            assertThat(actualAdrMeta, is(adrMeta));
        } else {
            given()
                    .when()
                    .get("/api/calm/namespaces/" + namespace + "/adrs/12")
                    .then()
                    .statusCode(expectedStatusCode);
        }

        verifyExpectedGetAdr(namespace);
    }

    // Update ADR Status tests

    static Stream<Arguments> provideParametersForUpdateAdrStatusTests() {
        return Stream.of(
                Arguments.of("invalid", new NamespaceNotFoundException(), 404),
                Arguments.of("valid", new AdrNotFoundException(), 404),
                Arguments.of("valid", new AdrRevisionNotFoundException(), 404),
                Arguments.of("valid", new AdrParseException(), 500),
                Arguments.of("valid", new AdrPersistenceException(), 500),
                Arguments.of("valid", new AdrRevisionExistsException(), 409),
                Arguments.of("valid", StorageWriteException.capacityExceeded(new RuntimeException("too big")), 413),
                Arguments.of("valid", StorageWriteException.writeFailed(new RuntimeException("write failed")), 500),
                Arguments.of("valid", null, 201)
        );
    }

    @ParameterizedTest
    @MethodSource("provideParametersForUpdateAdrStatusTests")
    void respond_correctly_on_update_adr_status(String namespace, Throwable exceptionToThrow, int expectedStatusCode) throws NamespaceNotFoundException, AdrNotFoundException, AdrRevisionNotFoundException, AdrPersistenceException, AdrParseException, AdrRevisionExistsException {
        String adrJson = "{ \"title\": \"My ADR\" }";
        if (exceptionToThrow != null) {
            when(mockAdrStore.updateAdrStatus(any(AdrMeta.class), any(Status.class))).thenThrow(exceptionToThrow);
        } else {
            AdrMeta adrMeta = new AdrMeta.AdrMetaBuilder()
                    .setAdr(
                            new Adr.AdrBuilder()
                                    .setTitle("My ADR")
                                    .setStatus(Status.proposed)
                                    .setCreationDateTime(LocalDateTime.now())
                                    .setUpdateDateTime(LocalDateTime.now())
                                    .build()
                    )
                    .setId(1)
                    .setRevision(2)
                    .setNamespace(namespace)
                    .build();
            when(mockAdrStore.updateAdrStatus(any(AdrMeta.class), any(Status.class))).thenReturn(adrMeta);
        }

        given()
                .header("Content-Type", "application/json")
                .body(adrJson)
                .when()
                .post("/api/calm/namespaces/" + namespace +"/adrs/1/status/proposed")
                .then()
                .statusCode(expectedStatusCode);

        AdrMeta expectedAdrMeta = new AdrMeta.AdrMetaBuilder()
                .setId(1)
                .setNamespace(namespace)
                .build();

        verify(mockAdrStore, times(1)).updateAdrStatus(expectedAdrMeta, Status.proposed);
    }

    @ParameterizedTest
    @CsvSource({
            "Sec-Fetch-Site, cross-site",
            "Sec-Fetch-Site, same-site",
            "Origin, https://evil.example",
            "Origin, http://evillocalhost:PORT",
            "Origin, http://localhost:1",
            "Origin, null"
    })
    void refuse_a_status_change_from_a_web_page_on_another_site(String header, String value) {
        given()
                .header(header, value.replace("PORT", String.valueOf(RestAssured.port)))
                .when()
                .post("/api/calm/namespaces/finos/adrs/12/status/accepted")
                .then()
                .statusCode(403)
                .body("error", containsString("another site"));

        verifyNoInteractions(mockAdrStore);
    }

    @Test
    void change_the_status_for_hubs_own_pages_and_for_other_clients() throws Exception {
        when(mockAdrStore.updateAdrStatus(any(AdrMeta.class), any(Status.class))).thenReturn(SIMPLE_ADR_META);

        for (Map<String, String> headers : List.of(
                // A proxy can change the host name that Hub sees.
                Map.of("Sec-Fetch-Site", "same-origin", "Origin", "https://hub.example"),
                Map.of("Sec-Fetch-Site", "none"),
                Map.of("Origin", "http://localhost:" + RestAssured.port),
                Map.<String, String>of())) {
            given()
                    .headers(headers)
                    .when()
                    .post("/api/calm/namespaces/finos/adrs/12/status/accepted")
                    .then()
                    .statusCode(201);
        }
    }

    private void verifyExpectedGetAdrRevision(String namespace) throws NamespaceNotFoundException, AdrNotFoundException, AdrRevisionNotFoundException, AdrParseException {
        AdrMeta expectedAdrToRetrieveMeta = new AdrMeta.AdrMetaBuilder()
                .setNamespace(namespace)
                .setId(12)
                .setRevision(1)
                .build();

        verify(mockAdrStore, times(1)).getAdrRevision(expectedAdrToRetrieveMeta);
    }

    private void verifyExpectedGetAdr(String namespace) throws NamespaceNotFoundException, AdrNotFoundException, AdrRevisionNotFoundException, AdrParseException {
        AdrMeta expectedAdrToRetrieveMeta = new AdrMeta.AdrMetaBuilder()
                .setNamespace(namespace)
                .setId(12)
                .build();

        verify(mockAdrStore, times(1)).getAdr(expectedAdrToRetrieveMeta);
    }

    static Stream<Arguments> provideParametersForDeleteAdrTests() {
        return Stream.of(
                Arguments.of("invalid", new NamespaceNotFoundException(), 404),
                Arguments.of("valid", new AdrNotFoundException(), 404),
                Arguments.of("valid", null, 204)
        );
    }

    @ParameterizedTest
    @MethodSource("provideParametersForDeleteAdrTests")
    void respond_correctly_to_delete_adr(String namespace, Throwable exceptionToThrow, int expectedStatusCode) throws NamespaceNotFoundException, AdrNotFoundException {
        if (exceptionToThrow != null) {
            doThrow(exceptionToThrow).when(mockAdrStore).deleteAdr(namespace, 12);
        }

        given()
                .when()
                .delete("/api/calm/namespaces/" + namespace + "/adrs/12")
                .then()
                .statusCode(expectedStatusCode);

        verify(mockAdrStore, times(1)).deleteAdr(namespace, 12);
    }

    @Test
    void reject_a_snapshot_version_because_adrs_use_integer_revisions() {
        // ADR runs on VersionScheme.NUMERIC, which stores revisions verbatim. A snapshot
        // reaching it would be an unparseable revision, which NumericVersionOrder sorts
        // first -- the exact ADR revision 100 failure. The {revision} path param is a plain
        // int (see AdrResource#getAdrRevision), not a @Pattern-validated String, so a
        // -SNAPSHOT suffix fails path-param conversion and never reaches AdrStore at all --
        // RESTEasy reports that as 404, not 400.
        given()
                .when()
                .get("/api/calm/namespaces/finos/adrs/12/revisions/1-SNAPSHOT")
                .then()
                .statusCode(404);
    }
}
