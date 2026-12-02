package org.finos.calm.domain.metadata;

import org.finos.calm.domain.exception.InvalidMetadataPatchException;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * A checked JSON merge patch (RFC 7396) for the metadata of a document or a version (#2856). A user can set only
 * {@code status} and {@code user}: every other key, such as {@code calm}, belongs to Hub and its tools.
 *
 * <p>A key names a limit only through the message of the exception, never through its value, so a resource can send
 * the message back without a sanitiser.</p>
 */
public final class MetadataPatch {

    public static final int MAX_USER_DEPTH = 5;
    public static final int MAX_KEYS_PER_LEVEL = 50;
    public static final int MAX_USER_BYTES = 16 * 1024;
    /** A name with no {@code .} or {@code $}, which MongoDB does not allow in a key. */
    private static final Pattern USER_KEY = Pattern.compile("[A-Za-z0-9_-]{1,64}");

    private final boolean statusPresent;
    private final ArchiveStatus status;
    private final boolean userPresent;
    private final Map<String, Object> user;

    private MetadataPatch(boolean statusPresent, ArchiveStatus status, boolean userPresent, Map<String, Object> user) {
        this.statusPresent = statusPresent;
        this.status = status;
        this.userPresent = userPresent;
        this.user = user;
    }

    /** @throws InvalidMetadataPatchException if the patch is not one that a user may send */
    public static MetadataPatch parse(Object body) {
        if (!(body instanceof Map<?, ?> map)) {
            throw new InvalidMetadataPatchException("The patch must be a JSON object");
        }
        boolean statusPresent = false;
        ArchiveStatus status = null;
        boolean userPresent = false;
        Map<String, Object> user = null;
        for (Map.Entry<?, ?> entry : map.entrySet()) {
            if ("status".equals(entry.getKey())) {
                statusPresent = true;
                status = parseStatus(entry.getValue());
            } else if ("user".equals(entry.getKey())) {
                userPresent = true;
                user = parseUser(entry.getValue());
            } else {
                throw new InvalidMetadataPatchException("Only status and user can be set");
            }
        }
        return new MetadataPatch(statusPresent, status, userPresent, user);
    }

    public boolean statusPresent() {
        return statusPresent;
    }

    /** The new status, or {@code null} to remove it, which makes the item active. Read only if {@link #statusPresent}. */
    public ArchiveStatus status() {
        return status;
    }

    public boolean userPresent() {
        return userPresent;
    }

    /** The patch for {@code user}, or {@code null} to remove all user data. Read only if {@link #userPresent}. */
    public Map<String, Object> user() {
        return user;
    }

    /** @return {@code current} with this patch applied, as RFC 7396 says: {@code null} removes a key */
    public Map<String, Object> mergeUser(Map<String, Object> current) {
        if (user == null) {
            return Map.of();
        }
        // The merge can leave more keys at one level than either side has, so it gets the checks of a patch.
        Map<String, Object> merged = checkedObject((Map<?, ?>) merge(current, user), 1);
        if (jsonBytes(merged) > MAX_USER_BYTES) {
            throw new InvalidMetadataPatchException("The user data is over the size limit");
        }
        return merged;
    }

    private static Object merge(Object target, Object patch) {
        if (!(patch instanceof Map<?, ?> patchMap)) {
            return patch;
        }
        Map<String, Object> result = new LinkedHashMap<>();
        if (target instanceof Map<?, ?> targetMap) {
            targetMap.forEach((key, value) -> result.put((String) key, value));
        }
        for (Map.Entry<?, ?> entry : patchMap.entrySet()) {
            String key = (String) entry.getKey();
            if (entry.getValue() == null) {
                result.remove(key);
            } else {
                result.put(key, merge(result.get(key), entry.getValue()));
            }
        }
        return result;
    }

    private static ArchiveStatus parseStatus(Object value) {
        if (value == null) {
            return null;
        }
        if (value instanceof String text) {
            for (ArchiveStatus candidate : ArchiveStatus.values()) {
                if (candidate.name().equals(text)) {
                    return candidate;
                }
            }
        }
        throw new InvalidMetadataPatchException("status must be ACTIVE, ARCHIVED or null");
    }

    private static Map<String, Object> parseUser(Object value) {
        if (value == null) {
            return null;
        }
        if (!(value instanceof Map<?, ?> map)) {
            throw new InvalidMetadataPatchException("user must be an object or null");
        }
        Map<String, Object> checked = checkedObject(map, 1);
        if (jsonBytes(checked) > MAX_USER_BYTES) {
            throw new InvalidMetadataPatchException("The user data is over the size limit");
        }
        return checked;
    }

    private static Map<String, Object> checkedObject(Map<?, ?> map, int depth) {
        if (depth > MAX_USER_DEPTH) {
            throw new InvalidMetadataPatchException("The user data is nested too deeply");
        }
        if (map.size() > MAX_KEYS_PER_LEVEL) {
            throw new InvalidMetadataPatchException("The user data has too many keys at one level");
        }
        Map<String, Object> checked = new LinkedHashMap<>();
        for (Map.Entry<?, ?> entry : map.entrySet()) {
            if (!(entry.getKey() instanceof String key) || !USER_KEY.matcher(key).matches()) {
                throw new InvalidMetadataPatchException("A key of the user data must be 1 to 64 letters, digits, "
                        + "underscores or hyphens");
            }
            // A null here removes the key, as RFC 7396 says; a list never holds one.
            checked.put(key, entry.getValue() == null ? null : checkedValue(entry.getValue(), depth));
        }
        return checked;
    }

    private static Object checkedValue(Object value, int depth) {
        if (value instanceof String || value instanceof Boolean) {
            return value;
        }
        if (value instanceof Number number) {
            // Only the types that every store can hold: a BigInteger has no MongoDB codec.
            if (!(number instanceof Integer || number instanceof Long || number instanceof Double)) {
                throw new InvalidMetadataPatchException("A number in the user data is too large");
            }
            if (Double.isNaN(number.doubleValue()) || Double.isInfinite(number.doubleValue())) {
                throw new InvalidMetadataPatchException("A number in the user data must be finite");
            }
            return value;
        }
        if (value instanceof Map<?, ?> map) {
            return checkedObject(map, depth + 1);
        }
        if (value instanceof List<?> list) {
            // A list is a level, as an object is: a store refuses a document that is nested too deeply.
            if (depth >= MAX_USER_DEPTH) {
                throw new InvalidMetadataPatchException("The user data is nested too deeply");
            }
            List<Object> checked = new ArrayList<>();
            for (Object element : list) {
                if (element == null) {
                    throw new InvalidMetadataPatchException("A list in the user data cannot hold null");
                }
                checked.add(checkedValue(element, depth + 1));
            }
            return checked;
        }
        throw new InvalidMetadataPatchException("The user data holds a value that JSON cannot hold");
    }

    /** The size of the value as compact JSON, to within a few bytes. */
    static int jsonBytes(Object value) {
        if (value == null) {
            return 4;
        }
        if (value instanceof String text) {
            return text.getBytes(StandardCharsets.UTF_8).length + 2;
        }
        if (value instanceof Map<?, ?> map) {
            int bytes = 2;
            for (Map.Entry<?, ?> entry : map.entrySet()) {
                bytes += jsonBytes(entry.getKey()) + 1 + jsonBytes(entry.getValue()) + 1;
            }
            return bytes;
        }
        if (value instanceof List<?> list) {
            int bytes = 2;
            for (Object element : list) {
                bytes += jsonBytes(element) + 1;
            }
            return bytes;
        }
        return String.valueOf(value).length();
    }
}
