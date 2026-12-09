package org.finos.calm.resources;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.core.Response;
import org.finos.calm.domain.WriteStamps;
import org.finos.calm.domain.exception.InvalidMetadataPatchException;
import org.finos.calm.domain.metadata.ItemMetadata;
import org.finos.calm.domain.metadata.MetadataPatch;
import org.finos.calm.store.util.ProposalWrites;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.function.Function;
import java.util.function.Supplier;

/**
 * The response shapes and the patch parsing of the metadata routes (#2856). A metadata response holds the item's own
 * {@code status} and {@code user} data, and under {@code calm} what Hub records: the #3912 stamps, for an archived
 * item who archived it and when, and for a version saved from an extension proposal the extension (#4048).
 */
public final class MetadataResponses {

    /** RFC 7396: a body that is a merge patch. Any other content type gets 415. */
    public static final String MERGE_PATCH = "application/merge-patch+json";

    public static final String PATCH_DESCRIPTION = "Applies a JSON merge patch (RFC 7396). Only status "
            + "(ACTIVE, ARCHIVED or null) and user can be set. A patch does not change the update time or user";
    public static final String METADATA_DESCRIPTION = "The status and user data of the item, and under calm what Hub "
            + "records: who created and last updated the version and when, and, for an archived item, who archived "
            + "it and when. A field is left out when Hub has no value for it";

    /** A patch body over this size is refused before it is parsed. The user data limit is lower. */
    private static final int MAX_BODY_CHARACTERS = 64 * 1024;
    private static final ObjectMapper MAPPER = new ObjectMapper();

    private MetadataResponses() {
    }

    /**
     * Applies a patch and returns the metadata that results. The caller has checked that the item exists, so a patch
     * that finds no item here means it was deleted since, which is a 404.
     *
     * @param apply   writes the patch, and says whether the item was found
     * @param current reads the metadata after the write
     */
    public static Response patch(String body, Function<MetadataPatch, Boolean> apply, Supplier<Response> current) {
        MetadataPatch patch = parse(body);
        if (!apply.apply(patch)) {
            return Response.status(Response.Status.NOT_FOUND).entity("The item no longer exists").build();
        }
        return current.get();
    }

    /** @throws InvalidMetadataPatchException if the body is not a patch that a user may send */
    public static MetadataPatch parse(String body) {
        if (body == null || body.isBlank()) {
            throw new InvalidMetadataPatchException("The patch must be a JSON object");
        }
        if (body.length() > MAX_BODY_CHARACTERS) {
            throw new InvalidMetadataPatchException("The patch is over the size limit");
        }
        try {
            return MetadataPatch.parse(MAPPER.readValue(body, Object.class));
        } catch (JsonProcessingException e) {
            throw new InvalidMetadataPatchException("The patch is not valid JSON");
        }
    }

    /**
     * @param metadata the item's metadata, or {@code null} if the store does not find it
     * @param stamps   the #3912 stamps for a version, or {@link WriteStamps#NONE} for a document
     */
    public static Response metadata(ItemMetadata metadata, WriteStamps stamps) {
        if (metadata == null) {
            return Response.status(Response.Status.NOT_FOUND).entity("The item no longer exists").build();
        }
        return Response.ok(body(metadata, stamps)).build();
    }

    public static Map<String, Object> body(ItemMetadata metadata, WriteStamps stamps) {
        Map<String, Object> calm = new LinkedHashMap<>();
        putIfPresent(calm, "creationDateTime", stamps.creationDateTime());
        putIfPresent(calm, "createdBy", stamps.createdBy());
        putIfPresent(calm, "updateDateTime", stamps.updateDateTime());
        putIfPresent(calm, "updatedBy", stamps.updatedBy());
        putIfPresent(calm, "archivedDateTime", metadata.archivedDateTime());
        putIfPresent(calm, "archivedBy", metadata.archivedBy());
        putIfPresent(calm, "archivedVia", metadata.archivedVia());
        if (metadata.proposal() != null) {
            calm.put(ProposalWrites.KEY, metadata.proposal());
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("status", metadata.status().name());
        body.put("user", metadata.user());
        body.put(WriteStampResponses.CALM_KEY, calm);
        return body;
    }

    private static void putIfPresent(Map<String, Object> map, String key, String value) {
        if (value != null) {
            map.put(key, value);
        }
    }
}
