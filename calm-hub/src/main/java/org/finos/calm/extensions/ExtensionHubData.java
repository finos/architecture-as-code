package org.finos.calm.extensions;

import io.quarkus.security.identity.SecurityIdentity;
import io.vertx.core.json.DecodeException;
import io.vertx.core.json.JsonObject;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import org.eclipse.microprofile.config.Config;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.ResourceType;
import org.finos.calm.domain.ResourceVersion;
import org.finos.calm.domain.Tags;
import org.finos.calm.domain.conventions.ConventionType;
import org.finos.calm.domain.conventions.ResolvedConventionDefault;
import org.finos.calm.domain.extensions.ExtensionManifest;
import org.finos.calm.resources.ResourceValidationConstants;
import org.finos.calm.security.CalmHubPermissionChecker;
import org.finos.calm.services.ConventionService;
import org.finos.calm.services.ResourceIdResolver;
import org.finos.calm.store.ArchitectureStore;
import org.finos.calm.store.InterfaceStore;
import org.finos.calm.store.PatternStore;
import org.finos.calm.store.ResourceMetadataStore;
import org.finos.calm.store.StandardStore;
import org.finos.calm.store.util.StampedFamily;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Matcher;

/**
 * Reads the {@code hubData} of a route and builds the body that Hub sends to the extension. Hub reads only what the
 * caller may read: the resource and the links in the namespace that it checked, and conventions in namespaces that
 * the caller can read. So an extension needs no account and no route back to Hub, and it can run outside the network
 * of the Hub, such as a service that FINOS hosts.
 */
@ApplicationScoped
public class ExtensionHubData {

    private static final Logger LOG = LoggerFactory.getLogger(ExtensionHubData.class);
    static final int MAX_DETAILED_ARCHITECTURES = 50;
    static final int MAX_EXTENDS = 8;
    /** The most items of one namespace value (patterns, standards or interfaces), over the namespace and its parents. */
    static final int MAX_NAMESPACE_ITEMS = 50;
    /** Room that the namespace lists leave for their keys and the {@code truncated} marker. */
    static final int LIST_RESERVE_BYTES = 256;
    private static final java.util.regex.Pattern VERSION =
            java.util.regex.Pattern.compile(ResourceValidationConstants.SNAPSHOT_VERSION_OR_SHA_REGEX);
    private static final java.util.regex.Pattern ARCHITECTURE_PATH =
            java.util.regex.Pattern.compile("^(?:/api)?/calm/namespaces/([^/]+)/architectures/([^/]+)/versions/([^/]+)$");
    private static final java.util.regex.Pattern CONVENTION_PATH =
            java.util.regex.Pattern.compile("^(?:/api)?/calm/namespaces/([^/]+)/conventions/([^/]+)/([^/]+)/versions/([^/]+)$");
    private static final String DEFAULT_BASE_URL = "http://localhost:8080";

    private final ArchitectureStore architectures;
    private final PatternStore patterns;
    private final ConventionService conventions;
    private final CalmHubPermissionChecker permissions;
    private final ResourceIdResolver resourceIdResolver;
    private final URI baseUrl;
    private final Map<String, Listing> listings;
    private final ResourceMetadataStore metadata;

    @Inject
    public ExtensionHubData(ArchitectureStore architectures, PatternStore patterns, StandardStore standards,
                            InterfaceStore interfaces, ResourceMetadataStore metadata, ConventionService conventions,
                            CalmHubPermissionChecker permissions, Config properties, ResourceIdResolver resourceIdResolver) {
        this(architectures, patterns, standards, interfaces, metadata, conventions, permissions, resourceIdResolver,
                properties.getOptionalValue("calm.hub.base-url", String.class).orElse(DEFAULT_BASE_URL));
    }

    ExtensionHubData(ArchitectureStore architectures, PatternStore patterns, StandardStore standards,
                     InterfaceStore interfaces, ResourceMetadataStore metadata, ConventionService conventions,
                     CalmHubPermissionChecker permissions, ResourceIdResolver resourceIdResolver, String baseUrl) {
        this.architectures = architectures;
        this.patterns = patterns;
        this.conventions = conventions;
        this.permissions = permissions;
        this.resourceIdResolver = resourceIdResolver;
        this.baseUrl = URI.create(baseUrl);
        this.metadata = metadata;
        this.listings = Map.of(
                ExtensionManifest.Route.PATTERNS, new Listing(StampedFamily.PATTERN,
                        ns -> patterns.getPatternsForNamespace(ns).stream()
                                .map(s -> new Item(s.getId(), s.getName(), s.getDescription(), s.getTags())).toList(),
                        patterns::getPatternVersions, patterns::getPatternForVersion),
                ExtensionManifest.Route.STANDARDS, new Listing(StampedFamily.STANDARD,
                        ns -> standards.getStandardsForNamespace(ns).stream()
                                .map(s -> new Item(s.getId(), s.getName(), s.getDescription(), s.getTags())).toList(),
                        standards::getStandardVersions, standards::getStandardForVersion),
                ExtensionManifest.Route.INTERFACES, new Listing(StampedFamily.INTERFACE,
                        ns -> interfaces.getInterfacesForNamespace(ns).stream()
                                .map(s -> new Item(s.getId(), s.getName(), s.getDescription(), s.getTags())).toList(),
                        interfaces::getInterfaceVersions, interfaces::getInterfaceForVersion));
    }

