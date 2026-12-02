package integration;

import io.quarkus.arc.ClientProxy;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;
import jakarta.inject.Inject;
import org.finos.calm.store.ResourceMetadataStore;
import org.finos.calm.store.nitrite.NitriteResourceMetadataStore;
import org.junit.jupiter.api.Test;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static io.restassured.RestAssured.given;
import static org.hamcrest.MatcherAssert.assertThat;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.is;

/** Archived documents and versions leave the lists unless the caller asks for them (#2856), against the embedded Nitrite database. */
@QuarkusTest
@TestProfile(NitriteIntegrationTestProfile.class)
public class NitriteArchivedListsIntegration {

    @Inject
    ResourceMetadataStore resourceMetadata;

    // Hub falls back to MongoDB when calm.database.mode does not reach it, so check which store runs.
    @Test
    void run_on_the_nitrite_store() {
        assertInstanceOf(NitriteResourceMetadataStore.class, ClientProxy.unwrap(resourceMetadata));
    }

    private static final String MERGE_PATCH = "application/merge-patch+json";

    @Test
    void leave_out_an_archived_document_unless_asked_and_keep_it_readable_by_its_id() {
        String namespace = "archived-nitrite-a";
        String base = "/api/calm/namespaces/" + namespace + "/architectures";
        int kept = createArchitecture(namespace, "Kept");
        int archived = createArchitecture(namespace, "Archived");
        archive(base + "/" + archived + "/metadata");

        given().when().get(base).then().statusCode(200)
                .body("values.id", contains(String.valueOf(kept)));
        given().when().get(base + "?includeArchived=true").then().statusCode(200)
                .body("values.id", contains(String.valueOf(kept), String.valueOf(archived)));
        given().when().get(base + "/" + archived + "/versions/1.0.0").then().statusCode(200);
        given().when().get(base + "/" + archived + "/metadata").then().statusCode(200).body("status", is("ARCHIVED"));
    }

    @Test
    void fill_each_page_with_visible_documents_when_one_in_the_middle_is_archived() {
        String namespace = "archived-nitrite-b";
        String base = "/api/calm/namespaces/" + namespace + "/architectures";
        int first = createArchitecture(namespace, "One");
        int second = createArchitecture(namespace, "Two");
        int third = createArchitecture(namespace, "Three");
        archive(base + "/" + second + "/metadata");

        given().when().get(base + "?limit=2&offset=0").then().statusCode(200)
                .body("values.id", contains(String.valueOf(first), String.valueOf(third)));
        given().when().get(base + "?limit=1&offset=1").then().statusCode(200)
                .body("values.id", contains(String.valueOf(third)));
        given().when().get(base + "?limit=2&offset=0&includeArchived=true").then().statusCode(200)
                .body("values.id", contains(String.valueOf(first), String.valueOf(second)));
    }

    @Test
    void leave_out_an_archived_version_and_all_the_versions_of_an_archived_document_unless_asked() {
        String namespace = "archived-nitrite-c";
        String base = "/api/calm/namespaces/" + namespace + "/architectures";
        int id = createArchitecture(namespace, "Versions");
        String versions = base + "/" + id + "/versions";
        given().body(versionRequest()).header("Content-Type", "application/json")
                .when().post(versions + "/2.0.0").then().statusCode(201);

        archive(versions + "/1.0.0/metadata");
        given().when().get(versions).then().statusCode(200).body("values", contains("2.0.0"));
        given().when().get(versions + "?includeArchived=true").then().statusCode(200)
                .body("values", contains("1.0.0", "2.0.0"));
        given().when().get(versions + "?detail=true").then().statusCode(200)
                .body("values.version", contains("2.0.0"));

        archive(base + "/" + id + "/metadata");
        given().when().get(versions).then().statusCode(200).body("values", empty());
        given().when().get(versions + "?includeArchived=true").then().statusCode(200).body("values", hasSize(2));
    }

    @Test
    void show_the_document_again_after_it_is_unarchived() {
        String namespace = "archived-nitrite-d";
        String base = "/api/calm/namespaces/" + namespace + "/architectures";
        int id = createArchitecture(namespace, "Back");
        archive(base + "/" + id + "/metadata");
        given().when().get(base).then().statusCode(200).body("values.id", is(empty()));

        given().contentType(MERGE_PATCH).body("{\"status\":null}")
                .when().patch(base + "/" + id + "/metadata").then().statusCode(200);

        given().when().get(base).then().statusCode(200).body("values.id", contains(String.valueOf(id)));
    }

    private static void archive(String metadataPath) {
        given().contentType(MERGE_PATCH).body("{\"status\":\"ARCHIVED\"}")
                .when().patch(metadataPath).then().statusCode(200);
    }

    private static String versionRequest() {
        return """
                {
                    "name": "Versioned",
                    "description": "Archived lists integration test",
                    "architectureJson": "{\\"nodes\\": []}"
                }
                """;
    }

    private static int createArchitecture(String namespace, String name) {
        NitriteSetup.namespaceSetup(namespace, "Archived lists integration test");
        String location = given()
                .body("""
                        {
                            "name": "%s",
                            "description": "Archived lists integration test",
                            "architectureJson": "{\\"nodes\\": []}"
                        }
                        """.formatted(name))
                .header("Content-Type", "application/json")
                .when().post("/api/calm/namespaces/" + namespace + "/architectures")
                .then().statusCode(201)
                .extract().header("Location");
        Matcher idInLocation = Pattern.compile("/architectures/(\\d{1,9})").matcher(location);
        assertThat(idInLocation.find(), is(true));
        return Integer.parseInt(idInLocation.group(1));
    }
}
