package org.finos.calm.mcp.tools;

import io.quarkiverse.mcp.server.ToolResponse;
import io.quarkus.security.identity.SecurityIdentity;
import jakarta.enterprise.inject.Instance;
import org.finos.calm.domain.Domain;
import org.finos.calm.domain.exception.DomainAlreadyExistsException;
import org.finos.calm.security.UserAccessValidator;
import org.finos.calm.store.DomainStore;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.security.Principal;
import java.util.List;
import java.util.Optional;
import java.util.Set;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.startsWith;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class TestDomainToolsShould {

    @Mock
    DomainStore domainStore;

    @Mock
    Instance<UserAccessValidator> userAccessValidatorInstance;

    @Mock
    SecurityIdentity identity;

    @Mock
    Principal principal;

    @InjectMocks
    DomainTools domainTools;

    @BeforeEach
    void setup() {
        domainTools.mcpEnabled = true;
        domainTools.authEnabled = false;
    }

    private void readableDomains(Optional<Set<String>> readable) {
        UserAccessValidator validator = mock(UserAccessValidator.class);
        domainTools.authEnabled = true;
        when(userAccessValidatorInstance.isResolvable()).thenReturn(true);
        when(userAccessValidatorInstance.get()).thenReturn(validator);
        when(identity.getPrincipal()).thenReturn(principal);
        when(principal.getName()).thenReturn("bob");
        when(validator.getReadableDomains("bob")).thenReturn(readable);
    }

    private static String text(ToolResponse r) {
        return r.firstContent().asText().text();
    }

    // --- listDomains ---

    @Test
    void return_domains() {
        when(domainStore.getDomains()).thenReturn(List.of("api-threats", "cloud-security"));

        String result = text(domainTools.listDomains());

        assertThat(result, containsString("api-threats"));
        assertThat(result, containsString("cloud-security"));
    }

    @Test
    void list_only_the_domains_the_caller_can_read() {
        readableDomains(Optional.of(Set.of("api-threats")));
        when(domainStore.getDomains()).thenReturn(List.of("api-threats", "cloud-security"));

        String result = text(domainTools.listDomains());

        assertThat(result, containsString("api-threats"));
        assertThat(result, not(containsString("cloud-security")));
    }

    @Test
    void list_no_domains_to_a_caller_who_can_read_none() {
        readableDomains(Optional.of(Set.of()));
        when(domainStore.getDomains()).thenReturn(List.of("cloud-security"));

        assertThat(text(domainTools.listDomains()), containsString("No domains found"));
    }

    @Test
    void list_every_domain_to_a_caller_who_can_read_all() {
        readableDomains(Optional.empty());
        when(domainStore.getDomains()).thenReturn(List.of("cloud-security"));

        assertThat(text(domainTools.listDomains()), containsString("cloud-security"));
    }

    @Test
    void return_no_domains_message() {
        when(domainStore.getDomains()).thenReturn(List.of());

        String result = text(domainTools.listDomains());

        assertThat(result, containsString("No domains found"));
    }

    // --- createDomain ---

    @Test
    void create_domain_successfully() throws DomainAlreadyExistsException {
        when(domainStore.createDomain("security")).thenReturn(new Domain("security"));

        ToolResponse response = domainTools.createDomain("security");

        assertThat(response.isError(), is(false));
        assertThat(text(response), containsString("created successfully"));
        assertThat(text(response), containsString("security"));
    }

    @Test
    void return_error_when_domain_exists() throws DomainAlreadyExistsException {
        when(domainStore.createDomain("existing"))
                .thenThrow(new DomainAlreadyExistsException("existing"));

        ToolResponse response = domainTools.createDomain("existing");

        assertThat(response.isError(), is(true));
        assertThat(text(response), containsString("already exists"));
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"   ", "bad domain", "bad.domain"})
    void reject_invalid_name_for_create_domain(String name) {
        ToolResponse response = domainTools.createDomain(name);

        assertThat(response.isError(), is(true));
        assertThat(text(response), startsWith("Error:"));
        verifyNoInteractions(domainStore);
    }

    // --- MCP disabled ---

    @Test
    void return_disabled_message_when_mcp_is_disabled() {
        domainTools.mcpEnabled = false;

        ToolResponse listDomains = domainTools.listDomains();
        ToolResponse createDomain = domainTools.createDomain("security");

        assertThat(listDomains.isError(), is(true));
        assertThat(text(listDomains), containsString("disabled"));
        assertThat(createDomain.isError(), is(true));
        assertThat(text(createDomain), containsString("disabled"));
        verifyNoInteractions(domainStore);
    }
}
