package org.finos.calm.security;

import io.quarkus.test.InjectMock;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.QuarkusTestProfile;
import io.quarkus.test.junit.TestProfile;
import io.quarkus.vertx.http.runtime.filters.Filters;
import org.finos.calm.store.NamespaceStore;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import java.util.List;
import java.util.Map;
import java.util.Optional;

import static io.restassured.RestAssured.given;
import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.verifyNoInteractions;

@QuarkusTest
@TestProfile(TestHostHeaderFilterShould.Profile.class)
class TestHostHeaderFilterShould {

    public static class Profile implements QuarkusTestProfile {
        @Override
        public Map<String, String> getConfigOverrides() {
            return Map.of(
                    "calm.auth.enabled", "false",
                    "calm.hub.base-url", " https://Public_Hub.example.com/ ",
                    "calm.hub.allowed-hosts", "calm-hub, Hub.internal.example.com");
        }
    }

    @InjectMock
    NamespaceStore mockNamespaceStore;

    @ParameterizedTest
    @ValueSource(strings = {
            "localhost:8080", "LocalHost", "127.0.0.1:8080", "10.0.3.7:8080", "[::1]:8080",
            "public_hub.example.com", "calm-hub:8080", "HUB.internal.example.com"})
    void accept_a_known_host(String host) {
        given().header("Host", host).when().get("/api/calm/namespaces").then().statusCode(200);
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "site.example:8080", "localhost.site.example", "127.0.0.1.site.example", "www.public_hub.example.com"})
    void refuse_any_other_host(String host) {
        given().header("Host", host).when().get("/api/calm/namespaces").then()
                .statusCode(403)
                .header("X-Content-Type-Options", equalTo("nosniff"))
                .body(containsString("calm.hub.allowed-hosts"));

        verifyNoInteractions(mockNamespaceStore);
    }

    @ParameterizedTest
    @CsvSource({"POST,/api/calm/namespaces", "POST,/mcp", "GET,/", "GET,/q/swagger-ui/", "GET,/q/openapi"})
    void refuse_another_host_on_every_route(String method, String path) {
        given().header("Host", "site.example").header("X-Forwarded-Host", "localhost")
                .contentType("application/json").body("{\"name\":\"finos\",\"description\":\"d\"}")
                .when().request(method, path).then().statusCode(403);

        verifyNoInteractions(mockNamespaceStore);
    }

    @ParameterizedTest
    @ValueSource(strings = {"https://hub.example.com", "hub.example.com:8080", "*.example.com", "hub calm-hub", " "})
    void not_start_with_an_allowed_host_that_is_not_a_name(String allowedHost) {
        HostHeaderFilter filter = filter("http://localhost:8080", List.of(allowedHost));

        IllegalStateException e = assertThrows(IllegalStateException.class, () -> filter.register(new Filters()));

        assertThat(e.getMessage(), containsString(allowedHost));
    }

    @ParameterizedTest
    @ValueSource(strings = {"hub.example.com", "https://hub example", "https:///"})
    void still_start_when_the_base_url_has_no_host(String baseUrl) {
        Filters filters = new Filters();

        filter(baseUrl, List.of()).register(filters);

        assertThat(filters.getFilters().size(), equalTo(1));
    }

    @Test
    void not_check_the_host_when_authentication_is_on() {
        HostHeaderFilter filter = filter("http://localhost:8080", List.of());
        filter.authEnabled = true;
        Filters filters = new Filters();

        filter.register(filters);

        assertThat(filters.getFilters().size(), equalTo(0));
    }

    private static HostHeaderFilter filter(String baseUrl, List<String> allowedHosts) {
        HostHeaderFilter filter = new HostHeaderFilter();
        filter.baseUrl = baseUrl;
        filter.allowedHosts = Optional.of(allowedHosts);
        filter.trustedProxies = Optional.empty();
        return filter;
    }
}
