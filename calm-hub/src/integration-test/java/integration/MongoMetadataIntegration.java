package integration;

import com.mongodb.client.MongoClient;
import com.mongodb.client.MongoClients;
import com.mongodb.client.MongoDatabase;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;
import jakarta.inject.Inject;
import org.bson.Document;
import org.junit.jupiter.api.Test;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static io.restassured.RestAssured.given;
import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.hasKey;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.notNullValue;

/** Archive and user metadata through the REST routes, against a real MongoDB (#2856). */
@QuarkusTest
@TestProfile(IntegrationTestProfile.class)
public class MongoMetadataIntegration {

    private static final String NO_AUTH_PRINCIPAL = "no-auth";
    private static final String NAMESPACE = "metadata-rest";
    private static final String MERGE_PATCH = "application/merge-patch+json";

    @Inject
    MongoTestConnection mongoTestConnection;

    @Test
    void archive_a_document_show_it_on_its_versions_and_unarchive_it_without_changing_the_update_stamp() {
        String id = createArchitecture();
        String base = "/api/calm/namespaces/" + NAMESPACE + "/architectures/" + id;
        String updatedBefore = given().when().get(base + "/versions?detail=true").then().statusCode(200)
                .extract().path("values[0].updateDateTime");

        given().contentType(MERGE_PATCH).body("{\"status\":\"ARCHIVED\"}")
                .when().patch(base + "/metadata")
                .then().statusCode(200)
                .body("status", is("ARCHIVED"))
                .body("calm.archivedBy", is(NO_AUTH_PRINCIPAL))
                .body("calm.archivedDateTime", notNullValue());

        given().when().get(base + "/versions/1.0.0/metadata").then().statusCode(200)
                .body("status", is("ACTIVE"))
                .body("calm.archivedVia", is("document"))
                .body("calm.archivedBy", is(NO_AUTH_PRINCIPAL))
                .body("calm.createdBy", is(NO_AUTH_PRINCIPAL));
        given().when().get(base + "/versions?detail=true&includeArchived=true").then().statusCode(200)
                .body("values[0].updateDateTime", is(updatedBefore));

        given().contentType(MERGE_PATCH).body("{\"status\":null}")
                .when().patch(base + "/metadata")
                .then().statusCode(200)
                .body("status", is("ACTIVE"))
                .body("calm", not(hasKey("archivedBy")));
        given().when().get(base + "/versions/1.0.0/metadata").then().statusCode(200)
                .body("calm", not(hasKey("archivedVia")));
    }

    @Test
    void archive_one_version_and_merge_user_data_with_null_removing_a_key() {
        String id = createArchitecture();
        String base = "/api/calm/namespaces/" + NAMESPACE + "/architectures/" + id + "/versions/1.0.0/metadata";

        given().contentType(MERGE_PATCH).body("{\"user\":{\"owner\":\"team\",\"tags\":[\"a\"],\"nested\":{\"x\":1}}}")
                .when().patch(base).then().statusCode(200);
        given().contentType(MERGE_PATCH).body("{\"status\":\"ARCHIVED\",\"user\":{\"owner\":null,\"nested\":{\"y\":2}}}")
                .when().patch(base)
                .then().statusCode(200)
                .body("status", is("ARCHIVED"))
                .body("user", not(hasKey("owner")))
                .body("user.tags[0]", is("a"))
                .body("user.nested.x", is(1))
                .body("user.nested.y", is(2))
                .body("calm.archivedVia", is("version"));
    }

    @Test
    void refuse_a_patch_that_is_not_allowed_and_answer_404_for_an_item_that_does_not_exist() {
        String id = createArchitecture();
        String base = "/api/calm/namespaces/" + NAMESPACE + "/architectures/" + id;

        given().contentType("application/json").body("{\"status\":\"ARCHIVED\"}")
                .when().patch(base + "/metadata").then().statusCode(415);
        given().contentType(MERGE_PATCH).body("{\"calm\":{\"archivedBy\":\"me\"}}")
                .when().patch(base + "/metadata").then().statusCode(400);
        given().contentType(MERGE_PATCH).body("{\"user\":{\"a.b\":1}}")
                .when().patch(base + "/versions/1.0.0/metadata").then().statusCode(400);
        given().contentType(MERGE_PATCH).body("{\"status\":\"ARCHIVED\"}")
                .when().patch(base + "/versions/9.0.0/metadata").then().statusCode(404);
        given().contentType(MERGE_PATCH).body("{\"status\":\"ARCHIVED\"}")
                .when().patch("/api/calm/namespaces/" + NAMESPACE + "/architectures/9999/metadata").then().statusCode(404);
    }

