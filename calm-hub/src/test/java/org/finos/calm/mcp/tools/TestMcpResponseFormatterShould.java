package org.finos.calm.mcp.tools;

import io.quarkiverse.mcp.server.TextContent;
import io.quarkiverse.mcp.server.ToolResponse;
import org.finos.calm.domain.Tags;
import org.finos.calm.domain.WriteStamps;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.not;

class TestMcpResponseFormatterShould {

    @Test
    void show_the_path_and_variant_from_a_listing_entry_when_present() {
        ToolResponse response = McpResponseFormatter.formatResourceList("pattern", "namespace", "finos",
                List.of(new McpResponseFormatter.ResourceSummary("foo.dev", "Foo", "desc",
                        new Tags("team", "dev"))));

        String text = ((TextContent) response.firstContent()).text();
        assertThat(text, containsString("ID: foo.dev"));
        assertThat(text, containsString("Path: team"));
        assertThat(text, containsString("Variant: dev"));
    }

    @Test
    void omit_tags_that_a_listing_entry_does_not_have() {
        ToolResponse response = McpResponseFormatter.formatResourceList("pattern", "namespace", "finos",
                List.of(new McpResponseFormatter.ResourceSummary("foo", "Foo", "desc")));

        String text = ((TextContent) response.firstContent()).text();
        assertThat(text, not(containsString("Path:")));
        assertThat(text, not(containsString("Variant:")));
    }

    private static final WriteStamps STAMPS =
            new WriteStamps("2026-11-30T10:15:30.123Z", "alice", "2026-11-30T11:15:30.123Z", "bob");

    private static String text(ToolResponse response) {
        return ((TextContent) response.firstContent()).text();
    }

    @Test
    void show_who_created_and_updated_a_listing_entry() {
        String text = text(McpResponseFormatter.formatResourceList("pattern", "namespace", "finos",
                List.of(new McpResponseFormatter.ResourceSummary("1", "Foo", "desc", null, STAMPS))));

        assertThat(text, containsString("Created: 2026-11-30T10:15:30.123Z by alice, Updated: 2026-11-30T11:15:30.123Z by bob"));
    }

    @Test
    void show_who_created_and_updated_each_version() {
        String text = text(McpResponseFormatter.formatVersionList("pattern", "1", "namespace", "finos",
                List.of("1.0.0", "1.1.0"), Map.of("1.0.0", STAMPS)));

        assertThat(text, containsString("- 1.0.0, Created: 2026-11-30T10:15:30.123Z by alice"));
        assertThat(text, containsString("- 1.1.0\n"));
    }

    @Test
    void show_who_created_each_revision_and_each_adr() {
        String revisions = text(McpResponseFormatter.formatRevisionList("ADR", 1, "finos", List.of(1, 2),
                Map.of("2", STAMPS)));
        String adrs = text(McpResponseFormatter.formatAdrList("finos",
                List.of(new McpResponseFormatter.AdrSummary(1, "Title", "proposed", STAMPS))));

        assertThat(revisions, containsString("- 1\n"));
        assertThat(revisions, containsString("- 2, Created: 2026-11-30T10:15:30.123Z by alice"));
        assertThat(adrs, containsString("Status: proposed, Created: 2026-11-30T10:15:30.123Z by alice"));
    }

    @Test
    void show_a_time_or_a_writer_that_is_missing_its_pair() {
        assertThat(McpResponseFormatter.stampText(new WriteStamps(null, "alice", "2026-11-30T11:15:30.123Z", null)),
                is(", Created: by alice, Updated: 2026-11-30T11:15:30.123Z"));
        assertThat(McpResponseFormatter.stampText(WriteStamps.NONE), is(""));
        assertThat(McpResponseFormatter.stampText(null), is(""));
    }
}
