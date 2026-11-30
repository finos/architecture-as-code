package integration;

import com.mongodb.client.MongoClient;
import com.mongodb.client.MongoClients;
import com.mongodb.client.MongoDatabase;
import com.mongodb.client.model.Filters;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;
import jakarta.inject.Inject;
import org.bson.Document;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static io.restassured.RestAssured.given;
import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.hasKey;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;

/** Hub stamps who wrote each header and version, and when (#3912). */
@QuarkusTest
@TestProfile(IntegrationTestProfile.class)
public class MongoWriteStampIntegration {

    private static final String NO_AUTH_PRINCIPAL = "no-auth";
    private static final String NAMESPACE = "write-stamp";

    @Inject
    MongoTestConnection mongoTestConnection;

    @Test
    void return_the_stamps_in_the_list_the_detailed_versions_the_metadata_and_last_modified() {
        int id = createArchitecture();
        String base = "/api/calm/namespaces/" + NAMESPACE + "/architectures";

        given().when().get(base).then().statusCode(200)
                .body("values.find { it.id == '" + id + "' }.createdBy", is(NO_AUTH_PRINCIPAL))
                .body("values.find { it.id == '" + id + "' }.stamps", is(nullValue()));
        given().when().get(base + "/" + id + "/versions?detail=true").then().statusCode(200)
                .body("values[0].version", is("1.0.0"))
                .body("values[0].createdBy", is(NO_AUTH_PRINCIPAL));
        given().when().get(base + "/" + id + "/versions").then().statusCode(200)
                .body("values[0]", is("1.0.0"));
        given().when().get(base + "/" + id + "/versions/1.0.0").then().statusCode(200)
                .header("Last-Modified", notNullValue())
                .body("$", not(hasKey("createdBy")));
        given().when().get(base + "/" + id + "/versions/1.0.0/metadata").then().statusCode(200)
                .body("calm.createdBy", is(NO_AUTH_PRINCIPAL))
                .body("calm.updatedBy", is(NO_AUTH_PRINCIPAL));
    }

    @Test
    void stamp_a_created_architecture_and_only_the_update_stamp_on_an_overwrite() throws Exception {
        int id = createArchitecture();

        try (MongoClient client = MongoClients.create(mongoTestConnection.connectionString())) {
            MongoDatabase database = client.getDatabase(mongoTestConnection.database());
            Document header = header(database, id);
            Document version = version(database, id);
            assertCreatedBy(header);
            assertCreatedBy(version);
            assertThat(version.get("content", Document.class).containsKey("createdBy"), is(false));

            given()
                    .body(request("{\"nodes\": [{\"unique-id\": \"n1\"}]}"))
                    .header("Content-Type", "application/json")
                    .when().put("/api/calm/namespaces/" + NAMESPACE + "/architectures/" + id + "/versions/1.0.0")
                    .then().statusCode(201);

            Document overwritten = version(database, id);
            assertThat(overwritten.getString("creationDateTime"), is(version.getString("creationDateTime")));
            assertThat(overwritten.getString("createdBy"), is(NO_AUTH_PRINCIPAL));
            assertThat(overwritten.getString("updatedBy"), is(NO_AUTH_PRINCIPAL));
            assertThat(Instant.parse(overwritten.getString("updateDateTime"))
                    .isBefore(Instant.parse(version.getString("updateDateTime"))), is(false));
        }
    }

    private static int createArchitecture() {
        NitriteSetup.namespaceSetup(NAMESPACE, "Write stamp integration test");
        String location = given()
                .body(request("{\"nodes\": []}"))
                .header("Content-Type", "application/json")
                .when().post("/api/calm/namespaces/" + NAMESPACE + "/architectures")
                .then().statusCode(201)
                .extract().header("Location");
        Matcher idInLocation = Pattern.compile("/architectures/(\\d{1,9})").matcher(location);
        assertThat(idInLocation.find(), is(true));
        return Integer.parseInt(idInLocation.group(1));
    }

    private static String request(String architectureJson) {
        return """
                {
                    "name": "Stamped",
                    "description": "Write stamp integration test",
                    "architectureJson": "%s"
                }
                """.formatted(architectureJson.replace("\"", "\\\""));
    }

    private static Document header(MongoDatabase database, int id) {
        return database.getCollection("architectures")
                .find(Filters.and(Filters.eq("namespace", NAMESPACE), Filters.eq("architectureId", id))).first();
    }

    private static Document version(MongoDatabase database, int id) {
        return database.getCollection("architectureVersions")
                .find(Filters.and(Filters.eq("namespace", NAMESPACE), Filters.eq("architectureId", id),
                        Filters.eq("version", "1.0.0"))).first();
    }

    private static void assertCreatedBy(Document document) {
        assertThat(document.getString("createdBy"), is(NO_AUTH_PRINCIPAL));
        assertThat(document.getString("updatedBy"), is(NO_AUTH_PRINCIPAL));
        assertThat(Instant.parse(document.getString("creationDateTime")), notNullValue());
        assertThat(Instant.parse(document.getString("updateDateTime")), notNullValue());
    }
}
