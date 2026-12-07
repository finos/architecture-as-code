package org.finos.calm.services;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import org.finos.calm.domain.metadata.CurrentVersions;
import org.finos.calm.domain.GitHubResourceId;
import org.finos.calm.domain.NumericResourceId;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.ResourceMapping;
import org.finos.calm.domain.ResourceType;
import org.finos.calm.domain.ResourceVersion;
import org.finos.calm.domain.Semver;
import org.finos.calm.domain.exception.AmbiguousResourceIdException;
import org.finos.calm.domain.exception.ArchitectureNotFoundException;
import org.finos.calm.domain.exception.NamespaceNotFoundException;
import org.finos.calm.domain.exception.TimelineNotFoundException;
import org.finos.calm.domain.exception.TimelineVersionNotFoundException;
import org.finos.calm.domain.timeline.NamespaceTimelineSummary;
import org.finos.calm.domain.timeline.Timeline;
import org.finos.calm.store.ArchitectureStore;
import org.finos.calm.store.ResourceMappingStore;
import org.finos.calm.store.ResourceMetadataStore;
import org.finos.calm.store.TimelineStore;
import org.finos.calm.store.util.SemanticVersionOrder;
import org.finos.calm.store.util.StampedFamily;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.Set;
import java.util.ArrayList;
import java.util.List;

/**
 * Builds a CALM timeline document for an architecture.
 *
 * <p>If a stored (explicit) timeline in the same namespace references this architecture — i.e.
 * one of its moments' {@code detailed-architecture} points at a version of this architecture —
 * that timeline is returned in preference. Otherwise the service returns the <em>implied</em>
 * projection of the architecture's version history (issue #2289).</p>
 *
 * <h2>Ordering rule</h2>
 * Architecture versions are projected into moments ordered as follows:
 * <ol>
 *   <li>Versions that parse as valid semver are sorted ascending by semver first, with a
 *       snapshot immediately before its release.</li>
 *   <li>Versions that are not valid semver keep their original storage order and are
 *       appended after the semver-ordered versions.</li>
 * </ol>
 * {@code current-moment} is the last non-snapshot moment in that order, falling back to the
 * last moment overall only if every version is a snapshot.
 */
@ApplicationScoped
public class ArchitectureTimelineService {

    public static final String TIMELINE_SCHEMA = "https://calm.finos.org/release/1.3/meta/calm-timeline.json";

    private final ArchitectureStore architectureStore;
    private final TimelineStore timelineStore;
    private final ResourceMappingStore mappingStore;
    private final ResourceIdResolver resourceIdResolver;
    private final ResourceMetadataStore resourceMetadata;
    private final ObjectMapper objectMapper = new ObjectMapper();
    private final Logger logger = LoggerFactory.getLogger(ArchitectureTimelineService.class);

    @Inject
    public ArchitectureTimelineService(ArchitectureStore architectureStore,
                                       TimelineStore timelineStore,
                                       ResourceMappingStore mappingStore,
                                       ResourceIdResolver resourceIdResolver,
                                       ResourceMetadataStore resourceMetadata) {
        this.architectureStore = architectureStore;
        this.timelineStore = timelineStore;
        this.mappingStore = mappingStore;
        this.resourceIdResolver = resourceIdResolver;
        this.resourceMetadata = resourceMetadata;
    }

    /**
     * Returns a CALM timeline document for the given architecture as a JSON string.
     *
     * @param namespace      the namespace the architecture belongs to
     * @param architectureId the id of the architecture
     * @return a JSON document conforming to the CALM timeline schema
     */
    public String getTimelineForArchitecture(String namespace, int architectureId)
            throws NamespaceNotFoundException, ArchitectureNotFoundException, JsonProcessingException {
        return getTimelineForArchitecture(namespace, new NumericResourceId(architectureId));
    }

    /**
     * Resolves the timeline from the id the REST route resolved, so GitHub stems reach the store
     * unchanged instead of being converted to a numeric zero.
     */
    public String getTimelineForArchitecture(String namespace, ResourceId architectureId)
            throws NamespaceNotFoundException, ArchitectureNotFoundException, JsonProcessingException {
        return getTimelineForArchitecture(namespace, architectureId, true);
    }

