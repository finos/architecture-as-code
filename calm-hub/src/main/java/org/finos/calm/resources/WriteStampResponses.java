package org.finos.calm.resources;

import jakarta.ws.rs.core.Response;
import org.finos.calm.domain.ValueWrapper;
import org.finos.calm.domain.VersionStamps;
import org.finos.calm.domain.WriteStamps;

import java.util.List;
import java.util.Map;
import java.util.function.Supplier;

/**
 * The response shapes of the write stamps (#3912). A version GET stays the stored document: the stamps go in
 * {@code Last-Modified}, in {@code …/metadata} and in a version list with {@code ?detail=true}.
 */
public final class WriteStampResponses {

    /** The key that holds Hub-owned fields in a metadata response. #2856 adds user keys beside it. */
    public static final String CALM_KEY = "calm";

    public static final String METADATA_DESCRIPTION = "Who created and last updated the version, and when, under the "
            + "calm key. A field is left out for a version stored before Hub recorded it";
    public static final String DETAIL_DESCRIPTION = " With detail=true, each entry is an object with the version and "
            + "who created and last updated it, and when.";

    /** A version GET answers a metadata request when it does not find the version, so both give the same errors. */
    public static boolean found(Response versionResponse) {
        return versionResponse.getStatus() == Response.Status.OK.getStatusCode();
    }

    private WriteStampResponses() {
    }

    /**
     * A version list: the version strings, as before, or one object per version when {@code detail} is set. The
     * stamps are read only for a detailed list.
     */
    public static ValueWrapper<?> versions(List<?> versions, boolean detail,
                                           Supplier<Map<String, WriteStamps>> stamps) {
        if (!detail) {
            return new ValueWrapper<>(versions);
        }
        Map<String, WriteStamps> byVersion = stamps.get();
        return new ValueWrapper<>(versions.stream()
                .map(version -> new VersionStamps(version,
                        byVersion.getOrDefault(String.valueOf(version), WriteStamps.NONE),
                        versions instanceof ArchivedItems.Versions<?> listed && listed.isArchived(version)))
                .toList());
    }

    public static Map<String, WriteStamps> metadata(WriteStamps stamps) {
        return Map.of(CALM_KEY, stamps);
    }

    public static Response.ResponseBuilder withLastModified(Response.ResponseBuilder response, WriteStamps stamps) {
        stamps.lastModified().ifPresent(response::lastModified);
        return response;
    }
}
