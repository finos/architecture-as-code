package org.finos.calm.resources;

import io.quarkus.test.InjectMock;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;
import io.quarkus.test.security.TestSecurity;
import org.eclipse.microprofile.config.ConfigProvider;
import org.finos.calm.domain.UserAccess;
import org.finos.calm.extensions.FixtureBackend;
import org.finos.calm.store.UserAccessStore;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.net.URI;
import java.util.List;

import static io.restassured.RestAssured.given;
import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.nullValue;
import static org.mockito.Mockito.when;

@QuarkusTest
@TestProfile(TestExtensionProxyResourceShould.ProxyProfile.class)
class TestExtensionWizardResourceShould {

    private static final String WIZARD = "/api/calm/extensions/proxy-test/wizards/onboard";
    private static final String DISPATCH = "Calm-Extension-Dispatch";
    private static final String STEP = "{\"submission\":\"3f1beb2b-bded-4fda-96cc-1af7192f24b6\","
            + "\"context\":{\"namespace\":\"finos\",\"resourceType\":\"architectures\",\"resourceId\":\"1\",\"version\":\"1.0.0\"},"
            + "\"input\":{\"team\":\"%s\"}}";
    private static FixtureBackend backend;

    @InjectMock
    UserAccessStore mockUserAccessStore;

    @BeforeAll
    static void startBackend() {
        String url = ConfigProvider.getConfig().getValue("calm.extensions.\"proxy-test\".backend-url", String.class);
        backend = new FixtureBackend(URI.create(url).getPort());
    }

    @AfterAll
    static void stopBackend() {
        backend.close();
    }

    @BeforeEach
    void setup() {
        backend.reset();
        when(mockUserAccessStore.getGrantsForUser("alice"))
                .thenReturn(List.of(new UserAccess("alice", UserAccess.Permission.write, "finos")));
    }

    @Test
    @TestSecurity(user = "alice")
    void save_a_step_and_say_that_it_was_sent() {
        backend.reply(FixtureBackend.Reply.json(200, "{\"message\":\"Saved\"}"));

        given().contentType("application/json").body(STEP.formatted("Payments"))
                .when().post(WIZARD + "/steps/owner")
                .then().statusCode(200)
                .header(DISPATCH, "sent")
                .body("message", equalTo("Saved"));

        assertThat(backend.received().pathAndQuery(), equalTo("/base/onboarding/finos"));
        assertThat(backend.received().body(), containsString("\"step\":\"owner\""));
    }

    @Test
    @TestSecurity(user = "alice")
    void return_the_field_errors_of_a_step_without_sending() {
        given().contentType("application/json").body(STEP.formatted(""))
                .when().post(WIZARD + "/steps/owner")
                .then().statusCode(422)
                .header(DISPATCH, "not-sent")
                .body("fields.team", equalTo("Enter a value."));

        assertThat(backend.received(), nullValue());
    }

    @Test
    @TestSecurity(user = "alice")
    void read_the_checked_state_for_the_target_in_the_query() {
        backend.reply(FixtureBackend.Reply.json(200,
                "{\"steps\":{\"owner\":{\"status\":\"done\",\"values\":{\"team\":\"Payments\",\"x\":1}}},\"current\":\"review\"}"));

        given().queryParam("namespace", "finos").queryParam("resourceType", "architectures").queryParam("resourceId", "1")
                .queryParam("version", "1.0.0")
                .when().get(WIZARD + "/state")
                .then().statusCode(200)
                .header(DISPATCH, "sent")
                .body("steps.owner.values.team", equalTo("Payments"))
                .body("steps.owner.values.x", nullValue())
                .body("current", equalTo("review"));

        assertThat(backend.received().pathAndQuery(), containsString("/base/onboarding/finos?"));
    }

    @Test
    @TestSecurity(user = "alice")
    void refuse_a_target_given_twice_and_a_wizard_route_through_the_generic_proxy() {
        given().queryParam("namespace", "finos", "other").queryParam("resourceType", "architectures")
                .queryParam("resourceId", "1").queryParam("version", "1.0.0")
                .when().get(WIZARD + "/state")
                .then().statusCode(400)
                .header(DISPATCH, "not-sent");
        given().when().get("/api/calm/extensions/proxy-test/api/onboarding/finos")
                .then().statusCode(404)
                .body("error", containsString("through its CALM Hub endpoint"));

        assertThat(backend.received(), nullValue());
    }

    @Test
    void return_401_when_not_authenticated() {
        given().contentType("application/json").body(STEP.formatted("Payments"))
                .when().post(WIZARD + "/steps/owner")
                .then().statusCode(401);
        given().when().get(WIZARD + "/state").then().statusCode(401);

        assertThat(backend.received(), nullValue());
    }
}
