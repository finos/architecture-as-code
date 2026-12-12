package org.finos.calm.domain.metadata;

import org.finos.calm.domain.exception.InvalidMetadataPatchException;
import org.finos.calm.testutil.TestMaps;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertThrows;

class TestMetadataPatchShould {

    private static Map<String, Object> map(Object... keysAndValues) {
        return TestMaps.of(keysAndValues);
    }

    private static void refused(Object body) {
        assertThrows(InvalidMetadataPatchException.class, () -> MetadataPatch.parse(body));
    }

    @Test
    void accept_an_empty_patch_that_changes_nothing() {
        MetadataPatch patch = MetadataPatch.parse(map());

        assertThat(patch.statusPresent(), is(false));
        assertThat(patch.userPresent(), is(false));
    }

    @Test
    void read_a_status_and_user_data() {
        MetadataPatch patch = MetadataPatch.parse(map("status", "ARCHIVED", "user", map("owner", "team-a")));

        assertThat(patch.statusPresent(), is(true));
        assertThat(patch.status(), is(ArchiveStatus.ARCHIVED));
        assertThat(patch.userPresent(), is(true));
        assertThat(patch.user(), is(map("owner", "team-a")));
    }

    @Test
    void read_a_null_status_and_a_null_user_as_removals() {
        MetadataPatch patch = MetadataPatch.parse(map("status", null, "user", null));

        assertThat(patch.statusPresent(), is(true));
        assertThat(patch.status(), is(nullValue()));
        assertThat(patch.userPresent(), is(true));
        assertThat(patch.user(), is(nullValue()));
    }

    @Test
    void refuse_a_body_that_is_not_an_object() {
        refused("status");
        refused(null);
        refused(List.of());
    }

    @Test
    void refuse_each_key_that_a_user_may_not_set() {
        refused(map("calm", map("archivedBy", "me")));
        refused(map("ext", map()));
        refused(map("other", "x"));
        refused(map("status", "ARCHIVED", "calm", map()));
    }

    @Test
    void refuse_a_status_that_is_not_active_or_archived() {
        refused(map("status", "DELETED"));
        refused(map("status", "archived"));
        refused(map("status", 1));
    }

    @Test
    void refuse_user_data_that_is_not_an_object() {
        refused(map("user", "text"));
        refused(map("user", List.of()));
    }

    @Test
    void refuse_a_user_key_with_a_dot_a_dollar_or_a_bad_length() {
        refused(map("user", map("a.b", 1)));
        refused(map("user", map("$set", 1)));
        refused(map("user", map("", 1)));
        refused(map("user", map("k".repeat(65), 1)));
        MetadataPatch.parse(map("user", map("k".repeat(64), 1)));
    }

    @Test
    void refuse_user_data_nested_deeper_than_the_limit() {
        Map<String, Object> deepest = map("leaf", 1);
        Map<String, Object> value = deepest;
        for (int level = 1; level <= MetadataPatch.MAX_USER_DEPTH; level++) {
            value = map("k", value);
        }
        refused(map("user", value));

        Map<String, Object> allowed = deepest;
        for (int level = 1; level < MetadataPatch.MAX_USER_DEPTH; level++) {
            allowed = map("k", allowed);
        }
        MetadataPatch.parse(map("user", allowed));
    }

    @Test
    void refuse_user_data_with_too_many_keys_at_one_level() {
        Map<String, Object> many = new HashMap<>();
        for (int i = 0; i <= MetadataPatch.MAX_KEYS_PER_LEVEL; i++) {
            many.put("k" + i, i);
        }
        refused(map("user", many));
    }

    @Test
    void refuse_user_data_over_the_size_limit() {
        refused(map("user", map("text", "x".repeat(MetadataPatch.MAX_USER_BYTES))));
    }

    @Test
    void refuse_a_value_that_json_cannot_hold() {
        refused(map("user", map("number", Double.NaN)));
        refused(map("user", map("number", Double.POSITIVE_INFINITY)));
        refused(map("user", map("object", new Object())));
        refused(map("user", map("list", new ArrayList<>(java.util.Arrays.asList("a", null)))));
    }

    @Test
    void accept_each_json_value_type_in_user_data() {
        MetadataPatch.parse(map("user", map("text", "t", "flag", true, "count", 3, "ratio", 1.5,
                "nested", map("a", 1), "list", List.of("a", map("b", 2)))));
    }

