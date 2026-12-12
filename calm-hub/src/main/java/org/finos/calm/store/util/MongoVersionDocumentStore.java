package org.finos.calm.store.util;

import com.mongodb.ErrorCategory;
import com.mongodb.MongoException;
import com.mongodb.MongoWriteException;
import com.mongodb.client.FindIterable;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.Projections;
import com.mongodb.client.model.Sorts;
import com.mongodb.client.model.UpdateOptions;
import com.mongodb.client.model.Updates;
import com.mongodb.client.result.DeleteResult;
import com.mongodb.client.result.UpdateResult;
import org.bson.Document;
import org.bson.conversions.Bson;
import org.finos.calm.domain.WriteStamps;
import org.finos.calm.domain.exception.MetadataConflictException;
import org.finos.calm.domain.exception.StorageWriteException;
import org.finos.calm.domain.metadata.ArchiveStatus;
import org.finos.calm.domain.metadata.ItemMetadata;
import org.finos.calm.domain.metadata.MetadataPatch;
import org.finos.calm.domain.metadata.MetadataState;
import org.finos.calm.domain.namespaces.NamespaceResourceSummary;
import org.finos.calm.store.PageRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Shared MongoDB access for the header/version document shape: one <em>header</em>
 * document per {@code (namespace, resourceId)} recording that a resource exists, and
 * one <em>version</em> document per {@code (namespace, resourceId, version)} holding
 * that version's content.
 *
 * <p>Replaces the "one document per namespace, holding an array of resources, each
 * with an embedded map of every version's content" shape, which grew without bound
 * and risked MongoDB's hard 16MB per-document limit. See
 * {@code calm-hub/decisions/0001-versioned-artefact-storage.md}.</p>
 *
 * <h2>Not a base class</h2>
 * Each resource type's store composes one of these rather than extending it,
 * matching the codebase's existing static-helper convention ({@link MongoUpsertPush};
 * {@code MongoResourceSlice} was the other, and was deleted once Pattern migrated and
 * left it with no callers). The type-specific parts — the id field name, the
 * label used when a stored {@code name} is missing — are constructor arguments, so
 * one instance serves exactly one resource type.
 *
 * <h2>Existence is the header's job</h2>
 * A header may legitimately have zero version documents, so an empty
 * {@link #listVersions} is <em>not</em> evidence the resource doesn't exist. Callers
 * that need to tell "exists, no versions yet" from "doesn't exist" must ask
 * {@link #headerExists}.
 *
 * <h2>Concurrency</h2>
 * Uniqueness is enforced by the database, not by check-then-write here: the unique
 * index on {@code (namespace, resourceId, version)} makes a losing concurrent
 * writer fail with {@code DUPLICATE_KEY}, which {@link #createVersion} reports as
 * {@code false}. Those indexes are created by the per-type schema migration step,
 * not by this class.
 *
 * <h2>Version spelling</h2>
 * Every method taking a {@code version} canonicalises it on entry via
 * {@link CanonicalVersion}, so the several spellings the API accepts address one
 * document rather than one each. Any method added here that takes a version must do
 * the same — the database's uniqueness guarantee is per stored string, so it cannot
 * catch a spelling that slipped through uncanonicalised.
 */
public class MongoVersionDocumentStore {

    private static final Logger LOG = LoggerFactory.getLogger(MongoVersionDocumentStore.class);

    static final String NAMESPACE_FIELD = "namespace";
    static final String VERSION_FIELD = "version";
    static final String CONTENT_FIELD = "content";
    static final String NAME_FIELD = "name";
    static final String DESCRIPTION_FIELD = "description";
    static final String VERSION_COUNT_FIELD = "versionCount";
    static final String METADATA_FIELD = "metadata";
    private static final String STATUS_PATH = METADATA_FIELD + ".status";
    private static final String USER_PATH = METADATA_FIELD + ".user";
    private static final String ARCHIVED_AT_PATH = METADATA_FIELD + ".calm.archivedDateTime";
    private static final String ARCHIVED_BY_PATH = METADATA_FIELD + ".calm.archivedBy";
    /** Hub-internal: counts metadata patches, so that two patches of one item cannot lose each other's change. */
    private static final String REVISION_PATH = METADATA_FIELD + ".calm.revision";
    private static final String PROPOSAL_PATH = METADATA_FIELD + ".calm." + ProposalWrites.KEY;
    private static final int MAX_PATCH_ATTEMPTS = 5;
    private static final Bson NOT_ARCHIVED = Filters.ne(STATUS_PATH, ArchiveStatus.ARCHIVED.name());

    /** The version every resource is created with. */
    public static final String INITIAL_VERSION = "1.0.0";

    private final MongoCollection<Document> headerCollection;
    private final MongoCollection<Document> versionCollection;
    private final String idField;
    private final String resourceLabel;
    private final VersionScheme versionScheme;
    private final String discriminatorField;
    private final String discriminatorValue;
    private final WriteStamper stamper;

    private static final Bson STAMP_PROJECTION = Projections.include(WriteStamp.CREATION_DATE_TIME_FIELD,
            WriteStamp.CREATED_BY_FIELD, WriteStamp.UPDATE_DATE_TIME_FIELD, WriteStamp.UPDATED_BY_FIELD);

    /**
     * @param headerCollection  the existing per-type collection, now holding headers
     *                          (e.g. {@code architectures})
     * @param versionCollection the new sibling version collection
     *                          (e.g. {@code architectureVersions})
     * @param idField           the type's numeric id field (e.g. {@code architectureId})
     * @param resourceLabel     human-readable type name, used only to synthesise a
     *                          display name when a header has none (e.g. {@code Architecture})
     * @param stamper           gives the writer and time that each write records (#3912)
     */
    public MongoVersionDocumentStore(MongoCollection<Document> headerCollection,
                                     MongoCollection<Document> versionCollection,
                                     String idField,
                                     String resourceLabel,
                                     WriteStamper stamper) {
        this(headerCollection, versionCollection, idField, resourceLabel, VersionScheme.SEMANTIC, stamper);
    }

    /**
     * @param versionScheme how this type spells and ranks its versions. Every type but
     *                      ADR uses {@link VersionScheme#SEMANTIC}; ADR's revisions are
     *                      integers, which must be stored verbatim and ordered numerically
     *                      — see {@link VersionScheme}.
     */
    public MongoVersionDocumentStore(MongoCollection<Document> headerCollection,
                                     MongoCollection<Document> versionCollection,
                                     String idField,
                                     String resourceLabel,
                                     VersionScheme versionScheme,
                                     WriteStamper stamper) {
        this(headerCollection, versionCollection, idField, resourceLabel, versionScheme, null, null, stamper);
    }

    /**
     * Creates a store whose records include a fixed discriminator.
     *
     * <p>The discriminator lets resource types share a collection without widening a
     * query beyond their own records. Existing callers use the constructor without it.</p>
     */
    public MongoVersionDocumentStore(MongoCollection<Document> headerCollection,
                                     MongoCollection<Document> versionCollection,
                                     String idField,
                                     String resourceLabel,
                                     String discriminatorField,
                                     String discriminatorValue,
                                     WriteStamper stamper) {
        this(headerCollection, versionCollection, idField, resourceLabel, VersionScheme.SEMANTIC,
                discriminatorField, discriminatorValue, stamper);
    }

    private MongoVersionDocumentStore(MongoCollection<Document> headerCollection,
                                      MongoCollection<Document> versionCollection,
                                      String idField,
                                      String resourceLabel,
                                      VersionScheme versionScheme,
                                      String discriminatorField,
                                      String discriminatorValue,
                                      WriteStamper stamper) {
        this.headerCollection = headerCollection;
        this.versionCollection = versionCollection;
        this.idField = idField;
        this.resourceLabel = resourceLabel;
        this.versionScheme = versionScheme;
        this.discriminatorField = discriminatorField;
        this.discriminatorValue = discriminatorValue;
        this.stamper = stamper;
    }

    /**
     * @return {@code true} if the resource exists, regardless of how many versions
     * (including none) have been written for it.
     */
    public boolean headerExists(String namespace, int resourceId) {
        return headerCollection.find(headerFilter(namespace, resourceId))
                .projection(Projections.include("_id"))
                .first() != null;
    }

    /**
     * Inserts the header that makes a resource exist, with a zero version count, empty
     * metadata and the creation stamp.
     *
     * <p>A plain insert with no duplicate-key retry: unlike the old shape — where
     * concurrent first-writes to a new namespace raced to create the shared namespace
     * document (see {@link MongoUpsertPush}) — {@code resourceId} comes from the
     * atomic counter before this is called, so there is no race to lose.</p>
     */
    public void createHeader(String namespace, int resourceId, String name, String description) {
        try {
            headerCollection.insertOne(newHeader(namespace, resourceId, name, description, Map.of()));
        } catch (MongoWriteException e) {
            LOG.error("Failed to create header [namespace={}, {}={}]", namespace, idField, resourceId, e);
            throw MongoWriteFailures.toStorageWriteException(e);
        }
    }

    /**
     * As {@link #createHeader}, with {@code extraFields} added to the header, for a type that
     * keeps a type-specific field under its own unique index (ADR's slug).
     *
     * @return {@code false} if a unique index refused the header; the caller decides what
     * that means.
     */
    public boolean createHeaderIfUnique(String namespace, int resourceId, String name, String description,
                                        Map<String, Object> extraFields) {
        try {
            headerCollection.insertOne(newHeader(namespace, resourceId, name, description, extraFields));
            return true;
        } catch (MongoWriteException e) {
            if (e.getError().getCategory() == ErrorCategory.DUPLICATE_KEY) {
                return false;
            }
            LOG.error("Failed to create header [namespace={}, {}={}]", namespace, idField, resourceId, e);
            throw MongoWriteFailures.toStorageWriteException(e);
        }
    }

    private Document newHeader(String namespace, int resourceId, String name, String description,
                               Map<String, Object> extraFields) {
        Document header = new Document(NAMESPACE_FIELD, namespace)
                .append(idField, resourceId)
                .append(NAME_FIELD, name)
                .append(DESCRIPTION_FIELD, description)
                .append(VERSION_COUNT_FIELD, 0)
                .append(METADATA_FIELD, new Document());
        header.putAll(createdFields(stamper.stamp()));
        header.putAll(extraFields);
        addDiscriminator(header);
        return header;
    }

    /**
     * Removes a header, used to compensate a resource creation whose first version write
     * failed.
     *
     * <p>The old shape pushed the resource and its first version in one document write, so
     * a failure left nothing behind. Splitting them means a failed version write can strand
     * a header that no API can remove — this is a narrower operation than
     * {@link #deleteResource}, the general-purpose delete — and it would show up in listings
     * and search with {@code versionCount: 0} forever.</p>
     *
     * <p>Not a general-purpose delete: nothing else calls this, and it deliberately does not
     * touch the version collection, because the only caller has just failed to write the
     * one version that could exist.</p>
     */
    public void deleteHeader(String namespace, int resourceId) {
        try {
            headerCollection.deleteOne(headerFilter(namespace, resourceId));
        } catch (MongoException e) {
            // Best-effort: the caller is already failing, and reporting this instead would
            // replace a real write failure with a misleading one.
            LOG.warn("Failed to remove the header after a failed first version write "
                    + "[namespace={}, {}={}] — it may be left with no versions",
                    namespace, idField, resourceId, e);
        }
    }

    /**
     * Deletes a resource entirely: its header and every version document. This is the
     * general-purpose delete backing a DELETE endpoint — unlike {@link #deleteHeader}, a
     * failure here is translated and thrown rather than swallowed, and the version
     * collection is cleared too.
     *
     * <p>Versions are removed before the header, not after: if the version delete fails,
     * the header is still there as evidence the resource exists, rather than leaving
     * unreachable version documents behind under a header that's already gone.</p>
     *
     * @return {@code true} if a header was actually deleted, {@code false} if none existed
     * at this (namespace, resourceId) — lets the caller distinguish "already gone" from
     * "removed".
     */
    public boolean deleteResource(String namespace, int resourceId) {
        try {
            versionCollection.deleteMany(headerFilter(namespace, resourceId));
            DeleteResult result = headerCollection.deleteOne(headerFilter(namespace, resourceId));
            return result.getDeletedCount() > 0;
        } catch (MongoException e) {
            LOG.error("Failed to delete resource [namespace={}, {}={}]", namespace, idField, resourceId, e);
            throw StorageWriteException.writeFailed(e);
        }
    }

    /**
     * Removes one version document, leaving the header and every other version in place.
     *
     * <p>Narrower than {@link #deleteResource}: the caller is promotion, which removes a
     * snapshot once its release version is published. The snapshot may not exist — the
     * release may have been published without one — so an absent version is a {@code false}
     * return, not an exception.</p>
     *
     * <p>Decrements the header's {@code versionCount} when, and only when, it actually
     * deleted. {@link #createVersion} and {@link #upsertVersion} both increment on insert;
     * without the matching decrement the count drifts permanently high and disagrees with
     * {@link #listVersions}.</p>
     *
     * @return {@code true} if a version document was removed.
     */
    public boolean deleteVersion(String namespace, int resourceId, String version) {
        String canonicalVersion = versionScheme.canonicalise(version);
        boolean deleted;
        try {
            DeleteResult result = versionCollection.deleteOne(
                    versionFilter(namespace, resourceId, canonicalVersion));
            deleted = result.getDeletedCount() > 0;
        } catch (MongoException e) {
            LOG.error("Failed to delete version [namespace={}, {}={}, version={}]",
                    namespace, idField, resourceId, canonicalVersion, e);
            throw StorageWriteException.writeFailed(e);
        }
        if (deleted) {
            decrementVersionCount(namespace, resourceId);
        }
        return deleted;
    }

    /**
     * Writes the first version of a newly created resource, removing the header again if
     * that fails, so a half-created resource never survives the request.
     *
     * <p>This lives here rather than in each store because it is the {@link #createVersion}
     * / {@link #deleteHeader} pair used correctly, and getting it wrong is not recoverable:
     * there is no delete endpoint for any of these types, so a header stranded with
     * {@code versionCount: 0} stays visible in listings and search permanently. Each store
     * having its own copy meant a fix applied to one and missed in another, with nothing to
     * flag the difference.</p>
     *
     * <p>The {@code !created} branch looks impossible and is treated as a genuine failure
     * anyway: {@code resourceId} has just been allocated from the counter, so nothing should
     * already hold its version 1.0.0. If something does — a rewound counter, a restored
     * database — reporting success would return 201 for content that was never stored.</p>
     */
    public void createFirstVersion(String namespace, int resourceId, Document content) {
        createFirstVersion(namespace, resourceId, INITIAL_VERSION, content);
    }

    /**
     * As {@link #createFirstVersion(String, int, Document)}, for a type whose first version is not
     * {@code 1.0.0}. ADR numbers its revisions from an integer supplied by the caller, so it
     * needs the same compensation with a different version string — not a second copy of it.
     */
    public void createFirstVersion(String namespace, int resourceId, String version, Document content) {
        boolean created;
        try {
            created = createVersion(namespace, resourceId, version, content);
        } catch (RuntimeException e) {
            deleteHeader(namespace, resourceId);
            throw e;
        }
        if (!created) {
            deleteHeader(namespace, resourceId);
            throw StorageWriteException.writeFailed(new IllegalStateException(
                    "Version " + version + " already exists for newly allocated "
                            + idField + " " + resourceId + " in namespace " + namespace));
        }
    }

    /**
     * Writes a version that must not already exist.
     *
     * @return {@code false} if that version is already present — the caller decides
     * which domain exception that means. Never overwrites.
     */
    public boolean createVersion(String namespace, int resourceId, String version, Document content) {
        String canonicalVersion = versionScheme.canonicalise(version);
        WriteStamp stamp = stamper.stamp();
        Document versionDocument = new Document(NAMESPACE_FIELD, namespace)
                .append(idField, resourceId)
                .append(VERSION_FIELD, canonicalVersion)
                .append(CONTENT_FIELD, content)
                .append(METADATA_FIELD, newVersionMetadata());
        versionDocument.putAll(createdFields(stamp));
        addDiscriminator(versionDocument);
        try {
            versionCollection.insertOne(versionDocument);
        } catch (MongoWriteException e) {
            if (e.getError().getCategory() == ErrorCategory.DUPLICATE_KEY) {
                return false;
            }
            // Log identifying fields only — the content can be megabytes.
            LOG.error("Failed to create version [namespace={}, {}={}, version={}]",
                    namespace, idField, resourceId, canonicalVersion, e);
            throw MongoWriteFailures.toStorageWriteException(e);
        }
        recordVersionWrite(namespace, resourceId, stamp, true);
        return true;
    }

    /**
     * Writes a version whether or not it already exists, for the update-in-place path.
     *
     * <p>Updates {@code content} and the update stamp, deliberately leaving any {@code metadata} on an
     * existing version document untouched — overwriting the whole document would
     * silently discard per-version metadata (the field reserved for document archiving).
     * Metadata is initialised to empty only when this call is the one that inserts.</p>
     *
     * <p>Because this path can <em>create</em> a version rather than only overwrite one,
     * it increments the header's {@code versionCount} when — and only when — it actually
     * inserted; otherwise the count would drift permanently low.</p>
     */
    public void upsertVersion(String namespace, int resourceId, String version, Document content) {
        // Canonical before the filter is built, so an upsert-insert derives its stored
        // version field from the canonical form via the filter's equality conditions.
        String canonicalVersion = versionScheme.canonicalise(version);
        WriteStamp stamp = stamper.stamp();
        ProposalWrites.Proposal proposal = ProposalWrites.current();
        List<Bson> updates = new ArrayList<>(List.of(
                Updates.set(CONTENT_FIELD, content),
                Updates.set(WriteStamp.UPDATE_DATE_TIME_FIELD, stamp.dateTime()),
                Updates.set(WriteStamp.UPDATED_BY_FIELD, stamp.by()),
                Updates.setOnInsert(WriteStamp.CREATION_DATE_TIME_FIELD, stamp.dateTime()),
                Updates.setOnInsert(WriteStamp.CREATED_BY_FIELD, stamp.by())));
        // One update writes the content and the proposal key, so a concurrent write cannot leave the key of another
        // write. A write that is not a proposal sets it to null, which a read takes as absent, as Nitrite does.
        updates.add(Updates.set(PROPOSAL_PATH, proposal == null ? null : new Document(proposal.asMap())));
        boolean inserted;
        try {
            Bson filter = versionFilter(namespace, resourceId, canonicalVersion);
            UpdateResult result = versionCollection.updateOne(filter, Updates.combine(updates), new UpdateOptions().upsert(true));
            inserted = result.getUpsertedId() != null;
        } catch (MongoWriteException e) {
            LOG.error("Failed to write version [namespace={}, {}={}, version={}]",
                    namespace, idField, resourceId, canonicalVersion, e);
            throw MongoWriteFailures.toStorageWriteException(e);
        }
        // Outside the try, matching createVersion: the header write is best-effort follow-up
        // work once the version is stored, not part of the write being translated above.
        recordVersionWrite(namespace, resourceId, stamp, inserted);
    }

    /**
     * Overwrites the header's {@code name} and {@code description}.
     *
     * <p>Exists because writing a version also renames the resource: the old shape set
     * both fields in the same atomic update that wrote the version content, so the API
     * lets a version write change the display name. Preserved deliberately, including
     * the fact that a {@code null} name overwrites a real one — see the bug noted
     * against {@code ArchitectureRequest}, which validates neither field.</p>
     *
     * <p><b>Call this after the version write succeeds, never before.</b> The old shape
     * did both in one update, so a rejected create — the version already exists — left
     * the name untouched. Calling this first would rename on a request that then fails
     * with a 409, which no caller expects.</p>
     *
     * <p>Unlike {@link #recordVersionWrite}, a failure here is translated and thrown
     * rather than swallowed: this is user-supplied data, not a derived counter, so
     * silently dropping a rename is a wrong answer rather than a stale display number.
     * The cost is that the atomicity the old shape had is genuinely gone — a failure
     * here reports an error for a version that was in fact stored.</p>
     */
    public void updateHeaderDetails(String namespace, int resourceId, String name, String description) {
        try {
            UpdateResult result = headerCollection.updateOne(headerFilter(namespace, resourceId),
                    Updates.combine(Updates.set(NAME_FIELD, name), Updates.set(DESCRIPTION_FIELD, description),
                            updatedFields(stamper.stamp())));
            if (result.getMatchedCount() == 0) {
                LOG.warn("No header to update details on [namespace={}, {}={}]", namespace, idField, resourceId);
            }
        } catch (MongoWriteException e) {
            LOG.error("Failed to update header details [namespace={}, {}={}]", namespace, idField, resourceId, e);
            throw MongoWriteFailures.toStorageWriteException(e);
        }
    }

    /**
     * Updates the header's {@code name} and {@code description}, ignoring either that is
     * {@code null} or blank.
     *
     * <p>The counterpart to {@link #updateHeaderDetails}, and the difference between them
     * is a real behavioural difference between resource types rather than a style choice.
     * Architecture's old shape {@code $set} both fields unconditionally, so a version write
     * carrying no name wiped the stored one; Pattern's guarded them, so it never had that
     * bug. Both are preserved exactly, which needs two operations.</p>
     *
     * <p>If both values are absent this writes nothing at all, rather than issuing an
     * update that would set two fields to the values they already hold.</p>
     */
    public void updatePresentHeaderDetails(String namespace, int resourceId, String name, String description) {
        List<Bson> updates = new ArrayList<>();
        if (isPresent(name)) {
            updates.add(Updates.set(NAME_FIELD, name));
        }
        if (isPresent(description)) {
            updates.add(Updates.set(DESCRIPTION_FIELD, description));
        }
        if (updates.isEmpty()) {
            return;
        }
        updates.add(updatedFields(stamper.stamp()));
        try {
            UpdateResult result = headerCollection.updateOne(
                    headerFilter(namespace, resourceId), Updates.combine(updates));
            if (result.getMatchedCount() == 0) {
                LOG.warn("No header to update details on [namespace={}, {}={}]", namespace, idField, resourceId);
            }
        } catch (MongoWriteException e) {
            LOG.error("Failed to update header details [namespace={}, {}={}]", namespace, idField, resourceId, e);
            throw MongoWriteFailures.toStorageWriteException(e);
        }
    }

    private static boolean isPresent(String value) {
        return value != null && !value.isBlank();
    }

    /**
     * @return the stored content for one version, or {@code null} if that version
     * (or the resource) doesn't exist.
     */
    public Document getVersion(String namespace, int resourceId, String version) {
        Document versionDocument = versionCollection
                .find(versionFilter(namespace, resourceId, versionScheme.canonicalise(version))).first();
        return versionDocument == null ? null : versionDocument.get(CONTENT_FIELD, Document.class);
    }

    /**
     * @return every version of one resource, ordered by this store's version comparator.
     * Empty means "no versions written" — <em>not</em> "no such resource"; ask
     * {@link #headerExists} to tell those apart. Sorted in memory rather than by the
     * database because semantic ordering isn't expressible as a Mongo sort, which is
     * safe given the version count per resource is small.
     */
    public List<String> listVersions(String namespace, int resourceId) {
        return listVersions(namespace, resourceId, true);
    }

    /**
     * As {@link #listVersions(String, int)}. Without {@code includeArchived} it leaves out each version that is
     * archived itself, and every version of an archived document.
     */
    public List<String> listVersions(String namespace, int resourceId, boolean includeArchived) {
        Bson filter = headerFilter(namespace, resourceId);
        if (!includeArchived) {
            Document header = headerCollection.find(filter).projection(Projections.include(METADATA_FIELD)).first();
            if (header != null && stateOf(header).status() == ArchiveStatus.ARCHIVED) {
                return new ArrayList<>();
            }
            filter = Filters.and(filter, NOT_ARCHIVED);
        }
        List<String> versions = new ArrayList<>();
        versionCollection.find(filter)
                .projection(Projections.include(VERSION_FIELD))
                .forEach(document -> versions.add(document.getString(VERSION_FIELD)));
        versions.sort(versionScheme.order());
        return versions;
    }

    /**
     * @return the stamps of one version, with {@code null} fields for a version stored before Hub recorded them, or
     * {@code null} if that version (or the resource) doesn't exist.
     */
    public WriteStamps getVersionStamps(String namespace, int resourceId, String version) {
        Document versionDocument = versionCollection
                .find(versionFilter(namespace, resourceId, versionScheme.canonicalise(version)))
                .projection(STAMP_PROJECTION)
                .first();
        return versionDocument == null ? null : stampsOf(versionDocument);
    }

    /**
     * @return the stamps of every version of one resource, keyed by version, in this store's version order. Reads only
     * the version and stamp fields, never the content.
     */
    public Map<String, WriteStamps> listVersionStamps(String namespace, int resourceId) {
        Map<String, WriteStamps> stamps = new HashMap<>();
        versionCollection.find(headerFilter(namespace, resourceId))
                .projection(Projections.fields(Projections.include(VERSION_FIELD), STAMP_PROJECTION))
                .forEach(document -> stamps.put(document.getString(VERSION_FIELD), stampsOf(document)));
        Map<String, WriteStamps> ordered = new LinkedHashMap<>();
        stamps.keySet().stream().sorted(versionScheme.order()).forEach(version -> ordered.put(version, stamps.get(version)));
        return ordered;
    }

    private static WriteStamps stampsOf(Document document) {
        return new WriteStamps(document.getString(WriteStamp.CREATION_DATE_TIME_FIELD),
                document.getString(WriteStamp.CREATED_BY_FIELD), document.getString(WriteStamp.UPDATE_DATE_TIME_FIELD),
                document.getString(WriteStamp.UPDATED_BY_FIELD));
    }

    /**
     * @return the highest-ranking version of one resource, or {@code null} if it has none.
     *
     * <p>Resolved by listing and ranking in memory rather than by a database sort, because
     * the ordering is type-specific and not expressible as a Mongo sort — the stored values
     * are strings, so the database would rank {@code 10} below {@code 2}. Only the version
     * field is projected, so the cost is bounded by the number of versions, not their
     * content.</p>
     *
     * <p>Exists for ADR, whose summary and read paths are defined in terms of the latest
     * revision. ADR 0001 decided against caching a latest-version pointer on the header, so
     * this recomputes it; that decision is unchanged.</p>
     */
    public String getLatestVersion(String namespace, int resourceId) {
        List<String> versions = listVersions(namespace, resourceId);
        return versions.isEmpty() ? null : versions.get(versions.size() - 1);
    }

    /**
     * @return the content of the highest-ranking version, or {@code null} if the resource has
     * no versions. Two reads: one to rank the versions, one to fetch the winner's content.
     */
    public Document getLatestVersionContent(String namespace, int resourceId) {
        String latest = getLatestVersion(namespace, resourceId);
        return latest == null ? null : getVersion(namespace, resourceId, latest);
    }

    /**
     * @return how many resources of this type exist in a namespace.
     *
     * <p>Counts header documents and nothing else. Every other type's summary is built
     * entirely from its header, so a caller wanting only a count can size the summary list
     * for free — but ADR's summary carries the latest revision's title and status, which
     * costs two further reads and a parse per resource. Callers that want a number rather
     * than a list should not pay that, and this is how they avoid it.</p>
     *
     * <p>{@code namespace} is the prefix of the unique {@code (namespace, id)} index the
     * migration creates, so this is answered from the index without fetching documents.</p>
     */
    public int countHeaders(String namespace) {
        return countHeaders(namespace, true);
    }

    /** As {@link #countHeaders(String)}. Without {@code includeArchived} it leaves out the archived documents. */
    public int countHeaders(String namespace, boolean includeArchived) {
        return (int) headerCollection.countDocuments(headersOf(namespace, includeArchived));
    }

    /**
     * Lists resource summaries for a namespace, applying the paging window at the
     * database with {@code skip}/{@code limit}.
     *
     * <p>No {@code $slice} projection is involved: that existed to page into an array
     * field inside a single shared document, and headers are now one document per
     * resource. Sorted by id so the window is stable — an unsorted Mongo query has no
     * defined order, which would make paging return overlapping or missing rows.</p>
     */
    public List<NamespaceResourceSummary> listSummariesPaged(String namespace, PageRequest page) {
        return listSummariesPaged(namespace, page, true);
    }

    /** As {@link #listSummariesPaged(String, PageRequest)}, leaving out archived documents unless asked. */
    public List<NamespaceResourceSummary> listSummariesPaged(String namespace, PageRequest page,
                                                             boolean includeArchived) {
        FindIterable<Document> headers = headerCollection.find(headersOf(namespace, includeArchived))
                .sort(Sorts.ascending(idField));
        if (page.offset() != null) {
            headers = headers.skip(page.normalizedOffset());
        }
        if (page.limit() != null) {
            headers = headers.limit(page.limit());
        }
        List<NamespaceResourceSummary> summaries = new ArrayList<>();
        headers.forEach(header -> summaries.add(toSummary(header)));
        return summaries;
    }

    private NamespaceResourceSummary toSummary(Document header) {
        Integer resourceId = header.getInteger(idField);
        String name = header.getString(NAME_FIELD);
        String description = header.getString(DESCRIPTION_FIELD);
        Integer versionCount = header.getInteger(VERSION_COUNT_FIELD);
        NamespaceResourceSummary summary = new NamespaceResourceSummary(
                name == null ? resourceLabel + " " + resourceId : name,
                description == null ? "" : description,
                resourceId,
                versionCount == null ? 0 : versionCount);
        summary.setStamps(WriteStamps.ofNullable(header.getString(WriteStamp.CREATION_DATE_TIME_FIELD),
                header.getString(WriteStamp.CREATED_BY_FIELD), header.getString(WriteStamp.UPDATE_DATE_TIME_FIELD),
                header.getString(WriteStamp.UPDATED_BY_FIELD)));
        return summary;
    }

    /**
     * Keeps the header in step with a version write: the update stamp always, and the
     * denormalised {@code versionCount} when the write inserted a version. One update, so
     * the two cannot disagree. Best-effort by design: it is always called <em>after</em> the
     * version document is durably stored, so neither a miss nor a failed write is worth
     * failing the caller's write over.
     *
     * <p>A miss means the header is gone while its versions aren't — a real inconsistency
     * worth surfacing. A driver failure means the count write itself didn't land. Both
     * leave the same footprint ADR 0001 already accepts for a crash between the two
     * writes: the count is understated until corrected, which is a display number off by
     * one rather than lost or corrupted content.</p>
     *
     * <p>Deliberately swallows {@link MongoException} rather than translating it like the
     * version writes do. Propagating it — classified or not — would report failure for a
     * version that <em>was</em> written, and a caller retrying that "failure" would then
     * be told the version already exists.</p>
     */
    private void recordVersionWrite(String namespace, int resourceId, WriteStamp stamp, boolean inserted) {
        Bson update = inserted
                ? Updates.combine(Updates.inc(VERSION_COUNT_FIELD, 1), updatedFields(stamp))
                : updatedFields(stamp);
        try {
            UpdateResult result = headerCollection.updateOne(headerFilter(namespace, resourceId), update);
            if (result.getMatchedCount() == 0) {
                LOG.warn("Wrote a version with no matching header to record it on [namespace={}, {}={}] — "
                        + "the header's versionCount and update stamp are now stale", namespace, idField, resourceId);
            }
        } catch (MongoException e) {
            LOG.warn("Failed to record a version write on its header [namespace={}, {}={}] — "
                    + "the header's versionCount and update stamp are now stale", namespace, idField, resourceId, e);
        }
    }

    /**
     * Undoes {@link #recordVersionWrite}, called only after a version document has
     * actually been deleted. Best-effort, matching {@link #recordVersionWrite}: a
     * derived counter must not fail a delete that already succeeded.
     *
     * <p>Filtered to {@code versionCount > 0} so the {@code $inc(-1)} can never go negative.</p>
     */
    private void decrementVersionCount(String namespace, int resourceId) {
        try {
            Bson filter = Filters.and(headerFilter(namespace, resourceId), Filters.gt(VERSION_COUNT_FIELD, 0));
            UpdateResult result = headerCollection.updateOne(filter, Updates.inc(VERSION_COUNT_FIELD, -1));
            // No match could mean "already at zero" (fine) or "no header" (warn) - check which.
            if (result.getMatchedCount() == 0
                    && headerCollection.countDocuments(headerFilter(namespace, resourceId)) == 0) {
                LOG.warn("Deleted a version with no matching header to count it [namespace={}, {}={}] — "
                        + "versionCount for this resource is now overstated", namespace, idField, resourceId);
            }
        } catch (MongoException e) {
            LOG.warn("Failed to decrement versionCount after deleting a version [namespace={}, {}={}] — "
                    + "versionCount for this resource is now overstated", namespace, idField, resourceId, e);
        }
    }

    /**
     * @return the metadata of a document, or {@code null} if it does not exist. The archive date and user are the
     * document's own.
     */
    public ItemMetadata getHeaderMetadata(String namespace, int resourceId) {
        Document header = headerCollection.find(headerFilter(namespace, resourceId))
                .projection(Projections.include(METADATA_FIELD)).first();
        return header == null ? null : ItemMetadata.ofDocument(stateOf(header));
    }

    /**
     * @return the metadata of a version, or {@code null} if it does not exist. The archive date and user are the
     * earlier of the version's own and its document's.
     */
    public ItemMetadata getVersionMetadata(String namespace, int resourceId, String version) {
        Document versionDocument = versionCollection
                .find(versionFilter(namespace, resourceId, versionScheme.canonicalise(version)))
                .projection(Projections.include(METADATA_FIELD)).first();
        if (versionDocument == null) {
            return null;
        }
        Document header = headerCollection.find(headerFilter(namespace, resourceId))
                .projection(Projections.include(METADATA_FIELD)).first();
        return ItemMetadata.ofVersion(stateOf(versionDocument), header == null ? MetadataState.EMPTY : stateOf(header));
    }

    /**
     * Applies a patch to the metadata of a document. It leaves the update stamp alone: a metadata patch is not a
     * content write (#3912).
     *
     * @return {@code false} if the document does not exist
     */
    public boolean patchHeaderMetadata(String namespace, int resourceId, MetadataPatch patch) {
        return patchMetadata(headerCollection, headerFilter(namespace, resourceId), patch);
    }

    /** As {@link #patchHeaderMetadata}, for one version. */
    public boolean patchVersionMetadata(String namespace, int resourceId, String version, MetadataPatch patch) {
        return patchMetadata(versionCollection,
                versionFilter(namespace, resourceId, versionScheme.canonicalise(version)), patch);
    }

    /**
     * Reads, merges in memory and writes back only if the revision is the one that was read, so a concurrent patch
     * is never lost. After {@value #MAX_PATCH_ATTEMPTS} lost races it throws {@link MetadataConflictException}.
     */
    private boolean patchMetadata(MongoCollection<Document> collection, Bson filter, MetadataPatch patch) {
        for (int attempt = 0; attempt < MAX_PATCH_ATTEMPTS; attempt++) {
            Document stored = collection.find(filter).projection(Projections.include(METADATA_FIELD)).first();
            if (stored == null) {
                return false;
            }
            WriteStamp now = stamper.stamp();
            MetadataState next = stateOf(stored).apply(patch, now.dateTime(), now.by());
            Long revision = revisionOf(stored);
            Bson sameRevision = revision == null
                    ? Filters.exists(REVISION_PATH, false)
                    : Filters.eq(REVISION_PATH, revision);
            try {
                UpdateResult result = collection.updateOne(Filters.and(filter, sameRevision),
                        Updates.combine(metadataUpdates(next), Updates.inc(REVISION_PATH, 1)));
                if (result.getMatchedCount() > 0) {
                    return true;
                }
            } catch (MongoWriteException e) {
                LOG.error("Failed to patch metadata", e);
                throw MongoWriteFailures.toStorageWriteException(e);
            }
        }
        throw new MetadataConflictException(MAX_PATCH_ATTEMPTS);
    }

    private static Bson metadataUpdates(MetadataState state) {
        List<Bson> updates = new ArrayList<>();
        updates.add(state.status() == ArchiveStatus.ARCHIVED
                ? Updates.set(STATUS_PATH, ArchiveStatus.ARCHIVED.name())
                : Updates.unset(STATUS_PATH));
        updates.add(state.user().isEmpty() ? Updates.unset(USER_PATH) : Updates.set(USER_PATH, new Document(state.user())));
        if (state.archivedDateTime() == null) {
            updates.add(Updates.unset(ARCHIVED_AT_PATH));
            updates.add(Updates.unset(ARCHIVED_BY_PATH));
        } else {
            updates.add(Updates.set(ARCHIVED_AT_PATH, state.archivedDateTime()));
            updates.add(Updates.set(ARCHIVED_BY_PATH, state.archivedBy()));
        }
        return Updates.combine(updates);
    }

    /** The metadata of a new version: empty, or the proposal that it saves (#4048). */
    private static Document newVersionMetadata() {
        ProposalWrites.Proposal proposal = ProposalWrites.current();
        return proposal == null ? new Document()
                : new Document("calm", new Document(ProposalWrites.KEY, new Document(proposal.asMap())));
    }

    private static MetadataState stateOf(Document document) {
        Document metadata = document.get(METADATA_FIELD, Document.class);
        if (metadata == null) {
            return MetadataState.EMPTY;
        }
        Document calm = metadata.get("calm", Document.class);
        Document user = metadata.get("user", Document.class);
        return new MetadataState(ArchiveStatus.ofStored(metadata.getString("status")),
                user == null ? Map.of() : new LinkedHashMap<>(user),
                calm == null ? null : calm.getString("archivedDateTime"),
                calm == null ? null : calm.getString("archivedBy"),
                calm == null || calm.get(ProposalWrites.KEY, Document.class) == null
                        ? null : new LinkedHashMap<>(calm.get(ProposalWrites.KEY, Document.class)));
    }

    private static Long revisionOf(Document document) {
        Document metadata = document.get(METADATA_FIELD, Document.class);
        Document calm = metadata == null ? null : metadata.get("calm", Document.class);
        Object revision = calm == null ? null : calm.get("revision");
        return revision instanceof Number number ? number.longValue() : null;
    }

    /** @return the ids of the documents of a namespace that are archived themselves */
    public Set<Integer> archivedHeaderIds(String namespace) {
        Set<Integer> ids = new HashSet<>();
        headerCollection.find(Filters.and(namespaceFilter(namespace), Filters.eq(STATUS_PATH, ArchiveStatus.ARCHIVED.name())))
                .projection(Projections.include(idField))
                .forEach(header -> {
                    Integer id = header.getInteger(idField);
                    if (id != null) {
                        ids.add(id);
                    }
                });
        return ids;
    }

    private Bson headersOf(String namespace, boolean includeArchived) {
        return includeArchived ? namespaceFilter(namespace) : Filters.and(namespaceFilter(namespace), NOT_ARCHIVED);
    }

    private static Document createdFields(WriteStamp stamp) {
        return new Document(WriteStamp.CREATION_DATE_TIME_FIELD, stamp.dateTime())
                .append(WriteStamp.CREATED_BY_FIELD, stamp.by())
                .append(WriteStamp.UPDATE_DATE_TIME_FIELD, stamp.dateTime())
                .append(WriteStamp.UPDATED_BY_FIELD, stamp.by());
    }

    private static Bson updatedFields(WriteStamp stamp) {
        return Updates.combine(
                Updates.set(WriteStamp.UPDATE_DATE_TIME_FIELD, stamp.dateTime()),
                Updates.set(WriteStamp.UPDATED_BY_FIELD, stamp.by()));
    }

    private Bson headerFilter(String namespace, int resourceId) {
        return withDiscriminator(Filters.eq(NAMESPACE_FIELD, namespace), Filters.eq(idField, resourceId));
    }

    private Bson versionFilter(String namespace, int resourceId, String version) {
        return withDiscriminator(Filters.eq(NAMESPACE_FIELD, namespace),
                Filters.eq(idField, resourceId),
                Filters.eq(VERSION_FIELD, version));
    }

    private Bson namespaceFilter(String namespace) {
        return withDiscriminator(Filters.eq(NAMESPACE_FIELD, namespace));
    }

    private Bson withDiscriminator(Bson... filters) {
        if (discriminatorField == null) {
            return Filters.and(filters);
        }
        Bson[] filtersWithDiscriminator = java.util.Arrays.copyOf(filters, filters.length + 1);
        filtersWithDiscriminator[filters.length] = Filters.eq(discriminatorField, discriminatorValue);
        return Filters.and(filtersWithDiscriminator);
    }

    private void addDiscriminator(Document document) {
        if (discriminatorField != null) {
            document.append(discriminatorField, discriminatorValue);
        }
    }
}
