package org.finos.calm.extensions;

import com.fasterxml.jackson.databind.JsonNode;
import org.finos.calm.domain.extensions.ExtensionManifest;
import org.finos.calm.domain.extensions.ExtensionManifest.ChatAttachments;
import org.finos.calm.domain.extensions.ExtensionManifest.Form;
import org.finos.calm.domain.extensions.ExtensionManifest.FormField;
import org.finos.calm.domain.extensions.ExtensionManifest.RouteContribution;

import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.Comparator;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * The rules of a {@code file} form field and of chat {@code attachments}. The UI sends each file in the JSON input as
 * {@code {name, type, size, content}}, with the content in base64. Hub checks the type from the bytes, never from the
 * name or the browser, and never stores or logs the content. {@code formRules.ts} in calm-hub-ui has the same rules
 * and messages.
 */
public final class ExtensionFormFiles {

    /** The media types that Hub can detect from the bytes, with the name that a message gives each. */
    static final Map<String, String> TYPES = names();
    static final int MAX_FILES = 5;
    static final int MAX_NAME_LENGTH = 255;
    /** The part of max-request-bytes that each form keeps for the submission id, the target, the keys and the short values. */
    static final int BASE_RESERVED_BYTES = 8 * 1024;
    /** What each file keeps for its name, type, size and keys: 255 characters of at most 3 bytes in UTF-8, with room. */
    static final int FILE_RESERVED_BYTES = 1024;
    /** The most bytes that one character of a JSON string can take: a BMP character in UTF-8, or an escape such as {@code \n}. */
    static final int BYTES_PER_CHARACTER = 3;
    /** The most bytes that one character of chat text can take in JSON: a control character is a {@code \\u00XX} escape. */
    static final int BYTES_PER_CHAT_CHARACTER = 6;
    static final String UNREADABLE = "The file cannot be read. Choose it again.";
    static final String NAME_MESSAGE = "Rename the file to one line of at most " + MAX_NAME_LENGTH + " characters, with no folder.";
    static final String REQUIRED_MESSAGE = "Choose a file.";
    private static final Set<String> FILE_KEYS = Set.of("name", "type", "size", "content");
    /** An attachment of an earlier chat message: the UI sends it again without its content. */
    private static final Set<String> SENT_FILE_KEYS = Set.of("name", "type", "size");
    private static final Set<String> TEXT_TYPES = Set.of("text/plain", "text/csv");
    /** The part that each Office type must hold, as the ZIP directory names it. */
    private static final Map<String, String> OFFICE_PARTS = Map.of(
            "application/vnd.openxmlformats-officedocument.presentationml.presentation", "ppt/presentation.xml",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "word/document.xml",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xl/workbook.xml");
    /** The extension that the name of each Office type must end in, so that a backend that keeps the name gets no .xlsm. */
    private static final Map<String, String> OFFICE_EXTENSIONS = Map.of(
            "application/vnd.openxmlformats-officedocument.presentationml.presentation", ".pptx",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".docx",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".xlsx");
    private static final int ZIP_END_LENGTH = 22;
    private static final long ZIP64 = 0xffffffffL;
    // Text may hold a tab and line breaks only.
    private static final Pattern TEXT_FORBIDDEN = Pattern.compile("[\\x00-\\x08\\x0b\\x0c\\x0e-\\x1f\\x7f]");
    // Also a drive or stream separator, the Unicode line breaks and the bidi controls that can disguise an extension.
    private static final Pattern NAME_FORBIDDEN =
            Pattern.compile("[\\x00-\\x1f\\x7f/\\\\:\\u0085\\u2028\\u2029\\u202a-\\u202e\\u2066-\\u2069]");

    private ExtensionFormFiles() {
    }

    private static Map<String, String> names() {
        Map<String, String> names = new LinkedHashMap<>();
        names.put("application/pdf", "PDF");
        names.put("image/png", "PNG");
        names.put("image/jpeg", "JPEG");
        names.put("image/gif", "GIF");
        names.put("image/webp", "WebP");
        names.put("text/plain", "plain text");
        names.put("text/csv", "CSV");
        names.put("application/vnd.openxmlformats-officedocument.presentationml.presentation", "PowerPoint");
        names.put("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "Word");
        names.put("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Excel");
        return names;
    }

    /** Adds a problem for each rule of a file field that the loader must refuse. */
    static void checkField(String where, FormField field, List<String> problems) {
        if (field.accept() == null) {
            problems.add(where + " is a file, so it needs accept");
            return;
        }
        checkAccept(where, field.accept(), problems);
    }

    /** Adds a problem for each chat entry whose {@code attachments} accept a type that Hub cannot detect. */
    static void checkChats(ExtensionManifest manifest, List<String> problems) {
        for (RouteContribution chat : chats(manifest)) {
            if (chat.attachments() != null) {
                checkAccept("chat '" + chat.id() + "' attachments", chat.attachments().accept(), problems);
            }
        }
    }

    private static void checkAccept(String where, List<String> accept, List<String> problems) {
        for (String type : accept) {
            if (!TYPES.containsKey(type)) {
                problems.add(where + " accepts '" + type + "', which CALM Hub cannot detect from the bytes. It detects "
                        + TYPES.keySet());
            }
        }
    }

    private static List<RouteContribution> chats(ExtensionManifest manifest) {
        List<RouteContribution> chats = manifest.contributes().chat();
        return chats == null ? List.of() : chats;
    }

    /**
     * Adds a problem for each {@code accept} type of an extension's forms and chat attachments that
     * {@code calm.extensions.file-types} does not allow. With no setting, Hub allows every type in {@link #TYPES}.
     */
    static void checkAllowed(ExtensionManifest manifest, Set<String> allowed, List<String> problems) {
        List<Form> forms = manifest.contributes().form();
        for (Form form : forms == null ? List.<Form>of() : forms) {
            for (FormField field : form.fields()) {
                if (field.type().equals("file")) {
                    field.accept().stream().filter(type -> !allowed.contains(type)).forEach(type -> problems.add(
                            "extension '" + manifest.id() + "' form '" + form.id() + "' field '" + field.id() + "' accepts '"
                                    + type + "', which calm.extensions.file-types does not allow"));
                }
            }
        }
        for (RouteContribution chat : chats(manifest)) {
            if (chat.attachments() != null) {
                chat.attachments().accept().stream().filter(type -> !allowed.contains(type)).forEach(type -> problems.add(
                        "extension '" + manifest.id() + "' chat '" + chat.id() + "' attachments accept '" + type
                                + "', which calm.extensions.file-types does not allow"));
            }
        }
    }

    /**
     * Gives each file field of each form a {@code maxBytes} that fits in max-request-bytes, as base64 and with
     * {@link #reserved(Form)} for the rest of the body. A field with no {@code maxBytes} gets an equal share of the room
     * that the others leave. Adds a problem for a form whose files cannot fit. Chat attachments get the same, with
     * {@link #reserved(ChatAttachments)}.
     */
    static ExtensionManifest withFileLimits(ExtensionManifest manifest, String setting, int maxRequestBytes,
                                            List<String> problems) {
        return withChatLimits(withFormLimits(manifest, setting, maxRequestBytes, problems), setting, maxRequestBytes,
                problems);
    }

    private static ExtensionManifest withChatLimits(ExtensionManifest manifest, String setting, int maxRequestBytes,
                                                    List<String> problems) {
        List<RouteContribution> chats = chats(manifest);
        if (chats.stream().noneMatch(chat -> chat.attachments() != null)) {
            return manifest;
        }
        List<RouteContribution> limited = new ArrayList<>();
        for (RouteContribution chat : chats) {
            ChatAttachments attachments = chat.attachments();
            if (attachments == null) {
                limited.add(chat);
                continue;
            }
            long reserved = reserved(attachments);
            long room = maxRequestBytes - reserved;
            long share = room / attachments.max() / 4 * 3;
            if (attachments.maxBytes() == null ? share < 1 : attachments.max() * base64Length(attachments.maxBytes()) > room) {
                problems.add("chat '" + chat.id() + "' takes more attachments than " + setting + " (" + maxRequestBytes
                        + ") can carry. Each file is about a third larger in base64, and CALM Hub keeps " + reserved
                        + " bytes for the message. Lower maxBytes or max, or raise " + setting);
            }
            limited.add(attachments.maxBytes() != null ? chat
                    : chat.withAttachments(attachments.withMaxBytes((int) Math.max(1, Math.min(Integer.MAX_VALUE, share)))));
        }
        return manifest.withChats(limited);
    }

    /**
     * What a chat message with attachments keeps for the rest of the body: the base, one message at 6 bytes for each
     * character, and the name, type and size of each file. The history and a shared document can still make a body too
     * large, and then Hub refuses it.
     */
    static long reserved(ChatAttachments attachments) {
        return BASE_RESERVED_BYTES + (long) BYTES_PER_CHAT_CHARACTER * ExtensionChat.MAX_MESSAGE_CHARS
                + (long) FILE_RESERVED_BYTES * attachments.max();
    }

    private static ExtensionManifest withFormLimits(ExtensionManifest manifest, String setting, int maxRequestBytes,
                                                    List<String> problems) {
        List<Form> forms = manifest.contributes().form();
        if (forms == null || forms.stream().noneMatch(ExtensionFormFiles::hasFiles)) {
            return manifest;
        }
        List<Form> limited = new ArrayList<>();
        for (Form form : forms) {
            long reserved = reserved(form);
            long room = maxRequestBytes - reserved;
            long declared = 0;
            int open = 0;
            for (FormField field : form.fields()) {
                if (field.type().equals("file")) {
                    if (field.maxBytes() == null) {
                        open += count(field);
                    } else {
                        declared += count(field) * base64Length(field.maxBytes());
                    }
                }
            }
            long share = open == 0 ? 0 : (room - declared) / open / 4 * 3;
            if (hasFiles(form) && (declared > room || (open > 0 && share < 1))) {
                problems.add("form '" + form.id() + "' takes more files than " + setting + " (" + maxRequestBytes
                        + ") can carry. Each file is about a third larger in base64, and CALM Hub keeps " + reserved
                        + " bytes for the rest of the body. Lower maxBytes, or raise " + setting);
            }
            int fill = (int) Math.max(1, Math.min(Integer.MAX_VALUE, share));
            limited.add(form.withFields(form.fields().stream()
                    .map(field -> field.type().equals("file") && field.maxBytes() == null ? field.withMaxBytes(fill) : field)
                    .toList()));
        }
        return manifest.withForms(limited);
    }

    /** The most bytes that the body of the form can need besides the file content, at 3 bytes for each character. */
    static long reserved(Form form) {
        long reserved = BASE_RESERVED_BYTES;
        for (FormField field : form.fields()) {
            reserved += switch (field.type()) {
                case "text", "multiline" -> (long) BYTES_PER_CHARACTER * ExtensionForms.maxLength(field);
                case "choice" -> (long) BYTES_PER_CHARACTER * (field.options() == null ? ExtensionForms.TEXT_MAX_LENGTH
                        : field.options().stream().mapToInt(option -> option.value().length()).max().orElse(0));
                case "file" -> (long) FILE_RESERVED_BYTES * count(field);
                default -> 0;
            };
        }
        return reserved;
    }

    private static boolean hasFiles(Form form) {
        return form.fields().stream().anyMatch(field -> field.type().equals("file"));
    }

    private static int count(FormField field) {
        return Boolean.TRUE.equals(field.multiple()) ? MAX_FILES : 1;
    }

    private static long base64Length(long bytes) {
        return (bytes + 2) / 3 * 4;
    }

    /** True for a value that holds no file: an empty array of a field that takes several. */
    static boolean isEmpty(JsonNode value) {
        return value.isArray() && value.isEmpty();
    }

    /** The message for a file value that the field does not accept, or null when it accepts it. */
    static String error(FormField field, JsonNode value) {
        boolean multiple = Boolean.TRUE.equals(field.multiple());
        if (multiple ? !value.isArray() : !value.isObject()) {
            return UNREADABLE;
        }
        if (multiple && value.size() > MAX_FILES) {
            return "Choose at most " + MAX_FILES + " files.";
        }
        for (JsonNode file : multiple ? value : List.of(value)) {
            String error = fileError(field, file);
            if (error != null) {
                return error;
            }
        }
        return null;
    }

    private static String fileError(FormField field, JsonNode file) {
        return fileError(field.accept(), field.maxBytes(), file);
    }

    /** The message for a file of the message that the user sends now, or null when the chat accepts it. */
    static String attachmentError(ChatAttachments attachments, JsonNode file) {
        return fileError(attachments.accept(), attachments.maxBytes(), file);
    }

    /**
     * The message for an attachment of an earlier message, which the UI sends again as {@code {name, type, size}} with
     * no content, or null when the chat accepts it.
     */
    static String sentAttachmentError(ChatAttachments attachments, JsonNode file) {
        if (!hasKeys(file, SENT_FILE_KEYS)) {
            return UNREADABLE;
        }
        JsonNode name = file.get("name");
        JsonNode type = file.get("type");
        JsonNode size = file.get("size");
        if (!name.isTextual() || !type.isTextual() || !size.isIntegralNumber() || !size.canConvertToLong()
                || size.longValue() < 0) {
            return UNREADABLE;
        }
        if (!isName(name.asText())) {
            return NAME_MESSAGE;
        }
        if (attachments.maxBytes() != null && size.longValue() > attachments.maxBytes()) {
            return "Choose a file of at most " + sizeText(attachments.maxBytes()) + ".";
        }
        return attachments.accept().contains(type.asText()) ? null : "Choose " + typeList(attachments.accept()) + " file.";
    }

    private static boolean hasKeys(JsonNode file, Set<String> keys) {
        if (!file.isObject() || file.size() != keys.size()) {
            return false;
        }
        for (Iterator<String> names = file.fieldNames(); names.hasNext(); ) {
            if (!keys.contains(names.next())) {
                return false;
            }
        }
        return true;
    }

    private static String fileError(List<String> accept, Integer maxBytes, JsonNode file) {
        if (!hasKeys(file, FILE_KEYS)) {
            return UNREADABLE;
        }
        JsonNode name = file.get("name");
        JsonNode type = file.get("type");
        JsonNode size = file.get("size");
        JsonNode content = file.get("content");
        if (!name.isTextual() || !type.isTextual() || !size.isIntegralNumber() || !size.canConvertToLong()
                || size.longValue() < 0 || !content.isTextual()) {
            return UNREADABLE;
        }
        if (!isName(name.asText())) {
            return NAME_MESSAGE;
        }
        if (maxBytes != null && size.longValue() > maxBytes) {
            return "Choose a file of at most " + sizeText(maxBytes) + ".";
        }
        byte[] bytes = decode(content.asText());
        if (bytes == null || bytes.length != size.longValue()) {
            return UNREADABLE;
        }
        if (!accept.contains(type.asText()) || !matches(type.asText(), bytes)) {
            return "Choose " + typeList(accept) + " file.";
        }
        String extension = OFFICE_EXTENSIONS.get(type.asText());
        if (extension != null && !endsWithAscii(name.asText(), extension)) {
            return "Rename the file to end in " + extension + ".";
        }
        return null;
    }

    /** Ignores the case of ASCII letters only, as the UI does: Unicode case folding maps ſ to s. */
    private static boolean endsWithAscii(String name, String suffix) {
        int from = name.length() - suffix.length();
        if (from < 0) {
            return false;
        }
        for (int i = 0; i < suffix.length(); i++) {
            char c = name.charAt(from + i);
            if ((c >= 'A' && c <= 'Z' ? (char) (c + 32) : c) != suffix.charAt(i)) {
                return false;
            }
        }
        return true;
    }

    private static boolean isName(String name) {
        return !name.isEmpty() && name.length() <= MAX_NAME_LENGTH && !name.equals(".") && !name.equals("..")
                && !NAME_FORBIDDEN.matcher(name).find() && ExtensionForms.wellFormed(name);
    }

    /** Only canonical base64 with padding, so the UI and Hub agree on the bytes. */
    private static byte[] decode(String content) {
        if (content.length() % 4 != 0) {
            return null;
        }
        try {
            byte[] bytes = Base64.getDecoder().decode(content);
            return Base64.getEncoder().encodeToString(bytes).equals(content) ? bytes : null;
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    /**
     * True when the bytes hold the type: its signature, the parts of an Office file, or for text, UTF-8 with no control
     * character but a tab and line breaks.
     */
    static boolean matches(String type, byte[] b) {
        if (OFFICE_PARTS.containsKey(type)) {
            return isOffice(b, OFFICE_PARTS.get(type));
        }
        return switch (type) {
            case "application/pdf" -> startsWith(b, 0, "%PDF-".getBytes(StandardCharsets.US_ASCII));
            case "image/png" -> startsWith(b, 0, new byte[]{(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'});
            case "image/jpeg" -> startsWith(b, 0, new byte[]{(byte) 0xff, (byte) 0xd8, (byte) 0xff});
            case "image/gif" -> startsWith(b, 0, "GIF87a".getBytes(StandardCharsets.US_ASCII))
                    || startsWith(b, 0, "GIF89a".getBytes(StandardCharsets.US_ASCII));
            case "image/webp" -> startsWith(b, 0, "RIFF".getBytes(StandardCharsets.US_ASCII))
                    && startsWith(b, 8, "WEBP".getBytes(StandardCharsets.US_ASCII));
            default -> TEXT_TYPES.contains(type) && isText(b);
        };
    }

    /**
     * A ZIP archive whose directory names {@code [Content_Types].xml} and the main part, and no macros. Hub reads only
     * the names and never unpacks the archive.
     */
    private static boolean isOffice(byte[] b, String part) {
        Set<String> names = zipNames(b);
        return names != null && names.contains("[content_types].xml") && names.contains(part)
                && names.stream().noneMatch(name -> name.endsWith("vbaproject.bin") || name.startsWith("xl/macrosheets/"));
    }

    /**
     * The names in the central directory in lower case, or null unless the bytes are one plain ZIP archive: the end record
     * as the last 22 bytes, each name once, no comment, and the local entries one after the other from the first byte to
     * the directory, each as the directory gives it. So Hub refuses bytes before, between or after the entries, entries
     * that share bytes, a ZIP64 or split archive and an entry that the directory names but the archive does not hold.
     */
    private static Set<String> zipNames(byte[] b) {
        int end = b.length - ZIP_END_LENGTH;
        if (end < 0 || !startsWith(b, end, new byte[]{'P', 'K', 5, 6}) || u16(b, end + 20) != 0) {
            return null;
        }
        int count = u16(b, end + 10);
        long start = u32(b, end + 16);
        if (u16(b, end + 4) != 0 || u16(b, end + 6) != 0 || u16(b, end + 8) != count || start + u32(b, end + 12) != end) {
            return null;
        }
        Set<String> names = new HashSet<>();
        List<Integer> entries = new ArrayList<>();
        int at = (int) start;
        for (int i = 0; i < count; i++) {
            if (at + 46 > end || !startsWith(b, at, new byte[]{'P', 'K', 1, 2})) {
                return null;
            }
            int nameLength = u16(b, at + 28);
            int next = at + 46 + nameLength + u16(b, at + 30) + u16(b, at + 32);
            if (next > end || u16(b, at + 32) != 0 || u16(b, at + 34) != 0) {
                return null;
            }
            // One character for each byte, so that the UI reads the same names.
            if (!names.add(new String(b, at + 46, nameLength, StandardCharsets.ISO_8859_1).toLowerCase(Locale.ROOT))) {
                return null;
            }
            entries.add(at);
            at = next;
        }
        if (at != end) {
            return null;
        }
        entries.sort(Comparator.comparingLong(entry -> u32(b, entry + 42)));
        long expected = 0;
        for (int entry : entries) {
            expected = entryEnd(b, entry, expected, (int) start);
            if (expected < 0) {
                return null;
            }
        }
        return expected == start ? names : null;
    }

    /**
     * Where the local entry of a directory entry ends, with its data descriptor, or -1 unless it starts at
     * {@code expected}, has the same name, ends by the directory and has no ZIP64 marker.
     */
    private static long entryEnd(byte[] b, int entry, long expected, int directory) {
        long size = u32(b, entry + 20);
        int nameLength = u16(b, entry + 28);
        if (u32(b, entry + 42) != expected || size == ZIP64 || u32(b, entry + 24) == ZIP64 || expected + 30 > directory
                || !startsWith(b, (int) expected, new byte[]{'P', 'K', 3, 4})) {
            return -1;
        }
        int at = (int) expected;
        long dataEnd = expected + 30 + nameLength + u16(b, at + 28) + size;
        if (u32(b, at + 18) == ZIP64 || u32(b, at + 22) == ZIP64 || u16(b, at + 26) != nameLength || dataEnd > directory
                || !Arrays.equals(b, at + 30, at + 30 + nameLength, b, entry + 46, entry + 46 + nameLength)) {
            return -1;
        }
        // Flag bit 3: a data descriptor with the sizes of the directory follows the data, with or without its signature.
        if (((u16(b, at + 6) ^ u16(b, entry + 8)) & 8) != 0) {
            return -1;
        }
        if ((u16(b, entry + 8) & 8) != 0) {
            long full = u32(b, entry + 24);
            if (startsWith(b, (int) dataEnd, new byte[]{'P', 'K', 7, 8}) && hasSizes(b, dataEnd + 8, directory, size, full)) {
                dataEnd += 16;
            } else if (hasSizes(b, dataEnd + 4, directory, size, full)) {
                dataEnd += 12;
            } else {
                return -1;
            }
        }
        return dataEnd;
    }

    private static boolean hasSizes(byte[] b, long at, int directory, long compressed, long full) {
        return at + 8 <= directory && u32(b, (int) at) == compressed && u32(b, (int) at + 4) == full;
    }

    private static int u16(byte[] b, int at) {
        return (b[at] & 0xff) | (b[at + 1] & 0xff) << 8;
    }

    private static long u32(byte[] b, int at) {
        return u16(b, at) | (long) u16(b, at + 2) << 16;
    }

    private static boolean isText(byte[] bytes) {
        if (bytes.length == 0) {
            return false;
        }
        try {
            String text = StandardCharsets.UTF_8.newDecoder()
                    .onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT)
                    .decode(ByteBuffer.wrap(bytes))
                    .toString();
            return !TEXT_FORBIDDEN.matcher(text).find();
        } catch (CharacterCodingException e) {
            return false;
        }
    }

    private static boolean startsWith(byte[] b, int offset, byte[] prefix) {
        if (b.length < offset + prefix.length) {
            return false;
        }
        for (int i = 0; i < prefix.length; i++) {
            if (b[offset + i] != prefix[i]) {
                return false;
            }
        }
        return true;
    }

    /** "a PDF", "a PDF or PNG", "an Excel or CSV". */
    private static String typeList(List<String> accept) {
        List<String> names = accept.stream().map(TYPES::get).toList();
        String list = names.size() == 1 ? names.getFirst()
                : String.join(", ", names.subList(0, names.size() - 1)) + " or " + names.getLast();
        return ("AEIOU".indexOf(list.charAt(0)) < 0 ? "a " : "an ") + list;
    }

    /** A size as people read it, never more than the number of bytes: 900 bytes, 1.5 KB, 5 MB. */
    static String sizeText(long bytes) {
        if (bytes < 1024) {
            return bytes + (bytes == 1 ? " byte" : " bytes");
        }
        long unit = bytes < 1024 * 1024 ? 1024 : 1024 * 1024;
        long tenths = bytes * 10 / unit;
        return tenths / 10 + (tenths % 10 == 0 ? "" : "." + tenths % 10) + (unit == 1024 ? " KB" : " MB");
    }

    /** What the audit entry keeps of the files of checked input: the field, the type and the size of each. Never the content or the name. */
    static String auditSummary(Form form, JsonNode checked) {
        List<String> files = new ArrayList<>();
        for (FormField field : form.fields()) {
            JsonNode value = checked.get(field.id());
            if (field.type().equals("file") && value != null) {
                for (JsonNode file : value.isArray() ? value : List.of(value)) {
                    files.add(field.id() + ":" + file.get("type").asText() + ":" + file.get("size").asLong());
                }
            }
        }
        return files.isEmpty() ? null : String.join(",", files);
    }

    /** What the audit entry keeps of the checked attachments of a chat message: the type and the size of each, as {@code attachment:<type>:<size>}. */
    static String auditSummary(List<JsonNode> attachments) {
        return attachments.isEmpty() ? null : String.join(",", attachments.stream()
                .map(file -> "attachment:" + file.get("type").asText() + ":" + file.get("size").asLong())
                .toList());
    }
}