    @Test
    void merge_user_data_as_rfc_7396_says() {
        MetadataPatch patch = MetadataPatch.parse(map("user", map(
                "added", 1, "replaced", "new", "removed", null, "nested", map("keep", null, "set", 2))));

        Map<String, Object> merged = patch.mergeUser(map("replaced", "old", "removed", 5,
                "nested", map("keep", 1, "other", 3), "untouched", true));

        assertThat(merged, is(map("added", 1, "replaced", "new", "untouched", true,
                "nested", map("other", 3, "set", 2))));
    }

    @Test
    void replace_a_value_that_is_not_an_object_when_the_patch_has_an_object() {
        MetadataPatch patch = MetadataPatch.parse(map("user", map("a", map("b", 1))));

        assertThat(patch.mergeUser(map("a", "text")), is(map("a", map("b", 1))));
    }

    @Test
    void replace_a_list_as_a_whole() {
        MetadataPatch patch = MetadataPatch.parse(map("user", map("tags", List.of("x"))));

        assertThat(patch.mergeUser(map("tags", List.of("a", "b"))), is(map("tags", List.of("x"))));
    }

    @Test
    void create_the_parent_of_a_removal_that_has_nothing_to_remove() {
        MetadataPatch patch = MetadataPatch.parse(map("user", map("a", map("b", null))));

        assertThat(patch.mergeUser(map()), is(map("a", map())));
    }

    @Test
    void give_no_user_data_for_a_null_user() {
        assertThat(MetadataPatch.parse(map("user", null)).mergeUser(map("a", 1)), is(map()));
    }

    @Test
    void refuse_a_merge_that_takes_the_user_data_over_the_size_limit() {
        Map<String, Object> current = map();
        for (int i = 0; i < 10; i++) {
            current.put("k" + i, "x".repeat(1500));
        }
        MetadataPatch patch = MetadataPatch.parse(map("user", map("more", "x".repeat(2000))));

        assertThrows(InvalidMetadataPatchException.class, () -> patch.mergeUser(current));
    }

    private static Object nestedLists(int levels) {
        Object value = "leaf";
        for (int i = 0; i < levels; i++) {
            value = List.of(value);
        }
        return value;
    }

    @Test
    void count_a_list_as_a_level_of_depth() {
        // The user object is level 1, so a list inside it is level 2.
        MetadataPatch.parse(map("user", map("a", nestedLists(MetadataPatch.MAX_USER_DEPTH - 1))));

        refused(map("user", map("a", nestedLists(MetadataPatch.MAX_USER_DEPTH))));
        refused(map("user", map("a", nestedLists(180))));
    }

    @Test
    void count_the_list_and_the_object_inside_it_as_separate_levels() {
        MetadataPatch.parse(map("user", map("a", List.of(map("b", map("c", map("d", 1)))))));

        refused(map("user", map("a", List.of(map("b", map("c", map("d", map("e", 1))))))));
    }

    @Test
    void refuse_a_merge_that_leaves_too_many_keys_at_one_level() {
        Map<String, Object> current = map();
        Map<String, Object> added = map();
        for (int i = 0; i < MetadataPatch.MAX_KEYS_PER_LEVEL / 2 + 5; i++) {
            current.put("current" + i, i);
            added.put("added" + i, i);
        }
        MetadataPatch patch = MetadataPatch.parse(map("user", added));

        assertThrows(InvalidMetadataPatchException.class, () -> patch.mergeUser(current));
    }

    @Test
    void accept_a_merge_that_stays_within_the_key_limit() {
        MetadataPatch patch = MetadataPatch.parse(map("user", map("added", 1)));

        assertThat(patch.mergeUser(map("current", 2)), is(map("current", 2, "added", 1)));
    }

    @Test
    void refuse_a_whole_number_that_does_not_fit_in_64_bits() {
        java.math.BigInteger huge = new java.math.BigInteger("123456789012345678901234567890");

        refused(map("user", map("n", huge)));
        refused(map("user", map("a", List.of(huge))));
        refused(map("user", map("a", map("n", huge))));
    }

    @Test
    void accept_the_numbers_that_a_store_can_hold() {
        MetadataPatch.parse(map("user", map("int", 1, "long", Long.MAX_VALUE, "negative", Long.MIN_VALUE, "decimal", 1.5)));
    }
}
