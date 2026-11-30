package org.finos.calm.store.github;

import org.finos.calm.domain.NumericResourceId;
import org.finos.calm.domain.WriteStamps;
import org.finos.calm.store.util.StampedFamily;
import org.junit.jupiter.api.Test;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.anEmptyMap;
import static org.hamcrest.Matchers.is;

class TestGitHubWriteStampStoreShould {

    private final GitHubWriteStampStore store = new GitHubWriteStampStore();

    @Test
    void return_no_stamps_for_a_version() {
        assertThat(store.getVersionStamps(StampedFamily.ARCHITECTURE, null, "finos", new NumericResourceId(1), "1.0.0"),
                is(WriteStamps.NONE));
    }

    @Test
    void return_no_stamps_for_the_versions_of_a_resource() {
        assertThat(store.getVersionStamps(StampedFamily.ARCHITECTURE, null, "finos", new NumericResourceId(1)),
                is(anEmptyMap()));
    }
}
