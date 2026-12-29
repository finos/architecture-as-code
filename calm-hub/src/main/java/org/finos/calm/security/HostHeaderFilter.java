package org.finos.calm.security;

import io.netty.util.NetUtil;
import io.quarkus.vertx.http.runtime.filters.Filters;
import io.vertx.core.net.HostAndPort;
import io.vertx.ext.web.RoutingContext;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.net.MalformedURLException;
import java.net.URI;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Pattern;

import static org.finos.calm.resources.ResourceValidationConstants.STRICT_SANITIZATION_POLICY;

/**
 * When {@code calm.auth.enabled=false}, refuses a request unless its {@code Host} is {@code localhost}, an IP address,
 * the host of {@code calm.hub.base-url} or a name in {@code calm.hub.allowed-hosts}.
 *
 * <p>DNS rebinding lets a web page send requests to Hub under the page's own host name, and with authentication off
 * each caller has full access. A page cannot do that with {@code localhost} or an IP address.
 *
 * <p>This is a Vert.x filter, not a JAX-RS filter, so that it also covers {@code /mcp}, the UI and Swagger UI. The
 * similar check in Quarkus, {@code quarkus.http.host-validation}, starts by itself only when Hub listens on localhost,
 * and the container images listen on all addresses.
 *
 * <p>When {@code quarkus.http.proxy} takes the host from forwarded headers, Quarkus replaces the {@code Host} before this
 * filter. Without trusted proxies, a page can send those headers itself.
 */
@ApplicationScoped
public class HostHeaderFilter {

    private static final Logger LOG = LoggerFactory.getLogger(HostHeaderFilter.class);

    // Before the CORS (300) and authentication (200) filters of Quarkus.
    private static final int PRIORITY = 350;

    private static final Pattern HOST_NAME = Pattern.compile("[A-Za-z0-9._-]+");

    @ConfigProperty(name = "calm.auth.enabled", defaultValue = "false")
    boolean authEnabled;

    @ConfigProperty(name = "calm.hub.base-url", defaultValue = "http://localhost:8080")
    String baseUrl;

    @ConfigProperty(name = "calm.hub.allowed-hosts")
    Optional<List<String>> allowedHosts;

    @ConfigProperty(name = "quarkus.http.proxy.proxy-address-forwarding", defaultValue = "false")
    boolean proxyForwarding;

    @ConfigProperty(name = "quarkus.http.proxy.allow-forwarded", defaultValue = "false")
    boolean allowForwarded;

    @ConfigProperty(name = "quarkus.http.proxy.enable-forwarded-host", defaultValue = "false")
    boolean enableForwardedHost;

    @ConfigProperty(name = "quarkus.http.proxy.trusted-proxies")
    Optional<List<String>> trustedProxies;

    void register(@Observes Filters filters) {
        if (authEnabled) {
            return;
        }
        Set<String> names = new HashSet<>(Set.of("localhost"));
        hostOf(baseUrl).ifPresentOrElse(host -> names.add(lowerCase(host)),
                () -> LOG.warn("calm.hub.base-url [{}] has no host name to accept requests for", baseUrl));
        for (String entry : allowedHosts.orElse(List.of())) {
            String name = entry.trim();
            if (!HOST_NAME.matcher(name).matches()) {
                throw new IllegalStateException(
                        "calm.hub.allowed-hosts takes host names without a scheme, a port or a wildcard, but has: " + entry);
            }
            names.add(lowerCase(name));
        }
        if (proxyForwarding && (allowForwarded || enableForwardedHost) && trustedProxies.isEmpty()) {
            LOG.warn("Any caller can forward the host name that CALM Hub checks. Set quarkus.http.proxy.trusted-proxies");
        }
        filters.register(context -> check(context, names), PRIORITY);
    }

    private static void check(RoutingContext context, Set<String> names) {
        HostAndPort authority = context.request().authority();
        String host = authority == null ? "" : lowerCase(authority.host());
        if (names.contains(host) || NetUtil.isValidIpV4Address(host) || NetUtil.isValidIpV6Address(host)) {
            context.next();
            return;
        }
        LOG.warn("Refused a request for the host name [{}], which is not in calm.hub.allowed-hosts",
                STRICT_SANITIZATION_POLICY.sanitize(host));
        context.response().setStatusCode(403).putHeader("Content-Type", "text/plain")
                .end("This CALM Hub does not accept this host name. Add it to calm.hub.allowed-hosts.");
    }

    // Not URI.getHost(), which is null for a name with an underscore, such as a container name.
    private static Optional<String> hostOf(String url) {
        try {
            return Optional.of(URI.create(url.trim()).toURL().getHost()).filter(host -> !host.isEmpty());
        } catch (IllegalArgumentException | MalformedURLException e) {
            return Optional.empty();
        }
    }

    private static String lowerCase(String host) {
        return host.toLowerCase(Locale.ROOT);
    }
}
