package integration;

import com.mongodb.client.MongoClient;
import com.mongodb.client.MongoClients;
import com.mongodb.client.MongoDatabase;
import com.mongodb.client.model.Filters;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;
import org.bson.Document;
import org.eclipse.microprofile.config.ConfigProvider;
import org.finos.calm.domain.UserAccess;
import org.junit.jupiter.api.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.ArrayList;

import jakarta.inject.Inject;

import static integration.MongoSetup.counterSetup;
import static integration.MongoSetup.namespaceSetup;
import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.hasItem;

/**
 * Verifies that the secure profile enforces JWT authentication and that access decisions
 * are made from the DB (UserAccess), not from JWT scopes.
 *
 * test-user has READ access on namespace "finos" seeded in @BeforeEach.
 */
@QuarkusTest
@TestProfile(IntegrationTestSecureProfile.class)
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
public class PermittedScopesIntegration {

    private static final Logger logger = LoggerFactory.getLogger(PermittedScopesIntegration.class);
    private static final String PATTERN = "{\"name\": \"demo-pattern\"}";

    @Inject
    MongoTestConnection mongoTestConnection;

    @BeforeEach
    void setup() {
        String mongoUri = mongoTestConnection.connectionString();
        String mongoDatabase = mongoTestConnection.database();

        if (mongoUri == null || mongoUri.isBlank()) {
            throw new IllegalStateException("MongoDB URI is not set. Check the EndToEndResource configuration.");
        }

        try (MongoClient mongoClient = MongoClients.create(mongoUri)) {
            MongoDatabase database = mongoClient.getDatabase(mongoDatabase);

            if (!database.listCollectionNames().into(new ArrayList<>()).contains("patterns")) {
                database.createCollection("patterns");
                // Collection only — no per-namespace document. That priming belonged to the old
                // one-document-per-namespace shape; under the header/version shape it has no id
                // field, so the header reader surfaces it as a resource named "<Type> null".
            }

            // Guard on the specific grant, not collection existence: MongoIndexInitializationStep's
            // startup index creation on userAccess implicitly creates the (empty) collection
            // before this ever runs, so "does the collection exist" is never a useful check here.
            boolean grantExists = database.getCollection("userAccess").find(Filters.and(
                    Filters.eq("username", "test-user"),
                    Filters.eq("namespace", "finos"),
                    Filters.eq("permission", UserAccess.Permission.read.name())
            )).first() != null;
            if (!grantExists) {
                database.getCollection("userAccess").insertOne(
                        new Document("username", "test-user")
                                .append("namespace", "finos")
                                .append("permission", UserAccess.Permission.read.name())
                                .append("userAccessId", 101)
                );
            }

            counterSetup(database);
            namespaceSetup(database);
        }
    }

    /** Gets a user token for test-user. The JWT identifies the user; no application-specific
     *  scopes are needed because access decisions are made from the DB. */
    private String tokenForTestUser(String authServerUrl) {
        return given()
                .auth().preemptive().basic("calm-hub-client-app", "calm-hub-client-app-secret")
                .formParam("grant_type", "password")
                .formParam("username", "test-user")
                .formParam("password", "changeme")
                .when()
                .post(authServerUrl + "/protocol/openid-connect/token")
                .then()
                .statusCode(200)
                .extract()
                .path("access_token");
    }

    @Test
    @Order(1)
    void authenticated_user_with_db_read_access_can_read_patterns() {
        String authServerUrl = ConfigProvider.getConfig().getValue("quarkus.oidc.auth-server-url", String.class);
        String token = tokenForTestUser(authServerUrl);

        given()
                .auth().oauth2(token)
                .when().get("/api/calm/namespaces/finos/patterns")
                .then()
                .statusCode(200)
                .body("values", empty());
    }

    @Test
    @Order(2)
    void authenticated_user_with_read_only_db_access_cannot_create_pattern() {
        String authServerUrl = ConfigProvider.getConfig().getValue("quarkus.oidc.auth-server-url", String.class);
        String token = tokenForTestUser(authServerUrl);

        given()
                .auth().oauth2(token)
                .body(PATTERN)
                .header("Content-Type", "application/json")
                .when().post("/api/calm/namespaces/finos/patterns")
                .then()
                .statusCode(403);
    }

