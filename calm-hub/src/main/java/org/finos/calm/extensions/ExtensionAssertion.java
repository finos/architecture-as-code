package org.finos.calm.extensions;

import java.util.List;

/**
 * The request-bound claims of one identity assertion (ADR 0010). Hub adds {@code iss}, {@code iat}
 * and {@code exp} when it signs, and {@code bdh} when there is a body. {@code ns} is null unless Hub
 * checked the namespace: when the route scope is {@code read}, {@code write} or {@code admin}.
 * {@code dom} is null unless Hub checked the domain: when the scope is a {@code domain_*} scope.
 * {@code perm} is null unless the route asks for {@code callerPermissions}.
 */
public record ExtensionAssertion(
        String sub,
        String aud,
        String jti,
        String auth,
        int hubApi,
        String route,
        String scope,
        String ns,
        String dom,
        String htm,
        String htp,
        CallerPermissions perm
) {

    public ExtensionAssertion(String sub, String aud, String jti, String auth, int hubApi, String route, String scope,
                              String ns, String dom, String htm, String htp) {
        this(sub, aud, jti, auth, hubApi, route, scope, ns, dom, htm, htp, null);
    }

    /** The actions, in the order read, write, admin, that the caller has on the namespace of the path. */
    public record CallerPermissions(String namespace, List<String> actions) {}
}
