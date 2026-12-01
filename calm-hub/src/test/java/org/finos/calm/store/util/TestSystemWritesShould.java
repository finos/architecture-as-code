package org.finos.calm.store.util;

import org.junit.jupiter.api.Test;

import java.util.concurrent.atomic.AtomicBoolean;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.is;
import static org.junit.jupiter.api.Assertions.assertThrows;

class TestSystemWritesShould {

    @Test
    void be_inactive_outside_run() {
        assertThat(SystemWrites.active(), is(false));
    }

    @Test
    void be_active_inside_run_and_inactive_after() {
        AtomicBoolean inside = new AtomicBoolean();

        SystemWrites.run(() -> inside.set(SystemWrites.active()));

        assertThat(inside.get(), is(true));
        assertThat(SystemWrites.active(), is(false));
    }

    @Test
    void stay_active_after_a_nested_run_ends() {
        AtomicBoolean afterNested = new AtomicBoolean();

        SystemWrites.run(() -> {
            SystemWrites.run(() -> { });
            afterNested.set(SystemWrites.active());
        });

        assertThat(afterNested.get(), is(true));
        assertThat(SystemWrites.active(), is(false));
    }

    @Test
    void become_inactive_when_the_work_throws() {
        assertThrows(IllegalStateException.class, () -> SystemWrites.run(() -> {
            throw new IllegalStateException("boom");
        }));

        assertThat(SystemWrites.active(), is(false));
    }
}
