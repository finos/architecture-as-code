package integration;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;
import org.finos.calm.domain.standards.CreateStandardRequest;
import org.junit.jupiter.api.*;

import java.util.HashMap;
import java.util.Map;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.*;

@QuarkusTest
@TestProfile(NitriteIntegrationTestProfile.class)
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
public class NitriteStandardIntegration {

    CreateStandardRequest createStandardRequest;

    private static final String NAME = "Test Standard";
    private static final String DESCRIPTION = "Test Standard Description";
    private static int createdStandardId;

    @BeforeEach
    public void setup() {
        NitriteSetup.namespaceSetup();
        createStandardRequest = new CreateStandardRequest(NAME, DESCRIPTION, "{}");
    }

    @Test
    @Order(1)
    void end_to_end_get_with_no_standards() {
        given()
                .when().get("/api/calm/namespaces/finos/standards")
                .then()
                .statusCode(200)
                .body("values", empty());
    }

    @Test
    @Order(2)
    void end_to_end_create_a_standard() {
        var response = given()
                .body(createStandardRequest)
                .header("Content-Type", "application/json")
                .when().post("/api/calm/namespaces/finos/standards")
                .then()
                .statusCode(201)
                .header("Location", containsString("calm/namespaces/finos/standards/"))
                .extract();

        String location = response.header("Location");
        String[] parts = location.split("/");
        for (int i = 0; i < parts.length; i++) {
            if ("standards".equals(parts[i]) && i + 1 < parts.length) {
                createdStandardId = Integer.parseInt(parts[i + 1]);
                break;
            }
        }
    }

    @Test
    @Order(3)
    void end_to_end_verify_versions() {
        given()
                .when().get("/api/calm/namespaces/finos/standards/" + createdStandardId + "/versions")
                .then()
                .statusCode(200)
                .body("values", hasSize(1))
                .body("values[0]", equalTo("1.0.0"));
    }

    @Test
    @Order(4)
    void end_to_end_verify_standard() {
        given()
                .when().get("/api/calm/namespaces/finos/standards/" + createdStandardId + "/versions/1.0.0")
                .then()
                .statusCode(200)
                .body(equalTo("{}"));
    }

    @Test
    @Order(5)
    void end_to_end_create_a_new_standard_version_for_standard() {
        setupTestStandardForPersistenceRetrieval();

        given()
                .body(createStandardRequest)
                .header("Content-Type", "application/json")
                .when().post("/api/calm/namespaces/finos/standards/" + createdStandardId + "/versions/2.0.0")
                .then()
                .statusCode(201)
                .header("Location", containsString("calm/namespaces/finos/standards/" + createdStandardId + "/versions/2.0.0"));
    }

    @Test
    @Order(6)
    void end_to_end_verify_retrieval_of_standard_json() {
        setupTestStandardForPersistenceRetrieval();

        given()
                .when().get("/api/calm/namespaces/finos/standards/" + createdStandardId + "/versions/2.0.0")
                .then()
                .statusCode(200)
                .body(equalTo("{}"));
    }

    @Test
    @Order(7)
    void end_to_end_verify_standard_details_and_if_they_are_updated() {
        setupTestStandardForPersistenceRetrieval();

        Map<String, Object> expected = new HashMap<>();
        expected.put("id", String.valueOf(createdStandardId));
        expected.put("name", "New Name");
        expected.put("description", "New Description");
        // The standards summary now carries a versionCount; this standard has two versions
        // (1.0.0 from creation + 2.0.0 added above), so the list item is an exact 4-key map.
        expected.put("versionCount", 2);

        given()
                .when().get("/api/calm/namespaces/finos/standards")
                .then()
                .statusCode(200)
                .body("values", hasItem(SummaryMatchers.stampedSummary(expected)));
    }

    private void setupTestStandardForPersistenceRetrieval() {
        createStandardRequest.setStandardJson("{}");
        createStandardRequest.setName("New Name");
        createStandardRequest.setDescription("New Description");
    }
}
