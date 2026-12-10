package org.finos.calm.services;

import io.vertx.core.json.JsonArray;
import io.vertx.core.json.JsonObject;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.is;

class TestArchitectureSchemaValidatorShould {

    private static final String SCHEMA = "https://calm.finos.org/release/1.2/meta/calm.json";
    private static final ArchitectureSchemaValidator VALIDATOR = new ArchitectureSchemaValidator(List.of("1.2", "1.3"));

    private static JsonObject architecture(JsonArray nodes) {
        return new JsonObject().put("$schema", SCHEMA).put("nodes", nodes).put("relationships", new JsonArray());
    }

    private static JsonObject node(int index) {
        return new JsonObject().put("unique-id", "n" + index).put("node-type", "service")
                .put("name", "Node " + index).put("description", "A node");
    }

    @Test
    void know_each_bundled_release() {
        assertThat(VALIDATOR.knownSchemas().contains(SCHEMA), is(true));
        assertThat(VALIDATOR.knownSchemas().contains("https://calm.finos.org/release/1.3/meta/calm.json"), is(true));
    }

    @Test
    void skip_a_release_that_it_cannot_read_and_check_the_others() {
        ArchitectureSchemaValidator validator = new ArchitectureSchemaValidator(List.of("9.9", "1.2"));

        assertThat(validator.knownSchemas(), is(java.util.Set.of(SCHEMA)));
        assertThat(validator.validate(architecture(new JsonArray().add(node(1)))).valid(), is(true));
    }

    @Test
    void accept_an_architecture_that_matches_its_release() {
        assertThat(VALIDATOR.validate(architecture(new JsonArray().add(node(1)))).valid(), is(true));
    }

    @Test
    void name_the_value_that_fails_with_a_json_pointer() {
        JsonObject broken = node(2);
        broken.remove("unique-id");
        ArchitectureSchemaValidator.Result result = VALIDATOR.validate(architecture(new JsonArray().add(node(1)).add(broken)));

        assertThat(result.valid(), is(false));
        assertThat(result.errors().stream().map(ArchitectureSchemaValidator.SchemaError::location).toList(), hasItem("/nodes/1"));
    }

    @Test
    void keep_the_first_errors_and_count_the_rest() {
        JsonArray nodes = new JsonArray();
        for (int i = 0; i < 30; i++) {
            nodes.add(new JsonObject().put("unique-id", "n" + i));
        }
        ArchitectureSchemaValidator.Result result = VALIDATOR.validate(architecture(nodes));

        assertThat(result.errors().size(), is(ArchitectureSchemaValidator.MAX_ERRORS));
        assertThat(result.moreErrors() > 0, is(true));
    }

    @Test
    void say_a_large_document_does_not_match_without_making_each_error() {
        // 2,000,000 nodes that each fail would make millions of errors and run a 1 GB heap out of memory.
        JsonArray nodes = new JsonArray();
        for (int i = 0; i < 2_000_000; i++) {
            nodes.add(0);
        }
        ArchitectureSchemaValidator.Result result = VALIDATOR.validate(architecture(nodes));

        assertThat(result.valid(), is(false));
        assertThat(result.errors().size(), is(1));
        assertThat(result.errors().get(0).error(), containsString("does not list the errors"));
        assertThat(result.moreErrors(), is(0));
    }

    @Test
    void list_the_errors_of_a_document_at_the_value_limit_and_not_above_it() {
        JsonArray at = new JsonArray();
        // The document itself, its $schema, nodes and relationships arrays are 4 values.
        for (int i = 0; i < ArchitectureSchemaValidator.MAX_LISTED_VALUES - 4; i++) {
            at.add(0);
        }
        assertThat(VALIDATOR.validate(architecture(at)).errors().stream()
                .map(ArchitectureSchemaValidator.SchemaError::location).toList(), hasItem("/nodes/0"));

        at.add(0);
        assertThat(VALIDATOR.validate(architecture(at)).errors().get(0).location(), is(""));
    }

    @Test
    void refuse_a_schema_that_this_hub_does_not_have() {
        for (Object schema : new Object[]{null, "https://calm.finos.org/release/9.9/meta/calm.json", 7}) {
            ArchitectureSchemaValidator.Result result = VALIDATOR.validate(
                    architecture(new JsonArray()).put("$schema", schema));
            assertThat(result.errors().get(0).location(), is("/$schema"));
            assertThat(result.errors().get(0).error(), containsString("1.2"));
        }
    }
}
