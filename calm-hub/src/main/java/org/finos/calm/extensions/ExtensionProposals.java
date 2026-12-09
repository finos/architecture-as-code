package org.finos.calm.extensions;

import com.fasterxml.jackson.databind.JsonNode;
import org.finos.calm.resources.ResourceValidationConstants;

import java.util.Iterator;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * The shape of a {@code proposal} (#4048): a CALM document that an extension proposes in a form or wizard reply, a chat
 * event or a {@code proposal} block, for the user to review and save. Hub drops a proposal of another shape from a form
 * reply and a chat reply. {@code blocks.schema.json} {@code $defs/proposal} gives the same shape to the UI.
 */
public final class ExtensionProposals {

    public static final int MAX_LABEL_CHARS = 200;
    /** The resource types that a proposal can make. */
    public static final Set<String> RESOURCE_TYPES = Set.of("architectures");

    private static final Set<String> FIELDS = Set.of("label", "resourceType", "target", "document");
    private static final Set<String> TARGET_FIELDS = Set.of("namespace", "id", "baseVersion");
    private static final Pattern NAMESPACE = Pattern.compile(ResourceValidationConstants.NAMESPACE_REGEX);
    /** A numeric id, or the name of a resource on the name-based API. */
    private static final Pattern ID = Pattern.compile("^(?:[1-9][0-9]{0,8}|[a-zA-Z][a-zA-Z0-9]*(?:-[a-zA-Z0-9]+)*)$");
    private static final Pattern VERSION = Pattern.compile(ResourceValidationConstants.SNAPSHOT_VERSION_REGEX);
    private static final Pattern CONTROL = Pattern.compile("\\p{Cc}");

    private ExtensionProposals() {
    }

    public static boolean isProposal(JsonNode proposal) {
        return problem(proposal) == null;
    }

    /** @return what is wrong with the proposal, or {@code null} if it has the shape of a proposal */
    public static String problem(JsonNode proposal) {
        if (proposal == null || !proposal.isObject() || !only(proposal, FIELDS)) {
            return "The proposal must be an object with label, resourceType, document and an optional target";
        }
        JsonNode label = proposal.get("label");
        if (label == null || !label.isTextual() || label.asText().isBlank() || CONTROL.matcher(label.asText()).find()
                || label.asText().codePointCount(0, label.asText().length()) > MAX_LABEL_CHARS) {
            return "The proposal label must be 1 to " + MAX_LABEL_CHARS + " characters";
        }
        JsonNode type = proposal.get("resourceType");
        if (type == null || !type.isTextual() || !RESOURCE_TYPES.contains(type.asText())) {
            return "The proposal resourceType must be architectures";
        }
        JsonNode document = proposal.get("document");
        if (document == null || !document.isObject()) {
            return "The proposal document must be a JSON object";
        }
        JsonNode target = proposal.get("target");
        if (target == null) {
            return null;
        }
        if (!target.isObject() || !only(target, TARGET_FIELDS) || !matches(target.get("namespace"), NAMESPACE)
                || (target.has("id") && !matches(target.get("id"), ID))
                || (target.has("baseVersion") && (!target.has("id") || !matches(target.get("baseVersion"), VERSION)))) {
            return "The proposal target must name a namespace, and can name an id and a baseVersion of that id";
        }
        return null;
    }

    private static boolean matches(JsonNode value, Pattern pattern) {
        return value != null && value.isTextual() && pattern.matcher(value.asText()).matches();
    }

    private static boolean only(JsonNode object, Set<String> allowed) {
        for (Iterator<String> names = object.fieldNames(); names.hasNext(); ) {
            if (!allowed.contains(names.next())) {
                return false;
            }
        }
        return true;
    }
}