    /**
     * As {@link #getTimelineForArchitecture(String, ResourceId)}. Unless {@code includeArchived}, an archived timeline
     * is not the timeline of the architecture, and archived versions are passed over as {@link CurrentVersions} says:
     * the versions of an implied timeline, and the version of a stored timeline that is used (#2856).
     */
    public String getTimelineForArchitecture(String namespace, ResourceId architectureId, boolean includeArchived)
            throws NamespaceNotFoundException, ArchitectureNotFoundException, JsonProcessingException {

        String explicit = findExplicitTimeline(namespace, architectureId, includeArchived);
        if (explicit != null) {
            logger.debug("Returning explicit timeline for architecture {} in namespace '{}'",
                    idText(architectureId), namespace);
            return explicit;
        }
        return buildImpliedTimeline(namespace, architectureId, includeArchived);
    }

    /**
     * Finds a stored timeline in the namespace whose moments reference a version of this
     * architecture, returning its latest version's JSON. Returns {@code null} when no stored
     * timeline references the architecture.
     *
     * <p>A timeline "belongs to" an architecture when any moment's {@code detailed-architecture}
     * reference contains {@code /architectures/{id}/versions/} or, when the architecture has a
     * name mapping in the namespace, {@code /calm/namespaces/{namespace}/architectures/{name}/versions/}.
     * The {@code /versions/} suffix keeps the match exact so e.g. architecture 6 is not matched
     * by a reference to 60.</p>
     */
    private String findExplicitTimeline(String namespace, ResourceId architectureId, boolean includeArchived)
            throws NamespaceNotFoundException {

        List<NamespaceTimelineSummary> summaries = timelineStore.getTimelinesForNamespace(namespace);
        if (summaries.isEmpty()) {
            return null;
        }
        List<String> markers = architectureMarkers(namespace, architectureId);
        Set<String> archivedTimelines = includeArchived
                ? Set.of() : resourceMetadata.archivedDocumentIds(StampedFamily.TIMELINE, null, namespace);

        for (NamespaceTimelineSummary summary : summaries) {
            if (archivedTimelines.contains(summary.getId())) {
                continue;
            }
            try {
                ResourceId timelineId = timelineId(summary);
                List<String> versions = timelineStore.getTimelineVersions(namespace, timelineId);
                if (versions == null || versions.isEmpty()) {
                    continue;
                }
                List<String> current = includeArchived ? versions
                        : CurrentVersions.of(versions, resourceMetadata.hiddenVersions(StampedFamily.TIMELINE, null, namespace, timelineId));

                String latest = ResourceVersion.latestRelease(orderVersions(current));
                String timelineJson = timelineStore.getTimelineForVersion(namespace, timelineId, latest);
                if (referencesArchitecture(timelineJson, markers)) {
                    return timelineJson;
                }
            } catch (TimelineNotFoundException | TimelineVersionNotFoundException | AmbiguousResourceIdException e) {
                logger.debug("Skipping timeline {} while resolving explicit timeline for architecture {}",
                        summary.getId(), idText(architectureId), e);
            }
        }
        return null;
    }

    /** Timeline summaries carry string ids; their tags disambiguate equal stems in GitHub mode. */
    private ResourceId timelineId(NamespaceTimelineSummary summary) {
        return resourceIdResolver.forSummary(summary.getId(), summary.getTags());
    }

    private List<String> architectureMarkers(String namespace, ResourceId architectureId)
            throws NamespaceNotFoundException {
        String id = idText(architectureId);
        List<String> markers = new ArrayList<>();
        markers.add("/architectures/" + id + "/versions/");
        if (architectureId instanceof NumericResourceId numeric) {
            for (ResourceMapping mapping : mappingStore.listMappingsByNumericIds(
                    namespace, ResourceType.ARCHITECTURE, List.of(numeric.value()))) {
                markers.add("/calm/namespaces/" + namespace + "/architectures/" + mapping.getCustomId() + "/versions/");
            }
        } else {
            markers.add("/calm/namespaces/" + namespace + "/architectures/" + id + "/versions/");
        }
        return markers;
    }

