package org.finos.calm.domain;

import jakarta.json.bind.Jsonb;
import jakarta.json.bind.JsonbBuilder;
import org.finos.calm.domain.namespaces.NamespaceResourceSummary;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.Date;
import java.util.Optional;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.nullValue;

class TestWriteStampsShould {

    @Test
    void be_null_when_no_field_is_set() {
        assertThat(WriteStamps.ofNullable(null, null, null, null), is(nullValue()));
        assertThat(WriteStamps.ofNullable(null, "alice", null, null), is(new WriteStamps(null, "alice", null, null)));
    }

    @Test
    void give_the_update_time_as_the_last_modified_time() {
        WriteStamps stamps = new WriteStamps("2026-11-30T10:15:30.123Z", "alice", "2026-11-30T11:15:30.123Z", "bob");

        assertThat(stamps.lastModified(), is(Optional.of(Date.from(Instant.parse("2026-11-30T11:15:30.123Z")))));
    }

    @Test
    void give_no_last_modified_time_when_the_update_time_is_missing_or_invalid() {
        assertThat(WriteStamps.NONE.lastModified(), is(Optional.empty()));
        assertThat(new WriteStamps(null, null, "yesterday", null).lastModified(), is(Optional.empty()));
    }

    @Test
    void put_the_stamps_of_a_version_entry_beside_the_version() throws Exception {
        try (Jsonb jsonb = JsonbBuilder.create()) {
            String json = jsonb.toJson(new VersionStamps("1.0.0", new WriteStamps(null, "alice", null, "bob")));

            assertThat(json, is("{\"createdBy\":\"alice\",\"updatedBy\":\"bob\",\"version\":\"1.0.0\"}"));
        }
    }

    @Test
    void put_the_stamps_of_a_summary_beside_its_fields_and_leave_them_out_when_absent() throws Exception {
        NamespaceResourceSummary stamped = new NamespaceResourceSummary("name", "d", 1, 1);
        stamped.setStamps(new WriteStamps("2026-11-30T10:15:30.123Z", "alice", null, null));
        try (Jsonb jsonb = JsonbBuilder.create()) {
            String json = jsonb.toJson(stamped);
            String old = jsonb.toJson(new NamespaceResourceSummary("name", "d", 1, 1));

            assertThat(json, containsString("\"createdBy\":\"alice\""));
            assertThat(json, containsString("\"creationDateTime\":\"2026-11-30T10:15:30.123Z\""));
            assertThat(json, not(containsString("stamps")));
            assertThat(old, not(containsString("createdBy")));
        }
    }

    @Test
    void leave_out_the_fields_that_are_not_set() throws Exception {
        try (Jsonb jsonb = JsonbBuilder.create()) {
            assertThat(jsonb.toJson(new WriteStamps(null, "alice", null, null)), is("{\"createdBy\":\"alice\"}"));
        }
    }
}
