package org.finos.calm.extensions;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.vertx.core.json.JsonArray;
import io.vertx.core.json.JsonObject;
import org.finos.calm.domain.extensions.ExtensionManifest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.function.Consumer;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import static org.finos.calm.extensions.TestExtensionFormsShould.reviewForm;
import static org.finos.calm.extensions.TestExtensionFormsShould.withForm;
import static org.finos.calm.extensions.TestExtensionManifestLoaderShould.contribution;
import static org.finos.calm.extensions.TestExtensionManifestLoaderShould.route;
import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.containsInAnyOrder;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.sameInstance;
import static org.junit.jupiter.api.Assertions.assertThrows;

class TestExtensionWizardsShould {

    private static final String ID = "team-services";
    private static final ObjectMapper JSON = new ObjectMapper();

    private final ExtensionManifestLoader loader = new ExtensionManifestLoader();

    static JsonObject onboarding() {
        return new JsonObject()
                .put("id", "onboard-service")
                .put("title", "Onboard a service")
                .put("target", "resource")
                .put("state", "onboarding-state")
                .put("route", "onboarding-save")
                .put("steps", new JsonArray()
                        .add(new JsonObject().put("id", "owner").put("title", "Owner").put("fields", new JsonArray()
                                .add(new JsonObject().put("id", "team").put("type", "text").put("label", "Owning team")
                                        .put("required", true))
                                .add(new JsonObject().put("id", "tier").put("type", "number").put("label", "Tier")
                                        .put("integer", true).put("minimum", 1).put("maximum", 3))))
                        .add(new JsonObject().put("id", "risk").put("title", "Risk")
                                .put("forms", new JsonArray().add("request-review")))
                        .add(new JsonObject().put("id", "confirm").put("title", "Confirm")
                                .put("description", "Send the service for approval.").put("fields", new JsonArray())));
    }

    /** A manifest with the review form and the onboarding wizard, whose routes take the resource target. */
    static JsonObject withWizard(JsonObject wizard) {
        JsonObject manifest = withForm(reviewForm());
        manifest.getJsonArray("routes")
                .add(route("onboarding-state", "GET", "/onboarding/{namespace}/{resourceType}/{resourceId}", "read")
                        .put("readOnly", true))
                .add(route("onboarding-save", "PUT", "/onboarding/{namespace}/{resourceType}/{resourceId}", "write"));
        manifest.getJsonObject("contributes").put("wizard", new JsonArray().add(wizard));
        return manifest;
    }

    private static JsonObject wizard(JsonObject manifest) {
        return manifest.getJsonObject("contributes").getJsonArray("wizard").getJsonObject(0);
    }

    private static JsonObject step(JsonObject manifest, int index) {
        return wizard(manifest).getJsonArray("steps").getJsonObject(index);
    }

    private static JsonObject routeOf(JsonObject manifest, String id) {
        return manifest.getJsonArray("routes").stream().map(JsonObject.class::cast)
                .filter(r -> r.getString("id").equals(id)).findFirst().orElseThrow();
    }

    private String refusal(JsonObject manifest) {
        return assertThrows(IllegalStateException.class, () -> loader.parse(manifest.encode(), ID, "test")).getMessage();
    }

    @Test
    void read_a_wizard_and_make_both_of_its_routes_dedicated() {
        ExtensionManifest manifest = loader.parse(withWizard(onboarding()).encode(), ID, "test");

        ExtensionManifest.Wizard wizard = manifest.wizard("onboard-service").orElseThrow();
        assertThat(wizard.target(), is("resource"));
        assertThat(wizard.steps().get(0).fields().size(), is(2));
        assertThat(wizard.steps().get(1).forms(), equalTo(java.util.List.of("request-review")));
        assertThat(wizard.steps().get(1).fields() == null, is(true));
        assertThat(wizard.step("confirm").orElseThrow().fields(), empty());
        assertThat(manifest.wizard("missing").isPresent(), is(false));
        assertThat(manifest.dedicatedRoutes(), containsInAnyOrder("request-review", "onboarding-state", "onboarding-save"));
    }

    @Test
    void accept_a_wizard_and_a_step_id_of_64_characters() {
        JsonObject manifest = withWizard(onboarding().put("id", "w".repeat(64)));
        step(manifest, 2).put("id", "s".repeat(64));

        ExtensionManifest.Wizard wizard = loader.parse(manifest.encode(), ID, "test").wizard("w".repeat(64)).orElseThrow();
        assertThat(wizard.steps().get(2).id(), is("s".repeat(64)));
    }

    @Test
    void default_the_target_to_none() {
        JsonObject manifest = withWizard(onboarding());
        wizard(manifest).remove("target");
        routeOf(manifest, "onboarding-state").put("path", "/onboarding").put("scope", "authenticated");
        routeOf(manifest, "onboarding-save").put("path", "/onboarding").put("scope", "authenticated");

        assertThat(loader.parse(manifest.encode(), ID, "test").wizard("onboard-service").orElseThrow().target(), is("none"));
    }