    private static String idText(ResourceId id) {
        if (id instanceof NumericResourceId numeric) {
            return String.valueOf(numeric.value());
        }
        return ((GitHubResourceId) id).name();
    }

    private boolean referencesArchitecture(String timelineJson, List<String> markers) {
        try {
            JsonNode moments = objectMapper.readTree(timelineJson).path("moments");
            if (moments.isArray()) {
                for (JsonNode moment : moments) {
                    JsonNode ref = moment.path("details").path("detailed-architecture");
                    if (ref.isTextual()) {
                        String refText = ref.asText();
                        for (String marker : markers) {
                            if (refText.contains(marker)) {
                                return true;
                            }
                        }
                    }
                }
            }
        } catch (JsonProcessingException e) {
            logger.warn("Could not parse stored timeline JSON while matching architecture references", e);
        }
        return false;
    }

    private String buildImpliedTimeline(String namespace, ResourceId architectureId, boolean includeArchived)
            throws NamespaceNotFoundException, ArchitectureNotFoundException, JsonProcessingException {

        List<String> versions = architectureStore.getArchitectureVersions(namespace, architectureId);
        Set<String> hidden = includeArchived
                ? Set.of() : resourceMetadata.hiddenVersions(StampedFamily.ARCHITECTURE, null, namespace, architectureId);
        List<String> orderedVersions = orderVersions(CurrentVersions.of(versions, hidden));

        ObjectNode timeline = objectMapper.createObjectNode();
        timeline.put("$schema", TIMELINE_SCHEMA);

        ArrayNode moments = timeline.putArray("moments");
        for (String version : orderedVersions) {
            moments.add(buildMoment(namespace, idText(architectureId), version));
        }

        if (!orderedVersions.isEmpty()) {
            timeline.put("current-moment", ResourceVersion.latestRelease(orderedVersions));
        }

        logger.debug("Built implied timeline for architecture {} in namespace '{}' with {} moments",
                idText(architectureId), namespace, orderedVersions.size());

        return objectMapper.writeValueAsString(timeline);
    }

    /**
     * Orders versions per the documented rule: parseable semver versions ascending first,
     * then non-semver versions in their original storage order appended after.
     *
     * <p>{@link Semver#tryParse(String)} collapses unparseable versions to {@code 0.0.0}, so it
     * cannot be relied upon to distinguish a real {@code 0.0.0} from an unparseable value. We
     * therefore classify versions explicitly using {@link Semver#parse(String)} (which throws on
     * non-semver input) before sorting.</p>
     *
     * <p>Sorts with {@link SemanticVersionOrder#ASCENDING} rather than plain {@code Semver}
     * comparison, so a snapshot always orders before its release.</p>
     */
    private List<String> orderVersions(List<String> versions) {
        List<String> semverVersions = new ArrayList<>();
        List<String> nonSemverVersions = new ArrayList<>();

        for (String version : versions) {
            if (isSemver(version)) {
                semverVersions.add(version);
            } else {
                nonSemverVersions.add(version);
            }
        }

        semverVersions.sort(SemanticVersionOrder.ASCENDING);

        List<String> ordered = new ArrayList<>(semverVersions);
        ordered.addAll(nonSemverVersions);
        return ordered;
    }

    private boolean isSemver(String version) {
        try {
            Semver.parse(version);
            return true;
        } catch (RuntimeException e) {
            return false;
        }
    }

    private ObjectNode buildMoment(String namespace, String architectureId, String version) {
        ObjectNode moment = objectMapper.createObjectNode();
        moment.put("unique-id", version);
        moment.put("node-type", "moment");
        moment.put("name", version);
        moment.put("description", "Architecture " + architectureId + " at version " + version);

        ObjectNode details = moment.putObject("details");
        details.put("detailed-architecture",
                "/api/calm/namespaces/" + namespace + "/architectures/" + architectureId + "/versions/" + version);

        return moment;
    }
}
