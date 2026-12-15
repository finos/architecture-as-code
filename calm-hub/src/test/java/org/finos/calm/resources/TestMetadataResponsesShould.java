package org.finos.calm.resources;

import jakarta.ws.rs.core.Response;
import org.finos.calm.domain.WriteStamps;
import org.finos.calm.domain.exception.InvalidMetadataPatchException;
import org.finos.calm.domain.exception.MetadataConflictException;
import org.finos.calm.domain.metadata.ArchiveStatus;
import org.finos.calm.domain.metadata.ItemMetadata;
import org.finos.calm.domain.metadata.MetadataPatch;
import org.finos.calm.domain.metadata.MetadataState;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.not;
import static org.junit.jupiter.api.Assertions.assertThrows;

class TestMetadataResponsesShould {

    private static void refused(String body, String message) {
        InvalidMetadataPatchException e = assertThrows(InvalidMetadataPatchException.class, () -> MetadataResponses.parse(body));
        assertThat(e.getMessage(), containsString(message));
    }

    @Test
    void parse_a_merge_patch_and_keep_a_null_apart_from_a_missing_key() {
        MetadataPatch patch = MetadataResponses.parse("{\"status\":null,\"user\":{\"a\":{\"b\":null},\"n\":1.5}}");

        assertThat(patch.statusPresent(), is(true));
        assertThat(patch.userPresent(), is(true));
        assertThat(patch.mergeUser(Map.of("a", Map.of("b", 2, "c", 3))), is(Map.of("a", Map.of("c", 3), "n", 1.5)));
    }

    @Test
    void refuse_a_body_that_is_missing_blank_not_json_too_large_or_not_an_object() {
        refused(null, "JSON object");
        refused("  ", "JSON object");
        refused("{", "not valid JSON");
        refused("[]", "JSON object");
        refused("x".repeat(70 * 1024), "size limit");
    }

    @Test
    void never_repeat_the_body_in_the_message() {
        InvalidMetadataPatchException e = assertThrows(InvalidMetadataPatchException.class,
                () -> MetadataResponses.parse("{\"<script>alert(1)</script>\":1}"));

        assertThat(e.getMessage(), not(containsString("script")));
    }

    @Test
    void answer_404_when_the_patch_finds_no_item() {
        Response response = MetadataResponses.patch("{}", patch -> false, () -> Response.ok().build());

        assertThat(response.getStatus(), is(404));
    }

    @Test
    void return_the_current_metadata_after_a_patch() {
        Response response = MetadataResponses.patch("{}", patch -> true, () -> Response.ok("current").build());

        assertThat(response.getEntity(), is("current"));
    }

    @Test
    void answer_404_for_metadata_that_is_not_found() {
        assertThat(MetadataResponses.metadata(null, WriteStamps.NONE).getStatus(), is(404));
    }

    @Test
    void build_the_body_from_the_stamps_and_the_archive_fields_and_leave_out_what_is_missing() {
        ItemMetadata archived = new ItemMetadata(ArchiveStatus.ARCHIVED, Map.of("owner", "team"),
                "2026-12-01T10:00:00.000Z", "carol", ItemMetadata.VIA_DOCUMENT);

        Map<String, Object> body = MetadataResponses.body(archived,
                new WriteStamps("2026-11-01T10:00:00.000Z", "alice", null, null));

        assertThat(body.get("status"), is("ARCHIVED"));
        assertThat(body.get("user"), is(Map.of("owner", "team")));
        assertThat(body.get("calm"), is(Map.of("creationDateTime", "2026-11-01T10:00:00.000Z", "createdBy", "alice",
                "archivedDateTime", "2026-12-01T10:00:00.000Z", "archivedBy", "carol", "archivedVia", "document")));
        assertThat(MetadataResponses.body(ItemMetadata.ofDocument(MetadataState.EMPTY), WriteStamps.NONE).get("calm"),
                is(Map.of()));
    }

    @Test
    void name_the_extension_whose_proposal_set_the_content_of_a_version() {
        MetadataState version = new MetadataState(ArchiveStatus.ACTIVE, Map.of(), null, null,
                Map.of("extension", "importer", "targetChanged", false));

        Map<String, Object> body = MetadataResponses.body(ItemMetadata.ofVersion(version, MetadataState.EMPTY), WriteStamps.NONE);

        assertThat(body.get("calm"), is(Map.of("proposal", Map.of("extension", "importer", "targetChanged", false))));
    }

    @Test
    void map_a_refused_patch_to_400_and_a_lost_race_to_409() {
        Response refused = new InvalidMetadataPatchExceptionMapper().toResponse(new InvalidMetadataPatchException("no"));
        Response conflict = new MetadataConflictExceptionMapper().toResponse(new MetadataConflictException(5));

        assertThat(refused.getStatus(), is(400));
        assertThat(refused.getEntity(), is("no"));
        assertThat(conflict.getStatus(), is(409));
    }
}
