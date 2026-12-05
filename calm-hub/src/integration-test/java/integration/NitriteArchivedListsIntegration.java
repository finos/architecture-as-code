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
        String kept = createArchitecture(namespace, "Kept");
        String archived = createArchitecture(namespace, "Archived");
        archive(base + "/" + archived + "/metadata");

        given().when().get(base).then().statusCode(200)
                .body("values.id", contains(kept));
        given().when().get(base + "?includeArchived=true").then().statusCode(200)
                .body("values.id", contains(kept, archived));
        given().when().get(base + "/" + archived + "/versions/1.0.0").then().statusCode(200);
        given().when().get(base + "/" + archived + "/metadata").then().statusCode(200).body("status", is("ARCHIVED"));
    }

    @Test
    void fill_each_page_with_visible_documents_when_one_in_the_middle_is_archived() {
        String namespace = "archived-nitrite-b";
        String base = "/api/calm/namespaces/" + namespace + "/architectures";
        String first = createArchitecture(namespace, "One");
        String second = createArchitecture(namespace, "Two");
        String third = createArchitecture(namespace, "Three");
        archive(base + "/" + second + "/metadata");

        given().when().get(base + "?limit=2&offset=0").then().statusCode(200)
                .body("values.id", contains(first, third));
        given().when().get(base + "?limit=1&offset=1").then().statusCode(200)
                .body("values.id", contains(third));
        given().when().get(base + "?limit=2&offset=0&includeArchived=true").then().statusCode(200)
                .body("values.id", contains(first, second));
    }

    @Test
    void leave_out_an_archived_version_and_all_the_versions_of_an_archived_document_unless_asked() {
        String namespace = "archived-nitrite-c";
        String base = "/api/calm/namespaces/" + namespace + "/architectures";
        String id = createArchitecture(namespace, "Versions");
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
        String id = createArchitecture(namespace, "Back");
        archive(base + "/" + id + "/metadata");
        given().when().get(base).then().statusCode(200).body("values.id", is(empty()));

        given().contentType(MERGE_PATCH).body("{\"status\":null}")
                .when().patch(base + "/" + id + "/metadata").then().statusCode(200);

        given().when().get(base).then().statusCode(200).body("values.id", contains(id));
    }

    @Test
    void flag_archived_documents_and_versions_only_when_they_are_asked_for() {
        String namespace = "archived-lists-e";
        String base = "/api/calm/namespaces/" + namespace + "/architectures";
        String kept = createArchitecture(namespace, "Flag kept");
        String archived = createArchitecture(namespace, "Flag archived");
        archive(base + "/" + archived + "/metadata");

        given().when().get(base + "?includeArchived=true").then().statusCode(200)
                .body("values.find { it.id == '" + archived + "' }.archived", is(true))
                .body("values.find { it.id == '" + kept + "' }.containsKey('archived')", is(false));
        given().when().get(base).then().statusCode(200)
                .body("values.every { !it.containsKey('archived') }", is(true));

        String versions = base + "/" + kept + "/versions";
        given().body(versionRequest()).header("Content-Type", "application/json")
                .when().post(versions + "/2.0.0").then().statusCode(201);
        archive(versions + "/1.0.0/metadata");
        given().when().get(versions + "?detail=true&includeArchived=true").then().statusCode(200)
                .body("values.find { it.version == '1.0.0' }.archived", is(true))
                .body("values.find { it.version == '2.0.0' }.containsKey('archived')", is(false));

        archive(base + "/" + kept + "/metadata");
        given().when().get(versions + "?detail=true&includeArchived=true").then().statusCode(200)
                .body("values.every { it.archived == true }", is(true));
    }

    @Test
    void leave_an_archived_version_out_of_the_timeline_unless_asked() {
        String namespace = "archived-lists-f";
        String base = "/api/calm/namespaces/" + namespace + "/architectures";
        String id = createArchitecture(namespace, "Timeline");
        String versions = base + "/" + id + "/versions";
        for (String version : new String[]{"2.0.0", "3.0.0"}) {
            given().body(versionRequest()).header("Content-Type", "application/json")
                    .when().post(versions + "/" + version).then().statusCode(201);
        }
        archive(versions + "/1.0.0/metadata");
        archive(versions + "/3.0.0/metadata");

        String timeline = base + "/" + id + "/timeline";
        given().when().get(timeline).then().statusCode(200)
                .body("moments.name", contains("2.0.0"))
                .body("'current-moment'", is("2.0.0"));
        given().when().get(timeline + "?includeArchived=true").then().statusCode(200).body("moments", hasSize(3));

        archive(base + "/" + id + "/metadata");
        given().when().get(timeline).then().statusCode(200).body("moments", hasSize(3));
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

    private static String createArchitecture(String namespace, String name) {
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
        return idInLocation.group(1);
    }
}