    @Test
    void record_a_patch_in_the_audit_log_with_the_caller_and_leave_the_content_alone() {
        String id = createArchitecture();
        String base = "/api/calm/namespaces/" + NAMESPACE + "/architectures/" + id;

        given().contentType(MERGE_PATCH).body("{\"status\":\"ARCHIVED\"}")
                .when().patch(base + "/versions/1.0.0/metadata").then().statusCode(200);

        try (MongoClient client = MongoClients.create(mongoTestConnection.connectionString())) {
            MongoDatabase database = client.getDatabase(mongoTestConnection.database());
            Document entry = database.getCollection("auditLogs")
                    .find(new Document("entityType", "ARCHITECTURE").append("action", "UPDATE")
                            .append("entityId", id).append("version", "1.0.0")).first();
            assertThat(entry, notNullValue());
            assertThat(entry.getString("outcome"), is("SUCCESS"));
            assertThat(entry.getString("actor"), is(NO_AUTH_PRINCIPAL));
        }
        given().when().get(base + "/versions/1.0.0").then().statusCode(200)
                .body("$", not(hasKey("status")))
                .body("$", not(hasKey("metadata")));
    }

    @Test
    void keep_the_total_version_count_when_a_version_is_archived() {
        String id = createArchitecture();
        String base = "/api/calm/namespaces/" + NAMESPACE + "/architectures";

        given().contentType(MERGE_PATCH).body("{\"status\":\"ARCHIVED\"}")
                .when().patch(base + "/" + id + "/versions/1.0.0/metadata").then().statusCode(200);

        given().when().get(base).then().statusCode(200)
                .body("values.find { it.id == '" + id + "' }.versionCount", is(1));
    }

    @Test
    void refuse_user_data_with_lists_nested_beyond_the_limit_as_a_bad_request() {
        String metadata = "/api/calm/namespaces/" + NAMESPACE + "/architectures/" + createArchitecture() + "/metadata";
        String deep = "{\"user\":{\"a\":" + "[".repeat(180) + "1" + "]".repeat(180) + "}}";

        given().contentType(MERGE_PATCH).body(deep).when().patch(metadata).then().statusCode(400);

        given().when().get(metadata).then().statusCode(200).body("user.size()", is(0));
    }

    @Test
    void refuse_a_second_patch_that_takes_the_user_data_over_the_key_limit() {
        String metadata = "/api/calm/namespaces/" + NAMESPACE + "/architectures/" + createArchitecture() + "/metadata";

        given().contentType(MERGE_PATCH).body(userKeys("first", 30)).when().patch(metadata).then().statusCode(200);
        given().contentType(MERGE_PATCH).body(userKeys("second", 30)).when().patch(metadata).then().statusCode(400);

        given().when().get(metadata).then().statusCode(200).body("user.size()", is(30));
    }

    @Test
    void refuse_a_number_that_does_not_fit_in_64_bits_as_a_bad_request() {
        String metadata = "/api/calm/namespaces/" + NAMESPACE + "/architectures/" + createArchitecture() + "/metadata";

        given().contentType(MERGE_PATCH).body("{\"user\":{\"n\":123456789012345678901234567890}}")
                .when().patch(metadata).then().statusCode(400);

        given().when().get(metadata).then().statusCode(200).body("user.size()", is(0));
    }

    private static String userKeys(String prefix, int count) {
        StringBuilder body = new StringBuilder("{\"user\":{");
        for (int i = 0; i < count; i++) {
            body.append(i == 0 ? "" : ",").append('"').append(prefix).append(i).append("\":1");
        }
        return body.append("}}").toString();
    }

    private static String createArchitecture() {
        NitriteSetup.namespaceSetup(NAMESPACE, "Metadata REST integration test");
        String location = given()
                .body("""
                        {
                            "name": "Metadata",
                            "description": "Metadata REST integration test",
                            "architectureJson": "{\\"nodes\\": []}"
                        }
                        """)
                .header("Content-Type", "application/json")
                .when().post("/api/calm/namespaces/" + NAMESPACE + "/architectures")
                .then().statusCode(201)
                .extract().header("Location");
        Matcher idInLocation = Pattern.compile("/architectures/(\\d{1,9})").matcher(location);
        assertThat(idInLocation.find(), is(true));
        return idInLocation.group(1);
    }
}
