package org.finos.calm.security;

import io.quarkus.test.junit.QuarkusTest;
import jakarta.ws.rs.container.ContainerRequestContext;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.UriInfo;
import org.finos.calm.extensions.ExtensionPaths;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.MockitoAnnotations;

import java.net.URI;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.*;

@QuarkusTest
public class TestReadOnlyRequestFilterShould {

    @Mock
    ContainerRequestContext requestContext;

    @Mock
    UriInfo uriInfo;

    private ReadOnlyRequestFilter filter;

    @BeforeEach
    void setup() {
        MockitoAnnotations.openMocks(this);
        filter = new ReadOnlyRequestFilter();
        when(requestContext.getUriInfo()).thenReturn(uriInfo);
        when(uriInfo.getPath()).thenReturn("calm/namespaces");
    }

    @ParameterizedTest
    @ValueSource(strings = {"POST", "PUT", "DELETE", "PATCH"})
    void reject_mutating_methods_on_calm_path_when_readonly(String method) {
        filter.readOnly = true;
        when(requestContext.getMethod()).thenReturn(method);

        filter.filter(requestContext);

        ArgumentCaptor<Response> captor = ArgumentCaptor.forClass(Response.class);
        verify(requestContext).abortWith(captor.capture());
        assertEquals(405, captor.getValue().getStatus());
        assertEquals("GET, HEAD, OPTIONS", captor.getValue().getHeaderString("Allow"));
    }

    @ParameterizedTest
    @ValueSource(strings = {"POST", "PUT", "DELETE", "PATCH"})
    void reject_mutating_methods_on_calm_path_with_leading_slash_when_readonly(String method) {
        // Covers runtimes/proxies that may include a leading slash
        filter.readOnly = true;
        when(requestContext.getMethod()).thenReturn(method);
        when(uriInfo.getPath()).thenReturn("/calm/namespaces");

        filter.filter(requestContext);

        ArgumentCaptor<Response> captor = ArgumentCaptor.forClass(Response.class);
        verify(requestContext).abortWith(captor.capture());
        assertEquals(405, captor.getValue().getStatus());
    }

    @ParameterizedTest
    @ValueSource(strings = {"GET", "HEAD", "OPTIONS"})
    void allow_read_methods_when_readonly(String method) {
        filter.readOnly = true;
        when(requestContext.getMethod()).thenReturn(method);

        filter.filter(requestContext);

        verify(requestContext, never()).abortWith(any());
    }

    @ParameterizedTest
    @ValueSource(strings = {"POST", "PUT", "DELETE", "PATCH"})
    void allow_mutating_methods_when_not_readonly(String method) {
        filter.readOnly = false;
        when(requestContext.getMethod()).thenReturn(method);

        filter.filter(requestContext);

        verify(requestContext, never()).abortWith(any());
    }

    @ParameterizedTest
    @ValueSource(strings = {"POST", "PUT", "DELETE", "PATCH"})
    void reject_mutating_methods_on_non_calm_paths_when_readonly(String method) {
        // Filter now guards all paths, not just /calm and /api/calm.
        // A mutation anywhere (e.g. /q/health, /mcp) must be blocked.
        filter.readOnly = true;
        when(requestContext.getMethod()).thenReturn(method);
        when(uriInfo.getPath()).thenReturn("q/health");

        filter.filter(requestContext);

        ArgumentCaptor<Response> captor = ArgumentCaptor.forClass(Response.class);
        verify(requestContext).abortWith(captor.capture());
        assertEquals(405, captor.getValue().getStatus());
        assertEquals("GET, HEAD, OPTIONS", captor.getValue().getHeaderString("Allow"));
    }

    @ParameterizedTest
    @ValueSource(strings = {"POST", "PUT", "DELETE", "PATCH"})
    void reject_mutating_methods_on_non_calm_paths_with_leading_slash_when_readonly(String method) {
        filter.readOnly = true;
        when(requestContext.getMethod()).thenReturn(method);
        when(uriInfo.getPath()).thenReturn("/q/health");

        filter.filter(requestContext);

        ArgumentCaptor<Response> captor = ArgumentCaptor.forClass(Response.class);
        verify(requestContext).abortWith(captor.capture());
        assertEquals(405, captor.getValue().getStatus());
    }