    /** A document of a namespace list, as its summary names it. */
    private record Item(String id, String name, String description, Tags tags) {}

    @FunctionalInterface
    private interface Read<T> {
        T apply(String namespace) throws Exception;
    }

    @FunctionalInterface
    private interface ReadVersions {
        List<String> apply(String namespace, ResourceId id) throws Exception;
    }

    @FunctionalInterface
    private interface ReadVersion {
        String apply(String namespace, ResourceId id, String version) throws Exception;
    }

    /** How Hub reads the documents of one type in a namespace. */
    private record Listing(StampedFamily family, Read<List<Item>> items, ReadVersions versions, ReadVersion version) {}

    /**
     * The body for a route with {@code hubData}. {@code parameters} come from the matched path, whose namespace Hub
     * checked for the read scope. The namespace lists stop before the body is larger than {@code maxBytes}.
     */
    public byte[] body(SecurityIdentity identity, ExtensionManifest.Route route, Map<String, String> parameters,
                       String rawQuery, int maxBytes) {
        String namespace = parameters.get("namespace");
        JsonObject body = new JsonObject().put("hubApi", 0);
        JsonObject document = null;
        if (route.hubData().contains(ExtensionManifest.Route.DOCUMENT)) {
            String version = queryValue(rawQuery, "version")
                    .orElseThrow(() -> new ExtensionProxyException(400, "This route needs the version of the resource"));
            if (!VERSION.matcher(version).matches()) {
                throw new ExtensionProxyException(400, "The version is not valid");
            }
            document = read(namespace, parameters.get("resourceType"), parameters.get("resourceId"), version)
                    .orElseThrow(() -> new ExtensionProxyException(404, "There is no such resource version"));
            body.put("document", document);
        }
        add(identity, route.hubData(), namespace, document, body, maxBytes);
        return body.encode().getBytes(StandardCharsets.UTF_8);
    }

    /**
     * Adds each value of {@code hubData} except {@code document} to {@code body}: the detailed architectures that
     * {@code document} links to (when there is a document), the conventions, and the patterns, standards and
     * interfaces of {@code namespace} and its parents. The caller can read {@code namespace}; Hub checks each other
     * namespace that it reads. The namespace lists share what is left of {@code maxBytes}, the most that {@code body}
     * may hold, in manifest order. {@code truncated} names each list that Hub cut at a limit.
     */
    void add(SecurityIdentity identity, List<String> hubData, String namespace, JsonObject document, JsonObject body,
             int maxBytes) {
        JsonObject linked = new JsonObject();
        if (document != null && hubData.contains(ExtensionManifest.Route.DETAILED_ARCHITECTURES)) {
            addDetailedArchitectures(document, namespace, linked);
        }
        JsonObject named = new JsonObject();
        for (String name : hubData) {
            ConventionType.fromName(name).ifPresent(type -> addConvention(identity, namespace, type, named, linked));
        }
        if (!named.isEmpty()) {
            body.put("conventions", named);
        }
        if (!linked.isEmpty()) {
            body.put("linked", linked);
        }
        int[] left = {maxBytes - body.encode().getBytes(StandardCharsets.UTF_8).length - LIST_RESERVE_BYTES};
        io.vertx.core.json.JsonArray truncated = new io.vertx.core.json.JsonArray();
        for (String name : hubData) {
            Listing listing = listings.get(name);
            if (listing != null) {
                io.vertx.core.json.JsonArray out = new io.vertx.core.json.JsonArray();
                if (latest(identity, namespace, listing, out, left)) {
                    truncated.add(name);
                }
                body.put(name, out);
            }
        }
        if (!truncated.isEmpty()) {
            body.put("truncated", truncated);
        }
    }

