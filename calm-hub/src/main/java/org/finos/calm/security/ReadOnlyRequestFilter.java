package org.finos.calm.security;

import jakarta.annotation.PostConstruct;
import jakarta.annotation.Priority;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.ws.rs.container.ContainerRequestContext;
import jakarta.ws.rs.container.ContainerRequestFilter;
import jakarta.ws.rs.container.PreMatching;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.ext.Provider;
import org.eclipse.microprofile.config.ConfigProvider;
import org.finos.calm.extensions.ExtensionPaths;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.net.URI;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * When {@code calm.readonly=true} this filter rejects any mutating HTTP method
 * (POST, PUT, DELETE, PATCH) on <em>every</em> path with {@code 405 Method Not
 * Allowed}.  Read-only methods (GET, HEAD, OPTIONS) are passed through unchanged.
 *
 * <p>The path is intentionally not checked.  Every mutating JAX-RS resource in
 * CALM Hub lives under {@code /calm/*} or {@code /api/calm/*}, so checking the
 * method alone is both sufficient today and future-proof: adding a new API
 * surface no longer requires a matching filter update (as was the case when
 * {@code /api/calm} was introduced alongside the original {@code /calm} prefix).
 *
 * <p>MCP ({@code /mcp}) is served by Vert.x routes, not JAX-RS, so this filter never sees it. The MCP tools refuse
 * writes themselves ({@code ReadOnlyHubGuard}).
 *
 * <p>The one exception is the extension proxy, {@code /api/calm/extensions/<id>/api/...}, and the form
 * and chat endpoints, which call the proxy. The proxy enforces read-only mode
 * itself, because a {@code readOnly} extension route (a search or a chat) changes nothing and must work on a
 * read-only Hub (ADR 0011).
 *
 * <p>This filter runs at priority 0 (before {@link AccessControlFilter} at
 * priority 1) so read-only violations are rejected before auth checks.
 *
 * <p>{@code @PreMatching} makes the filter run before JAX-RS resource matching.
 * Without it, {@code ContainerRequestFilter} runs after the router has tried to
 * locate a resource, so an unmatched mutating verb would return 404 before this
 * filter could see the request.  Pre-matching guarantees every inbound request
 * is intercepted and returns 405 in read-only mode regardless of whether a
 * backing resource method exists.
 */
@ApplicationScoped
@Provider
@PreMatching
@Priority(0)
public class ReadOnlyRequestFilter implements ContainerRequestFilter {

    private static final Logger LOG = LoggerFactory.getLogger(ReadOnlyRequestFilter.class);

    private static final Set<String> MUTATING_METHODS = Set.of("POST", "PUT", "DELETE", "PATCH");
    private static final String ALLOW_HEADER = "Allow";
    private static final String ALLOWED_METHODS = "GET, HEAD, OPTIONS";
    private static final Pattern EXTENSION_PROXY_PATH = Pattern.compile("^/?api/calm/extensions/[^/]+/(?:(api|forms)(/|$)|chat/[a-z][a-z0-9-]*$|wizards/[a-z][a-z0-9-]*/steps/[a-z][a-z0-9-]*$|proposals/check$)");

    // Resolved once at runtime startup via @PostConstruct (see init()).  We deliberately
    // avoid @ConfigProperty here: in native image, @ConfigProperty values on CDI beans
    // are captured during static initialisation at build time, which bakes in the build
    // default (false) and ignores CALM_READONLY at runtime.  Reading from ConfigProvider
    // in @PostConstruct happens in the runtime phase, after env vars are loaded.
    // Package-private so unit tests can override the resolved value.
    boolean readOnly;

    @PostConstruct
    void init() {
        readOnly = ConfigProvider.getConfig()
                .getOptionalValue("calm.readonly", Boolean.class)
                .orElse(false);
    }

    @Override
    public void filter(ContainerRequestContext requestContext) {
        if (!readOnly) {
            return;
        }

        String method = requestContext.getMethod();
        if (MUTATING_METHODS.contains(method)) {
            String path = requestContext.getUriInfo().getPath();
            if (isExtensionProxyPath(requestContext, path)) {
                // The proxy allows a non-GET method only on a readOnly route (ADR 0011).
                return;
            }
            LOG.warn("Read-only mode: rejected {} {}", method, path);
            requestContext.abortWith(
                    Response.status(Response.Status.METHOD_NOT_ALLOWED)
                            .header(ALLOW_HEADER, ALLOWED_METHODS)
                            .entity("This CALM Hub instance is read-only.")
                            .build());
        }
    }

    /**
     * Exempts only the extension proxy, and only a path in normal form, decoded and raw, so that a
     * dot segment cannot exempt a request that routing then sends to another resource.
     */
    private static boolean isExtensionProxyPath(ContainerRequestContext requestContext, String path) {
        if (path == null || !EXTENSION_PROXY_PATH.matcher(path).find()) {
            return false;
        }
        URI requestUri = requestContext.getUriInfo().getRequestUri();
        String rawPath = requestUri == null ? null : requestUri.getRawPath();
        return rawPath != null && !ExtensionPaths.hasForbiddenPart(path) && !ExtensionPaths.hasForbiddenPart(rawPath)
                && rawPath.contains("/api/calm/extensions/");
    }
}
