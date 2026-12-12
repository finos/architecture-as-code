package integration;

import io.quarkus.arc.ClientProxy;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;
import jakarta.inject.Inject;
import org.finos.calm.store.SearchStore;
import org.finos.calm.store.nitrite.NitriteSearchStore;
import org.junit.jupiter.api.Test;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static io.restassured.RestAssured.given;
import static org.hamcrest.MatcherAssert.assertThat;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.is;

/** Search, the namespace counts and the capabilities with archived documents (#2856), against the embedded Nitrite database. */
@QuarkusTest
@TestProfile(NitriteIntegrationTestProfile.class)
public class NitriteArchivedSearchIntegration {

    @Inject
    SearchStore searchStore;

    // Hub falls back to MongoDB when calm.database.mode does not reach it, so check which store runs.
    @Test
    void run_on_the_nitrite_store() {
        assertInstanceOf(NitriteSearchStore.class, ClientProxy.unwrap(searchStore));
    }

    private static final String MERGE_PATCH = "application/merge-patch+json";

    @Test
    void leave_an_archived_document_out_of_the_search_unless_asked() {
        String namespace = "archived-search-nitrite-a";
        String kept = createArchitecture(namespace, "Quokka kept");
        String archived = createArchitecture(namespace, "Quokka archived");
        archive("/api/calm/namespaces/" + namespace + "/architectures/" + archived + "/metadata");

        given().queryParam("q", "quokka").when().get("/calm/search").then().statusCode(200)
                .body("architectures.id", contains(kept));
        given().queryParam("q", "quokka").queryParam("includeArchived", true).when().get("/calm/search").then()
                .statusCode(200)
                .body("architectures.id", contains(kept, archived));
    }

    @Test
    void find_a_document_again_after_it_is_unarchived() {
        String namespace = "archived-search-nitrite-b";
        String id = createArchitecture(namespace, "Wombat back");
        String metadata = "/api/calm/namespaces/" + namespace + "/architectures/" + id + "/metadata";
        archive(metadata);
        given().queryParam("q", "wombat").when().get("/calm/search").then().statusCode(200)
                .body("architectures", is(empty()));

        given().contentType(MERGE_PATCH).body("{\"status\":null}").when().patch(metadata).then().statusCode(200);

        given().queryParam("q", "wombat").when().get("/calm/search").then().statusCode(200)
                .body("architectures.id", contains(id));
    }

    @Test
    void leave_an_archived_document_out_of_the_counts_of_its_namespace() {
        String namespace = "archived-search-nitrite-c";
        createArchitecture(namespace, "Counted one");
        String archived = createArchitecture(namespace, "Counted two");
        archive("/api/calm/namespaces/" + namespace + "/architectures/" + archived + "/metadata");

        given().when().get("/api/calm/namespaces/counts").then().statusCode(200)
                .body("values.find { it.namespace == '" + namespace + "' }.architectures", is(1));
    }

    @Test
    void report_that_this_hub_can_write_and_archive() {
        given().when().get("/api/calm/ui/config").then().statusCode(200)
                .body("capabilities.writable", is(true))
                .body("capabilities.archive", is(true));
    }

    @Test
    void flag_an_archived_document_in_a_search_that_asks_for_it() {
        String namespace = "archived-search-d";
        String kept = createArchitecture(namespace, "Numbat kept");
        String archived = createArchitecture(namespace, "Numbat archived");
        archive("/api/calm/namespaces/" + namespace + "/architectures/" + archived + "/metadata");

        given().queryParam("q", "numbat").queryParam("includeArchived", true).when().get("/calm/search").then()
                .statusCode(200)
                .body("architectures.find { it.id == '" + archived + "' }.archived", is(true))
                .body("architectures.find { it.id == '" + kept + "' }.containsKey('archived')", is(false));
    }

    private static void archive(String metadataPath) {
        given().contentType(MERGE_PATCH).body("{\"status\":\"ARCHIVED\"}")
                .when().patch(metadataPath).then().statusCode(200);
    }

    private static String createArchitecture(String namespace, String name) {
        NitriteSetup.namespaceSetup(namespace, "Archived search integration test");
        String location = given()
                .body("""
                        {
                            "name": "%s",
                            "description": "Archived search integration test",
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