    /**
     * Adds the latest version that is not archived of each document of {@code namespace}, then of each parent that the
     * caller can read, to {@code out}, at most {@link #MAX_NAMESPACE_ITEMS} and within {@code left[0]} bytes, which it
     * lowers. Hub leaves out archived documents, as the lists do, and a document that is not there. A store failure
     * fails the call, so that the extension never takes a failed read for an empty list.
     *
     * @return true when Hub stopped at a limit with a visible document left out
     */
    private boolean latest(SecurityIdentity identity, String namespace, Listing listing,
                           io.vertx.core.json.JsonArray out, int[] left) {
        for (String ns = namespace; ns != null; ns = parent(ns)) {
            if (!ns.equals(namespace) && !permissions.canRead(identity, ns)) {
                continue;
            }
            List<Item> items;
            Set<String> archived;
            try {
                items = listing.items().apply(ns);
                archived = metadata.archivedDocumentIds(listing.family(), null, ns);
            } catch (RuntimeException e) {
                throw unreadable(listing, ns, e);
            } catch (Exception e) {
                // The namespace is not there.
                continue;
            }
            for (Item item : items) {
                if (item.id() == null || archived.contains(item.id())) {
                    continue;
                }
                if (out.size() >= MAX_NAMESPACE_ITEMS) {
                    return true;
                }
                Optional<JsonObject> entry = latest(ns, item, listing);
                if (entry.isEmpty()) {
                    continue;
                }
                int size = entry.get().encode().getBytes(StandardCharsets.UTF_8).length + 1;
                if (size > left[0]) {
                    return true;
                }
                left[0] -= size;
                out.add(entry.get());
            }
        }
        return false;
    }

    private Optional<JsonObject> latest(String namespace, Item item, Listing listing) {
        try {
            ResourceId id = resourceIdResolver.forSummary(item.id(), item.tags());
            List<String> versions = new ArrayList<>(listing.versions().apply(namespace, id));
            versions.removeAll(metadata.hiddenVersions(listing.family(), null, namespace, id));
            String version = ResourceVersion.latestRelease(versions);
            if (version == null) {
                return Optional.empty();
            }
            JsonObject entry = new JsonObject().put("namespace", namespace).put("id", item.id());
            if (item.name() != null) {
                entry.put("name", item.name());
            }
            if (item.description() != null) {
                entry.put("description", item.description());
            }
            return Optional.of(entry.put("version", version)
                    .put("document", new JsonObject(listing.version().apply(namespace, id, version))));
        } catch (DecodeException | ClassCastException e) {
            LOG.warn("A {} of namespace {} is not a JSON object", listing.family(), namespace);
            return Optional.empty();
        } catch (RuntimeException e) {
            throw unreadable(listing, namespace, e);
        } catch (Exception e) {
            // The document or the version was removed after the list was read.
            return Optional.empty();
        }
    }

    private static ExtensionProxyException unreadable(Listing listing, String namespace, RuntimeException e) {
        LOG.error("CALM Hub could not read the {} of namespace {} for an extension", listing.family(), namespace, e);
        return new ExtensionProxyException(503, "CALM Hub could not read the data for this extension. Try again later");
    }

    private static String parent(String namespace) {
        int dot = namespace.lastIndexOf('.');
        return dot < 0 ? null : namespace.substring(0, dot);
    }

    /** The document of an architecture or a pattern version, or empty when there is no such version. */
    Optional<JsonObject> read(String namespace, String resourceType, String id, String version) {
        try {
            ResourceId resolved = switch (resourceType) {
                case "architectures" -> resourceId(namespace, ResourceType.ARCHITECTURE, id);
                case "patterns" -> resourceId(namespace, ResourceType.PATTERN, id);
                default -> throw new ExtensionProxyException(400, "Hub sends the document of an architecture or a pattern only");
            };
            String text = switch (resourceType) {
                case "architectures" -> architectures.getArchitectureForVersion(namespace, resolved, version);
                case "patterns" -> patterns.getPatternForVersion(namespace, resolved, version);
                default -> throw new ExtensionProxyException(400, "Hub sends the document of an architecture or a pattern only");
            };
            return Optional.of(new JsonObject(text));
        } catch (ExtensionProxyException e) {
            throw e;
        } catch (DecodeException | ClassCastException e) {
            LOG.warn("The {} {}/{} version {} is not a JSON object", resourceType, namespace, id, version);
            return Optional.empty();
        } catch (Exception e) {
            // Not found: no namespace, no resource, no version or no custom id.
            return Optional.empty();
        }
    }

    /** A storage id, or a custom id of the name-based API resolved through the mapping store. */
    private ResourceId resourceId(String namespace, ResourceType type, String id) throws Exception {
        return id.matches("[1-9]\\d{0,8}")
                ? resourceIdResolver.forStorage(id, null, null)
                : resourceIdResolver.forName(namespace, type, id, null, null);
    }

