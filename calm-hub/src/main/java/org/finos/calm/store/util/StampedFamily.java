package org.finos.calm.store.util;

import org.finos.calm.domain.ResourceType;

/**
 * The versioned resource types, with the collections and fields that their Mongo and Nitrite stores write. The stores
 * take their names from here, so the stamp readers (#3912) read what the stores write.
 */
public enum StampedFamily {
    ARCHITECTURE("architectures", "architectureVersions", "architectureId"),
    PATTERN("patterns", "patternVersions", "patternId"),
    FLOW("flows", "flowVersions", "flowId"),
    STANDARD("standards", "standardVersions", "standardId"),
    INTERFACE("interfaces", "interfaceVersions", "interfaceId"),
    TIMELINE("timelines", "timelineVersions", "timelineId"),
    ADR("adrs", "adrVersions", "adrId", VersionScheme.NUMERIC, null),
    DOCUMENT("documents", "documentVersions", "documentId", VersionScheme.SEMANTIC, "documentType"),
    CONVENTION("conventions", "conventionVersions", "conventionId", VersionScheme.SEMANTIC, "conventionType"),
    CONTROL_REQUIREMENT("controls", "controlVersions", "controlId"),
    /** The namespace is {@link ControlConfigurationNamespace#of}, as the control stores write it. */
    CONTROL_CONFIGURATION("controlConfigurations", "controlConfigurationVersions", "configurationId");

    private final String headerCollection;
    private final String versionCollection;
    private final String idField;
    private final VersionScheme versionScheme;
    private final String discriminatorField;

    StampedFamily(String headerCollection, String versionCollection, String idField) {
        this(headerCollection, versionCollection, idField, VersionScheme.SEMANTIC, null);
    }

    StampedFamily(String headerCollection, String versionCollection, String idField, VersionScheme versionScheme,
                  String discriminatorField) {
        this.headerCollection = headerCollection;
        this.versionCollection = versionCollection;
        this.idField = idField;
        this.versionScheme = versionScheme;
        this.discriminatorField = discriminatorField;
    }

    public String headerCollection() {
        return headerCollection;
    }

    public String versionCollection() {
        return versionCollection;
    }

    public String idField() {
        return idField;
    }

    public VersionScheme versionScheme() {
        return versionScheme;
    }

    /** The field that tells the subtypes of one collection apart, or {@code null} if the family has none. */
    public String discriminatorField() {
        return discriminatorField;
    }

    /** The family of a type that the name-based routes serve. */
    public static StampedFamily of(ResourceType type) {
        return switch (type) {
            case ARCHITECTURE -> ARCHITECTURE;
            case PATTERN -> PATTERN;
            case FLOW -> FLOW;
            case STANDARD -> STANDARD;
            case INTERFACE -> INTERFACE;
            case TIMELINE -> TIMELINE;
            case ADR -> ADR;
        };
    }

    /** A stamper for helpers that only read: a write through one is a defect. */
    static final WriteStamper READ_ONLY = () -> {
        throw new IllegalStateException("A stamp reader does not write");
    };
}