    @ParameterizedTest
    @ValueSource(strings = {"POST", "PUT", "DELETE", "PATCH"})
    void reject_mutating_methods_on_api_calm_path_when_readonly(String method) {
        filter.readOnly = true;
        when(requestContext.getMethod()).thenReturn(method);
        when(uriInfo.getPath()).thenReturn("api/calm/namespaces");

        filter.filter(requestContext);

        ArgumentCaptor<Response> captor = ArgumentCaptor.forClass(Response.class);
        verify(requestContext).abortWith(captor.capture());
        assertEquals(405, captor.getValue().getStatus());
        assertEquals("GET, HEAD, OPTIONS", captor.getValue().getHeaderString("Allow"));
    }

    @ParameterizedTest
    @ValueSource(strings = {"POST", "PUT", "DELETE", "PATCH"})
    void reject_mutating_methods_on_api_calm_path_with_leading_slash_when_readonly(String method) {
        filter.readOnly = true;
        when(requestContext.getMethod()).thenReturn(method);
        when(uriInfo.getPath()).thenReturn("/api/calm/namespaces");

        filter.filter(requestContext);

        ArgumentCaptor<Response> captor = ArgumentCaptor.forClass(Response.class);
        verify(requestContext).abortWith(captor.capture());
        assertEquals(405, captor.getValue().getStatus());
    }

    @ParameterizedTest
    @ValueSource(strings = {"GET", "HEAD", "OPTIONS"})
    void allow_read_methods_on_api_calm_path_when_readonly(String method) {
        filter.readOnly = true;
        when(requestContext.getMethod()).thenReturn(method);

        filter.filter(requestContext);

        verify(requestContext, never()).abortWith(any());
    }

    @ParameterizedTest
    @ValueSource(strings = {"/api/calm/extensions/team-services/api/search", "api/calm/extensions/team-services/api/x/y",
            "/api/calm/extensions/team-services/api", "/api/calm/extensions/team-services/chat/assistant",
            "/api/calm/extensions/team-services/wizards/onboard/steps/owner",
            "/api/calm/extensions/team-services/proposals/check"})
    void leave_the_extension_proxy_to_enforce_read_only_mode(String path) {
        filter.readOnly = true;
        when(requestContext.getMethod()).thenReturn("POST");
        when(uriInfo.getPath()).thenReturn(path);
        when(uriInfo.getRequestUri()).thenReturn(URI.create("http://hub/" + path.replaceFirst("^/", "")));

        filter.filter(requestContext);

        verify(requestContext, never()).abortWith(any());
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "/api/calm/extensions/api/namespaces",
            "/api/calm/extensions/a/b/api/x",
            "/api/calm/extensions/x/api/../../../namespaces",
            "/api/calm/extensions/x/api/%2e%2e/namespaces",
            "/api/calm/extensions/x/api//namespaces",
            "/api/calm/extensionsx/x/api/y",
            "/api/calm/extensions/x/apix",
            "/api/calm/namespaces/api/calm/extensions/x/api/y",
            "/api/calm/extensions/x/chat",
            "/api/calm/extensions/x/chat/",
            "/api/calm/extensions/x/chat/.",
            "/api/calm/extensions/x/chat/a/b",
            "/api/calm/extensions/x/chat/../../namespaces",
            "/api/calm/extensions/x/chatx/a",
            "/api/calm/extensions/x/wizards/onboard",
            "/api/calm/extensions/x/wizards/onboard/steps",
            "/api/calm/extensions/x/wizards/onboard/steps/a/b",
            "/api/calm/extensions/x/wizards/onboard/steps/../../../../namespaces",
            "/api/calm/extensions/x/proposals/save",
            "/api/calm/extensions/x/proposals/check/x"
    })
    void reject_a_write_that_only_looks_like_the_extension_proxy(String path) {
        filter.readOnly = true;
        when(requestContext.getMethod()).thenReturn("POST");
        when(uriInfo.getPath()).thenReturn(path);
        when(uriInfo.getRequestUri()).thenReturn(URI.create("http://hub" + path));

        filter.filter(requestContext);

        verify(requestContext).abortWith(any());
    }

    @ParameterizedTest
    @ValueSource(strings = {"team%2Fservice", "team%2fservice", "team%252Fservice", "team%40x", "team@x", "team%5Cx",
            "team;v=1", "team%EF%BC%8Fservice"})
    void reject_a_write_whose_path_the_extension_proxy_refuses(String parameter) {
        filter.readOnly = true;
        String path = "/api/calm/extensions/team-services/api/services/" + parameter;
        when(requestContext.getMethod()).thenReturn("POST");
        when(uriInfo.getPath()).thenReturn(path);
        when(uriInfo.getRequestUri()).thenReturn(URI.create("http://hub" + path));

        filter.filter(requestContext);

        assertTrue(ExtensionPaths.hasForbiddenPart(path));
        verify(requestContext).abortWith(any());
    }
}