    /** The detailed architectures that the nodes link to, on this Hub and in the same namespace, keyed by the link. */
    private void addDetailedArchitectures(JsonObject document, String namespace, JsonObject linked) {
        var nodes = document.getValue("nodes") instanceof io.vertx.core.json.JsonArray array ? array : null;
        if (nodes == null) {
            return;
        }
        int count = 0;
        for (Object item : nodes) {
            if (count >= MAX_DETAILED_ARCHITECTURES) {
                break;
            }
            if (!(item instanceof JsonObject node) || !(node.getValue("details") instanceof JsonObject details)
                    || !(details.getValue("detailed-architecture") instanceof String link) || linked.containsKey(link)) {
                continue;
            }
            Optional<Matcher> match = hubPath(link).map(ARCHITECTURE_PATH::matcher).filter(Matcher::matches);
            // The caller's read scope covers this namespace only.
            if (match.isEmpty() || !namespace.equals(decode(match.get().group(1)))) {
                continue;
            }
            Matcher m = match.get();
            count++;
            read(namespace, "architectures", decode(m.group(2)), decode(m.group(3))).ifPresent(child -> linked.put(link, child));
        }
    }

    private void addConvention(SecurityIdentity identity, String namespace, ConventionType type, JsonObject named,
                               JsonObject linked) {
        Optional<ResolvedConventionDefault> found;
        try {
            found = conventions.resolveDefault(namespace, type);
        } catch (Exception e) {
            return;
        }
        if (found.isEmpty()) {
            return;
        }
        ResolvedConventionDefault resolved = found.get();
        JsonObject convention = new JsonObject(resolved.convention().toString());
        named.put(type.getName(), new JsonObject()
                .put("namespace", resolved.namespace())
                .put("conventionId", resolved.conventionId())
                .put("version", resolved.version())
                .put("inherited", resolved.inherited())
                .put("convention", convention));
        // Each convention on this Hub that the default extends, so the extension resolves the chain with no request.
        Set<String> seen = new HashSet<>();
        Object next = convention.getValue("extends");
        while (next instanceof String link && seen.size() < MAX_EXTENDS && seen.add(link)) {
            Optional<Matcher> match = hubPath(link).map(CONVENTION_PATH::matcher).filter(Matcher::matches);
            if (match.isEmpty() || !type.getName().equals(decode(match.get().group(2)))) {
                return;
            }
            Matcher m = match.get();
            String ns = decode(m.group(1));
            if (!permissions.canRead(identity, ns)) {
                return;
            }
            JsonObject parent;
            try {
                parent = new JsonObject(conventions.getConventionForVersion(ns, type,
                        resourceIdResolver.forStorage(decode(m.group(3)), null, null), decode(m.group(4))));
            } catch (Exception e) {
                return;
            }
            linked.put(link, parent);
            next = parent.getValue("extends");
        }
    }

    /** The path of a link to this Hub: a path, or an absolute URL with the scheme, host and port of calm.hub.base-url. */
    Optional<String> hubPath(String link) {
        try {
            URI uri = URI.create(link);
            if (uri.getScheme() == null && uri.getHost() == null) {
                return Optional.ofNullable(uri.getRawPath()).filter(path -> path.startsWith("/"));
            }
            boolean sameHub = baseUrl.getScheme().equalsIgnoreCase(uri.getScheme())
                    && baseUrl.getHost().equalsIgnoreCase(uri.getHost()) && port(baseUrl) == port(uri);
            return sameHub ? Optional.ofNullable(uri.getRawPath()) : Optional.empty();
        } catch (IllegalArgumentException | NullPointerException e) {
            return Optional.empty();
        }
    }

    private static int port(URI uri) {
        return uri.getPort() >= 0 ? uri.getPort() : "https".equalsIgnoreCase(uri.getScheme()) ? 443 : 80;
    }

    private static String decode(String segment) {
        return URLDecoder.decode(segment, StandardCharsets.UTF_8);
    }

    static Optional<String> queryValue(String rawQuery, String name) {
        if (rawQuery == null || rawQuery.isEmpty()) {
            return Optional.empty();
        }
        try {
            for (String pair : rawQuery.split("&")) {
                int equals = pair.indexOf('=');
                String key = decode(equals < 0 ? pair : pair.substring(0, equals));
                if (key.equals(name) && equals >= 0) {
                    return Optional.of(decode(pair.substring(equals + 1)));
                }
            }
        } catch (IllegalArgumentException e) {
            throw new ExtensionProxyException(400, "The query has an escape that is not valid");
        }
        return Optional.empty();
    }
}