    @Test
    void leave_out_a_wizard_whose_save_route_a_read_only_hub_refuses() {
        ExtensionManifest manifest = loader.parse(withWizard(onboarding()).encode(), ID, "test");
        ExtensionManifest readOnly = manifest.withRoutes(r -> "GET".equals(r.method()) || r.readOnly());

        assertThat(readOnly.wizard("onboard-service").isPresent(), is(false));
        assertThat(manifest.withRoutes(r -> true).wizard("onboard-service").isPresent(), is(true));
    }

    static Stream<Arguments> brokenWizards() {
        return Stream.of(
                Arguments.of((Consumer<JsonObject>) m -> routeOf(m, "onboarding-state").remove("readOnly"),
                        "wizard 'onboard-service' state must name a GET readOnly route"),
                Arguments.of((Consumer<JsonObject>) m -> wizard(m).put("state", "missing"),
                        "wizard 'onboard-service' state names route 'missing', which is not declared"),
                Arguments.of((Consumer<JsonObject>) m -> wizard(m).put("route", "missing"),
                        "wizard 'onboard-service' names route 'missing', which is not declared"),
                Arguments.of((Consumer<JsonObject>) m -> routeOf(m, "onboarding-save").put("method", "DELETE"),
                        "wizard 'onboard-service' must name a POST, PUT or PATCH route, but route 'onboarding-save' is DELETE"),
                Arguments.of((Consumer<JsonObject>) m -> routeOf(m, "onboarding-save").put("method", "POST")
                                .put("readOnly", true).put("scope", "read").put("hubData", new JsonArray().add("document")),
                        "names route 'onboarding-save', which has hubData"),
                Arguments.of((Consumer<JsonObject>) m -> wizard(m).put("target", "none"),
                        "wizard 'onboard-service' state route 'onboarding-state' has {namespace} in its path, which target 'none' does not give"),
                Arguments.of((Consumer<JsonObject>) m -> routeOf(m, "onboarding-save").put("path", "/onboarding/{namespace}/{other}"),
                        "wizard 'onboard-service' route 'onboarding-save' has {other} in its path"),
                Arguments.of((Consumer<JsonObject>) m -> m.getJsonObject("contributes").getJsonArray("wizard").add(onboarding()),
                        "wizard 'onboard-service' is declared more than once"),
                Arguments.of((Consumer<JsonObject>) m -> step(m, 2).put("id", "owner"),
                        "wizard 'onboard-service' step 'owner' is declared more than once"),
                Arguments.of((Consumer<JsonObject>) m -> step(m, 1).put("forms", new JsonArray().add("missing")),
                        "step 'risk' names form 'missing', which is not declared"),
                Arguments.of((Consumer<JsonObject>) m -> step(m, 1).put("forms", new JsonArray().add("request-review").add("request-review")),
                        "step 'risk' names form 'request-review' more than once"),
                Arguments.of((Consumer<JsonObject>) m -> step(m, 0).getJsonArray("fields").add(new JsonObject()
                                .put("id", "team").put("type", "text").put("label", "Again")),
                        "step 'owner' field 'team' is declared more than once"),
                Arguments.of((Consumer<JsonObject>) m -> step(m, 0).getJsonArray("fields").getJsonObject(0).put("minimum", 1),
                        "step 'owner' field 'team' is a text field, so it cannot have minimum"),
                Arguments.of((Consumer<JsonObject>) m -> step(m, 0).getJsonArray("fields").add(new JsonObject()
                                .put("id", "evidence").put("type", "file").put("label", "Evidence").put("accept", new JsonArray().add("application/pdf"))),
                        "step 'owner' field 'evidence' is a file field. A step takes files only through a form in forms"),
                Arguments.of((Consumer<JsonObject>) m -> step(m, 0).getJsonArray("fields").add(new JsonObject()
                                .put("id", "lead").put("type", "choice").put("label", "Lead")
                                .put("optionsFrom", new JsonObject().put("route", "onboarding-save").put("query", "q"))),
                        "field 'lead' optionsFrom must name a GET readOnly route"),
                Arguments.of((Consumer<JsonObject>) m -> m.getJsonObject("contributes").put("designer-tab",
                                new JsonArray().add(contribution("progress", "onboarding-state"))),
                        "route 'onboarding-state' is named by"),
                // The schema: exactly one of fields and forms, and 1 to 20 steps.
                Arguments.of((Consumer<JsonObject>) m -> step(m, 1).put("fields", new JsonArray()), "/steps/1"),
                Arguments.of((Consumer<JsonObject>) m -> step(m, 1).remove("forms"), "/steps/1"),
                Arguments.of((Consumer<JsonObject>) m -> wizard(m).put("steps", new JsonArray()), "/steps"),
                Arguments.of((Consumer<JsonObject>) m -> wizard(m).put("steps", new JsonArray(IntStream.range(0, 21)
                        .mapToObj(i -> new JsonObject().put("id", "s" + i).put("title", "S").put("fields", new JsonArray()))
                        .toList())), "/steps"),
                // A screen link names a wizard and a step in a URL key of at most 64 characters each.
                Arguments.of((Consumer<JsonObject>) m -> wizard(m).put("id", "w".repeat(65)), "/id"),
                Arguments.of((Consumer<JsonObject>) m -> step(m, 2).put("id", "s".repeat(65)), "/steps/2/id"),
                Arguments.of((Consumer<JsonObject>) m -> wizard(m).put("extra", true), "extra"));
    }

