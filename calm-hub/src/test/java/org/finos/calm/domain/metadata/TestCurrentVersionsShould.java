package org.finos.calm.domain.metadata;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Set;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.sameInstance;

class TestCurrentVersionsShould {

    private static final List<String> VERSIONS = List.of("1.0.0", "2.0.0", "3.0.0");

    @Test
    void leave_out_the_hidden_versions_and_keep_the_order() {
        assertThat(CurrentVersions.of(VERSIONS, Set.of("1.0.0", "3.0.0")), is(List.of("2.0.0")));
    }

    @Test
    void return_the_same_list_when_nothing_is_hidden() {
        assertThat(CurrentVersions.of(VERSIONS, Set.of()), sameInstance(VERSIONS));
    }

    @Test
    void keep_every_version_when_none_would_be_left_as_for_an_archived_document() {
        assertThat(CurrentVersions.of(VERSIONS, Set.copyOf(VERSIONS)), sameInstance(VERSIONS));
    }

    @Test
    void compare_a_version_number_by_its_text() {
        assertThat(CurrentVersions.of(List.of(1, 2), Set.of("2")), is(List.of(1)));
    }
}
