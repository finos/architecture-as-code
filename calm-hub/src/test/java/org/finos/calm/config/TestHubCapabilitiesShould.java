package org.finos.calm.config;

import org.junit.jupiter.api.Test;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.is;

class TestHubCapabilitiesShould {

    @Test
    void accept_writes_and_archive_in_mongo_and_standalone_mode() {
        for (String mode : new String[]{"mongo", "standalone"}) {
            HubCapabilities capabilities = new HubCapabilities(mode, false);

            assertThat(mode, capabilities.writable(), is(true));
            assertThat(mode, capabilities.archive(), is(true));
        }
    }

    @Test
    void refuse_writes_and_archive_on_a_read_only_hub() {
        HubCapabilities capabilities = new HubCapabilities("standalone", true);

        assertThat(capabilities.writable(), is(false));
        assertThat(capabilities.archive(), is(false));
    }

    @Test
    void refuse_writes_and_archive_in_github_mode() {
        HubCapabilities capabilities = new HubCapabilities("github", false);

        assertThat(capabilities.writable(), is(false));
        assertThat(capabilities.archive(), is(false));
    }
}
