package org.finos.calm.resources;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.QuarkusTestProfile;
import io.quarkus.test.junit.TestProfile;
import io.quarkus.test.security.TestSecurity;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.is;

@QuarkusTest
@TestProfile(TestUiConfigEndpointReadOnlyShould.ReadOnlyProfile.class)
class TestUiConfigEndpointReadOnlyShould {

    public static class ReadOnlyProfile implements QuarkusTestProfile {
        @Override
        public Map<String, String> getConfigOverrides() {
            return Map.of("calm.readonly", "true");
        }
    }

    @Test
    @TestSecurity(user = "alice")
    void report_that_a_read_only_hub_can_neither_write_nor_archive() {
        given()
                .when()
                .get("/api/calm/ui/config")
                .then()
                .statusCode(200)
                .body("capabilities.writable", is(false))
                .body("capabilities.archive", is(false));
    }
}