    @Test
    void refuse_a_menu_route_that_is_the_state_route_of_a_wizard() {
        JsonObject manifest = withWizard(onboarding());
        wizard(manifest).remove("target");
        routeOf(manifest, "onboarding-state").put("path", "/onboarding").put("scope", "authenticated");
        routeOf(manifest, "onboarding-save").put("path", "/onboarding").put("scope", "authenticated");
        manifest.getJsonObject("contributes").getJsonArray("screen").add(contribution("admin", "screen").put("menu", "caller"));
        manifest.put("menuRoute", "onboarding-state");

        assertThat(refusal(manifest), containsString("route 'onboarding-state' is named by"));
    }

    @ParameterizedTest
    @MethodSource("brokenWizards")
    void refuse_a_wizard_that_breaks_a_rule(Consumer<JsonObject> breakIt, String expected) {
        JsonObject manifest = withWizard(onboarding());
        breakIt.accept(manifest);

        assertThat(refusal(manifest), containsString(expected));
    }

    private static ExtensionManifest.Wizard parsed() {
        return new ExtensionManifestLoader().parse(withWizard(onboarding()).encode(), ID, "test")
                .wizard("onboard-service").orElseThrow();
    }

    private static ExtensionProxyResponse reply(int status, String contentType, String body) {
        return new ExtensionProxyResponse(status, contentType == null ? Map.of() : Map.of("Content-Type", contentType),
                body.getBytes(StandardCharsets.UTF_8));
    }

    private static JsonNode checked(String body) throws IOException {
        return JSON.readTree(ExtensionWizards.checkedState(parsed(), reply(200, "application/json", body)).body());
    }

    @Test
    void pass_on_only_the_steps_statuses_and_field_values_of_the_wizard() throws IOException {
        String body = """
                {"steps":{
                  "owner":{"status":"done","message":"Saved by Ana","values":{"team":"Payments","tier":7,"other":"x",
                    "lead":{"value":"a","label":"A"}},"extra":1},
                  "risk":{"status":"blocked","message":"Waiting for the owner","values":{"team":"x"}},
                  "unknown":{"status":"done"}
                },"current":"risk","extra":true}""";

        assertThat(checked(body), equalTo(JSON.readTree("""
                {"steps":{
                  "owner":{"status":"done","message":"Saved by Ana","values":{"team":"Payments","tier":7}},
                  "risk":{"status":"blocked","message":"Waiting for the owner"}
                },"current":"risk"}""")));
    }

    @Test
    void keep_a_value_that_its_field_refuses_so_the_ui_can_show_its_error() throws IOException {
        JsonNode state = checked("""
                {"steps":{"owner":{"status":"todo","values":{"team":{"value":"t1","label":"Team 1"},"tier":"high",
                  "x":null}}}}""");

        assertThat(state.at("/steps/owner/values"), equalTo(JSON.readTree("""
                {"team":{"value":"t1","label":"Team 1"},"tier":"high"}""")));
    }

    @Test
    void drop_a_current_step_or_a_message_or_a_value_that_is_not_valid() throws IOException {
        JsonNode state = checked("""
                {"steps":{"owner":{"status":"todo","message":7,"values":{"team":[1],"tier":{"value":"1","label":" "}}},
                  "confirm":{"status":"todo","message":"%s"}},"current":"missing"}""".formatted("x".repeat(1001)));

        assertThat(state, equalTo(JSON.readTree("""
                {"steps":{"owner":{"status":"todo","values":{}},"confirm":{"status":"todo"}}}""")));
        assertThat(checked("{}"), equalTo(JSON.readTree("{\"steps\":{}}")));
    }

    @ParameterizedTest
    @ValueSource(strings = {"[]", "not json", "{\"steps\":[]}", "{\"steps\":{\"owner\":{\"status\":\"started\"}}}",
            "{\"steps\":{\"owner\":\"done\"}}", "{\"steps\":{\"owner\":{}}}"})
    void refuse_a_state_that_hub_cannot_read(String body) {
        ExtensionProxyException e = assertThrows(ExtensionProxyException.class,
                () -> ExtensionWizards.checkedState(parsed(), reply(200, "application/json", body)));

        assertThat(e.status(), is(502));
    }

    @Test
    void refuse_a_state_that_is_not_json() {
        assertThrows(ExtensionProxyException.class,
                () -> ExtensionWizards.checkedState(parsed(), reply(200, "text/plain", "{\"steps\":{}}")));
    }

    @Test
    void pass_on_a_reply_that_is_not_a_success_as_it_came() {
        ExtensionProxyResponse refused = reply(404, "application/json", "{\"error\":\"No such service\"}");

        assertThat(ExtensionWizards.checkedState(parsed(), refused), sameInstance(refused));
    }
}
