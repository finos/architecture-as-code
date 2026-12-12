package org.finos.calm.security;

import io.quarkus.security.identity.SecurityIdentity;
import org.finos.calm.store.util.SystemWrites;
import org.finos.calm.store.util.WriteStamp;
import org.junit.jupiter.api.Test;

import java.security.Principal;
import java.time.Instant;
import java.util.concurrent.atomic.AtomicReference;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.notNullValue;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class TestPrincipalWriteStamperShould {

    @Test
    void stamp_the_principal_of_the_caller_in_a_request() {
        SecurityIdentity identity = identityOf("alice");

        WriteStamp stamp = new PrincipalWriteStamper(identity, () -> true).stamp();

        assertThat(stamp.by(), is("alice"));
        assertThat(Instant.parse(stamp.dateTime()), notNullValue());
    }

    @Test
    void stamp_system_inside_system_writes_with_no_request() {
        AtomicReference<WriteStamp> stamp = new AtomicReference<>();
        PrincipalWriteStamper stamper = new PrincipalWriteStamper(null, () -> false);

        SystemWrites.run(() -> stamp.set(stamper.stamp()));

        assertThat(stamp.get().by(), is(WriteStamp.SYSTEM));
    }

    @Test
    void stamp_system_inside_system_writes_even_in_a_request() {
        AtomicReference<WriteStamp> stamp = new AtomicReference<>();
        PrincipalWriteStamper stamper = new PrincipalWriteStamper(identityOf("alice"), () -> true);

        SystemWrites.run(() -> stamp.set(stamper.stamp()));

        assertThat(stamp.get().by(), is(WriteStamp.SYSTEM));
    }

    @Test
    void refuse_a_write_outside_a_request_and_outside_system_writes() {
        PrincipalWriteStamper stamper = new PrincipalWriteStamper(identityOf("alice"), () -> false);

        assertThrows(IllegalStateException.class, stamper::stamp);
    }

    @Test
    void refuse_a_write_when_no_container_holds_a_request() {
        PrincipalWriteStamper stamper = new PrincipalWriteStamper(identityOf("alice"));

        assertThrows(IllegalStateException.class, stamper::stamp);
    }

    @Test
    void refuse_a_write_by_an_anonymous_caller() {
        SecurityIdentity anonymous = mock(SecurityIdentity.class);
        when(anonymous.isAnonymous()).thenReturn(true);

        assertThrows(IllegalStateException.class, new PrincipalWriteStamper(anonymous, () -> true)::stamp);
    }

    @Test
    void refuse_a_write_with_no_identity() {
        assertThrows(IllegalStateException.class, new PrincipalWriteStamper(null, () -> true)::stamp);
    }

    private static SecurityIdentity identityOf(String name) {
        SecurityIdentity identity = mock(SecurityIdentity.class);
        Principal principal = () -> name;
        when(identity.isAnonymous()).thenReturn(false);
        when(identity.getPrincipal()).thenReturn(principal);
        return identity;
    }
}