    @Test
    @Order(3)
    void unauthenticated_request_is_rejected() {
        given()
                .body(PATTERN)
                .header("Content-Type", "application/json")
                .when().post("/api/calm/namespaces/finos/patterns")
                .then()
                .statusCode(401);
    }

    @Test
    @Order(4)
    void authenticated_user_with_db_read_access_can_read_namespaces() {
        String authServerUrl = ConfigProvider.getConfig().getValue("quarkus.oidc.auth-server-url", String.class);
        String token = tokenForTestUser(authServerUrl);

        given()
                .auth().oauth2(token)
                .when().get("/api/calm/namespaces")
                .then()
                .statusCode(200)
                .body("values.name", hasItem("finos"))
                .body("values.description", hasItem("FINOS namespace"));
    }

    @Test
    @Order(5)
    void unauthenticated_request_for_namespaces_is_rejected() {
        given()
                .when().get("/api/calm/namespaces")
                .then()
                .statusCode(401);
    }

    @Test
    @Order(6)
    void read_only_user_cannot_post_to_calm_namespaces_resource() {
        String authServerUrl = ConfigProvider.getConfig().getValue("quarkus.oidc.auth-server-url", String.class);
        String token = tokenForTestUser(authServerUrl);

        String payload = "{\"$id\":\"http://localhost:8080/calm/namespaces/finos/patterns/my-pattern/versions/1.0.0\"}";

        given()
                .auth().oauth2(token)
                .body(payload)
                .header("Content-Type", "application/json")
                .when().post("/calm")
                .then()
                .statusCode(403);
    }

    @Test
    @Order(7)
    void read_only_user_cannot_put_to_calm_namespace_resource() {
        String authServerUrl = ConfigProvider.getConfig().getValue("quarkus.oidc.auth-server-url", String.class);
        String token = tokenForTestUser(authServerUrl);

        String payload = "{\"$id\":\"http://localhost:8080/calm/namespaces/finos/patterns/my-pattern/versions/1.0.0\"}";

        given()
                .auth().oauth2(token)
                .body(payload)
                .header("Content-Type", "application/json")
                .when().put("/calm")
                .then()
                .statusCode(403);
    }

    @Test
    @Order(8)
    void read_only_user_cannot_post_control_requirement_via_calm_endpoint() {
        String authServerUrl = ConfigProvider.getConfig().getValue("quarkus.oidc.auth-server-url", String.class);
        String token = tokenForTestUser(authServerUrl);

        String payload = "{\"$id\":\"http://localhost:8080/calm/domains/finos/controls/my-control/requirement/versions/1.0.0\"}";

        given()
                .auth().oauth2(token)
                .body(payload)
                .header("Content-Type", "application/json")
                .when().post("/calm")
                .then()
                .statusCode(403);
    }

    @Test
    @Order(9)
    void read_only_user_cannot_patch_the_metadata_of_a_document_or_a_version() {
        String authServerUrl = ConfigProvider.getConfig().getValue("quarkus.oidc.auth-server-url", String.class);
        String token = tokenForTestUser(authServerUrl);

        for (String path : new String[]{
                "/api/calm/namespaces/finos/patterns/1/metadata",
                "/api/calm/namespaces/finos/patterns/1/versions/1.0.0/metadata",
                "/calm/namespaces/finos/patterns/my-pattern/metadata"}) {
            given()
                    .auth().oauth2(token)
                    .contentType("application/merge-patch+json")
                    .body("{\"status\":\"ARCHIVED\"}")
                    .when().patch(path)
                    .then()
                    .statusCode(403);
        }
    }

    @Test
    @Order(10)
    void user_without_domain_access_cannot_patch_the_metadata_of_a_control() {
        String authServerUrl = ConfigProvider.getConfig().getValue("quarkus.oidc.auth-server-url", String.class);
        String token = tokenForTestUser(authServerUrl);

        given()
                .auth().oauth2(token)
                .contentType("application/merge-patch+json")
                .body("{\"status\":\"ARCHIVED\"}")
                .when().patch("/api/calm/domains/security/controls/1/requirement/metadata")
                .then()
                .statusCode(403);
    }

    @Test
    @Order(11)
    void unauthenticated_caller_cannot_patch_metadata() {
        given()
                .contentType("application/merge-patch+json")
                .body("{\"status\":\"ARCHIVED\"}")
                .when().patch("/api/calm/namespaces/finos/patterns/1/metadata")
                .then()
                .statusCode(401);
    }
}
