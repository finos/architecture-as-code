package org.finos.calm.mcp.tools;

import io.quarkiverse.mcp.server.ToolResponse;
import io.quarkus.security.identity.SecurityIdentity;
import jakarta.enterprise.inject.Instance;
import org.finos.calm.domain.exception.NamespaceAlreadyExistsException;
import org.finos.calm.domain.namespaces.NamespaceInfo;
import org.finos.calm.security.UserAccessValidator;
import org.finos.calm.services.PersonalNamespaceService;
import org.finos.calm.store.NamespaceStore;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.BeforeEach;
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
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class TestNamespaceToolsShould {

    @Mock
    NamespaceStore namespaceStore;

    @Mock
    PersonalNamespaceService personalNamespaceService;

    @Mock
    Instance<UserAccessValidator> userAccessValidatorInstance;

    @Mock
    SecurityIdentity identity;

    @Mock
    Principal principal;

    @InjectMocks
    NamespaceTools namespaceTools;

    @BeforeEach
    void setup() {
        namespaceTools.mcpEnabled = true;
        namespaceTools.authEnabled = false;
    }

    private void readableNamespaces(Optional<Set<String>> readable) {
        UserAccessValidator validator = mock(UserAccessValidator.class);
        namespaceTools.authEnabled = true;
        when(userAccessValidatorInstance.isResolvable()).thenReturn(true);
        when(userAccessValidatorInstance.get()).thenReturn(validator);
        when(identity.getPrincipal()).thenReturn(principal);
        when(principal.getName()).thenReturn("bob");
        when(validator.getReadableNamespaces("bob")).thenReturn(readable);
    }

    private static String text(ToolResponse r) {
        return r.firstContent().asText().text();
    }

    // --- listNamespaces ---

    @Test
    void return_namespaces() {
        when(namespaceStore.getNamespaces())
                .thenReturn(List.of(
                        new NamespaceInfo("finos", "FINOS namespace"),
                        new NamespaceInfo("workshop", "Workshop namespace")
                ));

        String result = text(namespaceTools.listNamespaces());

        assertThat(result, containsString("finos"));
        assertThat(result, containsString("workshop"));
    }

    @Test
    void list_only_the_namespaces_the_caller_can_read() {
        readableNamespaces(Optional.of(Set.of("finos")));
        when(namespaceStore.getNamespaces())
                .thenReturn(List.of(
                        new NamespaceInfo("finos", "FINOS namespace"),
                        new NamespaceInfo("acme.private", "Private namespace")
                ));

        String result = text(namespaceTools.listNamespaces());

        assertThat(result, containsString("finos"));
        assertThat(result, not(containsString("acme.private")));
        assertThat(result, not(containsString("Private namespace")));
    }

    @Test
    void list_no_namespaces_to_a_caller_who_can_read_none() {
        readableNamespaces(Optional.of(Set.of()));
        when(namespaceStore.getNamespaces())
                .thenReturn(List.of(new NamespaceInfo("acme.private", "Private namespace")));

        String result = text(namespaceTools.listNamespaces());

        assertThat(result, containsString("No namespaces found"));
    }

    @Test
    void list_every_namespace_when_auth_is_disabled() {
        when(namespaceStore.getNamespaces())
                .thenReturn(List.of(new NamespaceInfo("acme.private", "Private namespace")));

        String result = text(namespaceTools.listNamespaces());

        assertThat(result, containsString("acme.private"));
        verifyNoInteractions(userAccessValidatorInstance);
    }

    @Test
    void list_every_namespace_when_the_caller_can_read_all() {
        readableNamespaces(Optional.empty());
        when(namespaceStore.getNamespaces())
                .thenReturn(List.of(new NamespaceInfo("acme.private", "Private namespace")));

        String result = text(namespaceTools.listNamespaces());

        assertThat(result, containsString("acme.private"));
    }

    @Test
    void return_no_namespaces_message() {
        when(namespaceStore.getNamespaces()).thenReturn(List.of());

        String result = text(namespaceTools.listNamespaces());

        assertThat(result, containsString("No namespaces found"));
    }

    @Test
    void return_namespace_without_description() {
        when(namespaceStore.getNamespaces())
                .thenReturn(List.of(new NamespaceInfo("test", null)));

        String result = text(namespaceTools.listNamespaces());

        assertThat(result, containsString("test"));
    }

    @Test
    void return_namespace_with_empty_description() {
        when(namespaceStore.getNamespaces())
                .thenReturn(List.of(new NamespaceInfo("test", "")));

        String result = text(namespaceTools.listNamespaces());

        assertThat(result, containsString("test"));
    }

    // --- createNamespace ---

    @Test
    void create_namespace_successfully() throws NamespaceAlreadyExistsException {
        String result = text(namespaceTools.createNamespace("test", "A test namespace"));

        assertThat(result, containsString("created successfully"));
    }

    @Test
    void reject_a_personal_namespace() throws NamespaceAlreadyExistsException {
        when(personalNamespaceService.isReserved("users.alice")).thenReturn(true);

        String result = text(namespaceTools.createNamespace("users.alice", "desc"));

        assertThat(result, containsString("/api/calm/me/namespace"));
        verify(namespaceStore, never()).createNamespace(any(), any());
    }

    @Test
    void create_namespace_with_null_description() throws NamespaceAlreadyExistsException {
        String result = text(namespaceTools.createNamespace("no-desc", null));

        assertThat(result, containsString("created successfully"));
    }

    @Test
    void return_error_when_namespace_exists() throws NamespaceAlreadyExistsException {
        org.mockito.Mockito.doThrow(new NamespaceAlreadyExistsException("duplicate"))
                .when(namespaceStore).createNamespace("existing", "desc");

        ToolResponse response = namespaceTools.createNamespace("existing", "desc");

        assertThat(response.isError(), is(true));
        assertThat(text(response), containsString("already exists"));
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"   ", "bad namespace", "bad/ns"})
    void reject_invalid_name_for_create_namespace(String name) {
        ToolResponse response = namespaceTools.createNamespace(name, "desc");

        assertThat(response.isError(), is(true));
        assertThat(text(response), startsWith("Error:"));
        verifyNoInteractions(namespaceStore);
    }

    // --- MCP disabled ---

    @Test
    void return_disabled_message_when_mcp_is_disabled() {
        namespaceTools.mcpEnabled = false;

        ToolResponse listNs = namespaceTools.listNamespaces();
        ToolResponse createNs = namespaceTools.createNamespace("test", "desc");

        assertThat(listNs.isError(), is(true));
        assertThat(text(listNs), containsString("disabled"));
        assertThat(createNs.isError(), is(true));
        assertThat(text(createNs), containsString("disabled"));
        verifyNoInteractions(namespaceStore);
    }
}
