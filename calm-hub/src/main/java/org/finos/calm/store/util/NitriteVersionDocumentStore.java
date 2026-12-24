package org.finos.calm.store.util;

import org.dizitart.no2.collection.Document;
import org.dizitart.no2.exceptions.UniqueConstraintException;
import org.dizitart.no2.collection.NitriteCollection;
import org.dizitart.no2.common.tuples.Pair;
import org.dizitart.no2.exceptions.NitriteException;
import org.dizitart.no2.filters.Filter;
import org.finos.calm.domain.WriteStamps;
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
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.locks.ReadWriteLock;
import java.util.concurrent.locks.ReentrantReadWriteLock;

import static org.dizitart.no2.filters.FluentFilter.where;

/**
 * NitriteDB counterpart to {@link MongoVersionDocumentStore}: one <em>header</em>
 * document per {@code (namespace, resourceId)}, one <em>version</em> document per
 * {@code (namespace, resourceId, version)}. See
 * {@code calm-hub/decisions/0001-versioned-artefact-storage.md}.
 *
 * <h2>Why this isn't a mirror image of the Mongo helper</h2>
 * Two deliberate differences, both forced by the backend rather than chosen:
 * <ul>
 *   <li><b>Uniqueness is enforced here, not by the database.</b> CalmHub creates no
 *       Nitrite indexes at all, so there is no unique constraint to make a duplicate
 *       write fail. {@link #createVersion} therefore checks before writing, holding
 *       the write lock across both — which is genuinely safe, rather than a
 *       check-then-act race, because Nitrite is a single-process embedded store and
 *       this lock serialises every write through it. Note the lock is per <em>instance</em>,
 *       so that holds only while one instance owns writes to a given collection pair. It
 *       does today; {@code NitriteSearchStore} constructs a second instance over
 *       {@code adrs}/{@code adrVersions} but only reads through it. Adding a write path
 *       through a second instance would silently drop the guarantee, since there is no
 *       database constraint underneath to catch it. The Mongo helper can instead
 *       write optimistically and translate a {@code DUPLICATE_KEY} error, because
 *       there a shared database arbitrates between separate application instances.</li>
 *   <li><b>Content is stored as a JSON string</b>, not a parsed document, matching
 *       what the existing Nitrite stores already do.</li>
 * </ul>
 *
 * <h2>Locking</h2>
 * A single store-wide {@link ReentrantReadWriteLock}, matching the existing Nitrite
 * stores. Narrowing it is a possible optimisation but not a correctness fix — note
 * that any narrower lock must still serialise writes to the same
 * {@code (namespace, resourceId, version)}, or the uniqueness guarantee above stops
 * holding.
 *
 * <h2>Version spelling</h2>
 * Every method taking a {@code version} canonicalises it on entry via
 * {@link CanonicalVersion}, so the several spellings the API accepts address one
 * document rather than one each. Any method added here that takes a version must do
 * the same — and it matters more here than in the Mongo helper, since there is no
 * unique index to fall back on at all.
 */
public class NitriteVersionDocumentStore {

    private static final Logger LOG = LoggerFactory.getLogger(NitriteVersionDocumentStore.class);

    static final String NAMESPACE_FIELD = "namespace";
    static final String VERSION_FIELD = "version";
    static final String CONTENT_FIELD = "content";
    static final String NAME_FIELD = "name";
    static final String DESCRIPTION_FIELD = "description";
    static final String VERSION_COUNT_FIELD = "versionCount";
    static final String METADATA_FIELD = "metadata";

    /** The version every resource is created with. */
    public static final String INITIAL_VERSION = "1.0.0";

    private final NitriteCollection headerCollection;
    private final NitriteCollection versionCollection;
    private final String idField;
    private final String resourceLabel;
    private final VersionScheme versionScheme;
    private final String discriminatorField;
    private final String discriminatorValue;
    private final WriteStamper stamper;
    private final ReadWriteLock lock = new ReentrantReadWriteLock();

    /**
     * @param headerCollection  the existing per-type collection, now holding headers
     * @param versionCollection the new sibling version collection
     * @param idField           the type's numeric id field (e.g. {@code architectureId})
     * @param resourceLabel     human-readable type name, used only to synthesise a
     *                          display name when a header has none
     * @param stamper           gives the writer and time that each write records (#3912)
     */
    public NitriteVersionDocumentStore(NitriteCollection headerCollection,
                                       NitriteCollection versionCollection,
                                       String idField,
                                       String resourceLabel,
                                       WriteStamper stamper) {
        this(headerCollection, versionCollection, idField, resourceLabel, VersionScheme.SEMANTIC, stamper);
    }

    /**
     * @param versionScheme how this type spells and ranks its versions. See
     *                      {@link VersionScheme}.
     */
    public NitriteVersionDocumentStore(NitriteCollection headerCollection,
                                       NitriteCollection versionCollection,
                                       String idField,
                                       String resourceLabel,
                                       VersionScheme versionScheme,
                                       WriteStamper stamper) {
        this(headerCollection, versionCollection, idField, resourceLabel, versionScheme, null, null, stamper);
    }

    /** Creates a store whose records include a fixed discriminator. */
    public NitriteVersionDocumentStore(NitriteCollection headerCollection,
                                       NitriteCollection versionCollection,
                                       String idField,
                                       String resourceLabel,
                                       String discriminatorField,
                                       String discriminatorValue,
                                       WriteStamper stamper) {
        this(headerCollection, versionCollection, idField, resourceLabel, VersionScheme.SEMANTIC,
                discriminatorField, discriminatorValue, stamper);
    }

    private NitriteVersionDocumentStore(NitriteCollection headerCollection,
                                        NitriteCollection versionCollection,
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
        lock.readLock().lock();
        try {
            return headerCollection.find(headerFilter(namespace, resourceId)).firstOrNull() != null;
        } finally {
            lock.readLock().unlock();
        }
    }

    /** Inserts the header that makes a resource exist, with a zero version count and the creation stamp. */
    public void createHeader(String namespace, int resourceId, String name, String description) {
        WriteStamp stamp = stamper.stamp();
        lock.writeLock().lock();
        try {
            Document header = Document.createDocument()
                    .put(NAMESPACE_FIELD, namespace)
                    .put(idField, resourceId)
                    .put(NAME_FIELD, name)
                    .put(DESCRIPTION_FIELD, description)
                    .put(VERSION_COUNT_FIELD, 0)
                    .put(METADATA_FIELD, Document.createDocument());
            putCreatedFields(header, stamp);
            addDiscriminator(header);
            headerCollection.insert(header);
        } finally {
            lock.writeLock().unlock();
        }
    }

    /**
     * As {@link #createHeader}, with {@code extraFields} added to the header. See
     * {@link MongoVersionDocumentStore#createHeaderIfUnique}.
     *
     * @return {@code false} if a unique index refused the header
     */
    public boolean createHeaderIfUnique(String namespace, int resourceId, String name, String description,
                                        Map<String, Object> extraFields) {
        lock.writeLock().lock();
        try {
            headerCollection.insert(newHeader(namespace, resourceId, name, description, extraFields));
            return true;
        } catch (UniqueConstraintException e) {
            return false;
        } finally {
            lock.writeLock().unlock();
        }
    }

    private Document newHeader(String namespace, int resourceId, String name, String description,
                               Map<String, Object> extraFields) {
        Document header = Document.createDocument()
                .put(NAMESPACE_FIELD, namespace)
                .put(idField, resourceId)
                .put(NAME_FIELD, name)
                .put(DESCRIPTION_FIELD, description)
                .put(VERSION_COUNT_FIELD, 0)
                .put(METADATA_FIELD, Document.createDocument());
        putCreatedFields(header, stamper.stamp());
        extraFields.forEach(header::put);
        addDiscriminator(header);
        return header;
    }

    /**
     * Removes a header, used to compensate a resource creation whose first version write
     * failed. See {@link MongoVersionDocumentStore#deleteHeader} for why this exists.
     */
    public void deleteHeader(String namespace, int resourceId) {
        lock.writeLock().lock();
        try {
            headerCollection.remove(headerFilter(namespace, resourceId));
        } catch (NitriteException e) {
            LOG.warn("Failed to remove the header after a failed first version write "
                    + "[namespace={}, {}={}] — it may be left with no versions",
                    namespace, idField, resourceId, e);
        } finally {
            lock.writeLock().unlock();
        }
    }

    /**
     * Deletes a resource entirely: its header and every version document, under a single
     * write lock so no concurrent read observes a header with no versions or vice versa.
     * See {@link MongoVersionDocumentStore#deleteResource} — this is the general-purpose
     * delete backing a DELETE endpoint, unlike {@link #deleteHeader}.
     *
     * @return {@code true} if a header was actually removed, {@code false} if none existed.
     */
    public boolean deleteResource(String namespace, int resourceId) {
        lock.writeLock().lock();
        try {
            Filter filter = headerFilter(namespace, resourceId);
            Document header = headerCollection.find(filter).firstOrNull();
            if (header == null) {
                return false;
            }
            // Materialize matches before removing — mutating the collection while its
            // cursor is still being iterated is unsafe.
            List<Document> versions = new ArrayList<>();
            for (Document versionDocument : versionCollection.find(filter)) {
                versions.add(versionDocument);
            }
            for (Document versionDocument : versions) {
                versionCollection.remove(versionDocument);
            }
            headerCollection.remove(header);
            return true;
        } finally {
            lock.writeLock().unlock();
        }
    }

    /**
     * Removes one version document, leaving the header and every other version in place.
     * See {@link MongoVersionDocumentStore#deleteVersion} — the reasoning for the absent-version
     * return and the versionCount decrement is the same on both backends.
     *
     * <p>Held under the write lock so no concurrent read sees the version gone while the
     * header still counts it.</p>
     */
    public boolean deleteVersion(String namespace, int resourceId, String version) {
        String canonicalVersion = versionScheme.canonicalise(version);
        lock.writeLock().lock();
        try {
            Filter filter = versionFilter(namespace, resourceId, canonicalVersion);
            Document existing = versionCollection.find(filter).firstOrNull();
            if (existing == null) {
                return false;
            }
            versionCollection.remove(existing);
            decrementVersionCount(namespace, resourceId);
            return true;
        } finally {
            lock.writeLock().unlock();
        }
    }

    /**
     * Writes the first version of a newly created resource, removing the header again if
     * that fails. See {@link MongoVersionDocumentStore#createFirstVersion} — the reasoning
     * for owning this here, and for treating {@code !created} as a real failure, is the
     * same on both backends.
     *
     * <p>Deliberately not held under a single write lock across both steps. Each call it
     * makes takes the lock itself, and widening that would mean holding the store-wide
     * write lock across a compensating delete for no gain: the resource id has just been
     * allocated and is not yet visible to any other caller.</p>
     */
    public void createFirstVersion(String namespace, int resourceId, String content) {
        createFirstVersion(namespace, resourceId, INITIAL_VERSION, content);
    }

    /**
     * As {@link #createFirstVersion(String, int, String)}, for a type whose first version is not
     * {@code 1.0.0}. ADR numbers its revisions from an integer supplied by the caller, so it
     * needs the same compensation with a different version string — not a second copy of it.
     */
    public void createFirstVersion(String namespace, int resourceId, String version, String content) {
        createFirstVersionContent(namespace, resourceId, version, content);
    }

    /** Writes the first version when the stored content is a Nitrite document. */
    public void createFirstVersion(String namespace, int resourceId, String version, Document content) {
        createFirstVersionContent(namespace, resourceId, version, content);
    }

    private void createFirstVersionContent(String namespace, int resourceId, String version, Object content) {
        boolean created;
        try {
            created = createVersionContent(namespace, resourceId, version, content);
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
     * <p>The existence check and the insert both happen under the write lock, so no
     * concurrent caller can slip between them — see the class javadoc on why that
     * substitutes for a database constraint here.</p>
     *
     * @return {@code false} if that version is already present. Never overwrites.
     */
    public boolean createVersion(String namespace, int resourceId, String version, String content) {
        return createVersionContent(namespace, resourceId, version, content);
    }

    /** Writes an immutable version whose content is a Nitrite document. */
    public boolean createVersion(String namespace, int resourceId, String version, Document content) {
        return createVersionContent(namespace, resourceId, version, content);
    }

    private boolean createVersionContent(String namespace, int resourceId, String version, Object content) {
        String canonicalVersion = versionScheme.canonicalise(version);
        WriteStamp stamp = stamper.stamp();
        lock.writeLock().lock();
        try {
            if (versionCollection.find(versionFilter(namespace, resourceId, canonicalVersion)).firstOrNull() != null) {
                return false;
            }
            Document versionDocument = Document.createDocument()
                    .put(NAMESPACE_FIELD, namespace)
                    .put(idField, resourceId)
                    .put(VERSION_FIELD, canonicalVersion)
                    .put(CONTENT_FIELD, content)
                    .put(METADATA_FIELD, newVersionMetadata());
            putCreatedFields(versionDocument, stamp);
            addDiscriminator(versionDocument);
            versionCollection.insert(versionDocument);
            recordVersionWrite(namespace, resourceId, stamp, true);
            return true;
        } finally {
            lock.writeLock().unlock();
        }
    }

    /**
     * Writes a version whether or not it already exists, for the update-in-place path.
     *
     * <p>Replaces {@code content} and the update stamp on an existing version document while leaving its
     * {@code metadata} intact — overwriting wholesale would silently discard
     * per-version metadata. When no such version exists this inserts one, and only
     * then increments the header's {@code versionCount}, since this path can create
     * as well as overwrite.</p>
     */
    public void upsertVersion(String namespace, int resourceId, String version, String content) {
        String canonicalVersion = versionScheme.canonicalise(version);
        WriteStamp stamp = stamper.stamp();
        lock.writeLock().lock();
        try {
            Filter filter = versionFilter(namespace, resourceId, canonicalVersion);
            Document existing = versionCollection.find(filter).firstOrNull();
            if (existing == null) {
                Document versionDocument = Document.createDocument()
                        .put(NAMESPACE_FIELD, namespace)
                        .put(idField, resourceId)
                        .put(VERSION_FIELD, canonicalVersion)
                        .put(CONTENT_FIELD, content)
                        .put(METADATA_FIELD, newVersionMetadata());
                putCreatedFields(versionDocument, stamp);
                addDiscriminator(versionDocument);
                versionCollection.insert(versionDocument);
                recordVersionWrite(namespace, resourceId, stamp, true);
                return;
            }
            existing.put(CONTENT_FIELD, content);
            putUpdatedFields(existing, stamp);
            setProposal(existing);
            versionCollection.update(filter, existing);
            recordVersionWrite(namespace, resourceId, stamp, false);
        } finally {
            lock.writeLock().unlock();
        }
    }

    /** The metadata of a new version: empty, or the proposal that it saves (#4048). */
    private static Document newVersionMetadata() {
        ProposalWrites.Proposal proposal = ProposalWrites.current();
        Document metadata = Document.createDocument();
        if (proposal != null) {
            metadata.put("calm", Document.createDocument().put(ProposalWrites.KEY, proposalDocument(proposal)));
        }
        return metadata;
    }

    /** Sets or removes {@code metadata.calm.proposal} of an overwritten version, and keeps its other metadata. */
    private static void setProposal(Document version) {
        ProposalWrites.Proposal proposal = ProposalWrites.current();
        Document metadata = version.get(METADATA_FIELD, Document.class);
        Document calm = metadata == null ? null : metadata.get("calm", Document.class);
        if (proposal == null) {
            if (calm != null && calm.get(ProposalWrites.KEY) != null) {
                // An update merges nested documents, so a removed key is written as null, as patchMetadata does.
                calm.put(ProposalWrites.KEY, null);
                metadata.put("calm", calm);
                version.put(METADATA_FIELD, metadata);
            }
            return;
        }
        if (metadata == null) {
            metadata = Document.createDocument();
        }
        if (calm == null) {
            calm = Document.createDocument();
        }
        Document written = proposalDocument(proposal);
        Document earlier = calm.get(ProposalWrites.KEY, Document.class);
        if (earlier != null) {
            // An update merges nested documents, so a key that only the earlier proposal has is written as null.
            // Otherwise a reviewed save would keep the conversation of a change that Hub applied.
            for (Pair<String, Object> field : earlier) {
                if (!written.containsKey(field.getFirst())) {
                    written.put(field.getFirst(), null);
                }
            }
        }
        calm.put(ProposalWrites.KEY, written);
        metadata.put("calm", calm);
        version.put(METADATA_FIELD, metadata);
    }

    private static Document proposalDocument(ProposalWrites.Proposal proposal) {
        Document document = Document.createDocument();
        proposal.asMap().forEach(document::put);
        return document;
    }

    /**
     * Overwrites the header's {@code name} and {@code description}. See
     * {@link MongoVersionDocumentStore#updateHeaderDetails} for why this operation
     * exists, why a {@code null} is allowed to overwrite a real value, and why it must
     * be called only after the version write succeeds.
     */
    public void updateHeaderDetails(String namespace, int resourceId, String name, String description) {
        lock.writeLock().lock();
        try {
            Filter filter = headerFilter(namespace, resourceId);
            Document header = headerCollection.find(filter).firstOrNull();
            if (header == null) {
                LOG.warn("No header to update details on [namespace={}, {}={}]", namespace, idField, resourceId);
                return;
            }
            header.put(NAME_FIELD, name);
            header.put(DESCRIPTION_FIELD, description);
            putUpdatedFields(header, stamper.stamp());
            headerCollection.update(filter, header);
        } finally {
            lock.writeLock().unlock();
        }
    }

    /**
     * Updates the header's {@code name} and {@code description}, ignoring either that is
     * {@code null} or blank. See {@link MongoVersionDocumentStore#updatePresentHeaderDetails}
     * for why this exists alongside {@link #updateHeaderDetails}.
     */
    public void updatePresentHeaderDetails(String namespace, int resourceId, String name, String description) {
        if (!isPresent(name) && !isPresent(description)) {
            return;
        }
        lock.writeLock().lock();
        try {
            Filter filter = headerFilter(namespace, resourceId);
            Document header = headerCollection.find(filter).firstOrNull();
            if (header == null) {
                LOG.warn("No header to update details on [namespace={}, {}={}]", namespace, idField, resourceId);
                return;
            }
            if (isPresent(name)) {
                header.put(NAME_FIELD, name);
            }
            if (isPresent(description)) {
                header.put(DESCRIPTION_FIELD, description);
            }
            putUpdatedFields(header, stamper.stamp());
            headerCollection.update(filter, header);
        } finally {
            lock.writeLock().unlock();
        }
    }

    private static boolean isPresent(String value) {
        return value != null && !value.isBlank();
    }

    /**
     * @return the stamps of one version, with {@code null} fields for a version stored before Hub recorded them, or
     * {@code null} if that version (or the resource) doesn't exist.
     */
    public WriteStamps getVersionStamps(String namespace, int resourceId, String version) {
        String canonicalVersion = versionScheme.canonicalise(version);
        lock.readLock().lock();
        try {
            Document versionDocument = versionCollection.find(versionFilter(namespace, resourceId, canonicalVersion))
                    .firstOrNull();
            return versionDocument == null ? null : stampsOf(versionDocument);
        } finally {
            lock.readLock().unlock();
        }
    }

    /** @return the stamps of every version of one resource, keyed by version, in this store's version order. */
    public Map<String, WriteStamps> listVersionStamps(String namespace, int resourceId) {
        Map<String, WriteStamps> stamps = new HashMap<>();
        lock.readLock().lock();
        try {
            for (Document versionDocument : versionCollection.find(headerFilter(namespace, resourceId))) {
                stamps.put(versionDocument.get(VERSION_FIELD, String.class), stampsOf(versionDocument));
            }
        } finally {
            lock.readLock().unlock();
        }
        Map<String, WriteStamps> ordered = new LinkedHashMap<>();
        stamps.keySet().stream().sorted(versionScheme.order()).forEach(version -> ordered.put(version, stamps.get(version)));
        return ordered;
    }

    /**
     * @return the stored content for one version, or {@code null} if that version
     * (or the resource) doesn't exist.
     *
     * <p>Content that is present but not a string is reported the same way as absent
     * content. The typed accessor {@code get(key, String.class)} casts, so reading a
     * document whose {@code content} is a number or a nested document would throw a
     * {@code ClassCastException} out of the store and surface as a 500. The old
     * per-type stores guarded this with an {@code instanceof String} check and
     * returned their version-not-found exception, giving a 404; that guard was
     * dropped in the port and is restored here. A malformed stored document is not a
     * version the caller can read, and 404 says so without claiming the server broke.</p>
     */
    public String getVersion(String namespace, int resourceId, String version) {
        lock.readLock().lock();
        try {
            Document versionDocument = versionCollection
                    .find(versionFilter(namespace, resourceId, versionScheme.canonicalise(version))).firstOrNull();
            if (versionDocument == null) {
                return null;
            }
            Object content = versionDocument.get(CONTENT_FIELD);
            return content instanceof String stored ? stored : null;
        } finally {
            lock.readLock().unlock();
        }
    }

    /** Returns document-valued content for one version, or {@code null}. */
    public Document getDocumentVersion(String namespace, int resourceId, String version) {
        lock.readLock().lock();
        try {
            Document versionDocument = versionCollection
                    .find(versionFilter(namespace, resourceId, versionScheme.canonicalise(version))).firstOrNull();
            if (versionDocument == null) {
                return null;
            }
            Object content = versionDocument.get(CONTENT_FIELD);
            return content instanceof Document stored ? stored : null;
        } finally {
            lock.readLock().unlock();
        }
    }

    /**
     * @return every version of one resource, ordered by this store's version comparator.
     * Empty means "no versions written" — <em>not</em> "no such resource"; ask
     * {@link #headerExists} to tell those apart.
     */
    public List<String> listVersions(String namespace, int resourceId) {
        return listVersions(namespace, resourceId, true);
    }

    /**
     * As {@link #listVersions(String, int)}. Without {@code includeArchived} it leaves out each version that is
     * archived itself, and every version of an archived document.
     */
    public List<String> listVersions(String namespace, int resourceId, boolean includeArchived) {
        lock.readLock().lock();
        try {
            List<String> versions = new ArrayList<>();
            if (!includeArchived) {
                Document header = headerCollection.find(headerFilter(namespace, resourceId)).firstOrNull();
                if (header != null && stateOf(header).status() == ArchiveStatus.ARCHIVED) {
                    return versions;
                }
            }
            for (Document versionDocument : versionCollection.find(headerFilter(namespace, resourceId))) {
                if (includeArchived || stateOf(versionDocument).status() != ArchiveStatus.ARCHIVED) {
                    versions.add(versionDocument.get(VERSION_FIELD, String.class));
                }
            }
            versions.sort(versionScheme.order());
            return versions;
        } finally {
            lock.readLock().unlock();
        }
    }

    /**
     * @return the highest-ranking version of one resource, or {@code null} if it has none.
     * See {@link MongoVersionDocumentStore#getLatestVersion} for why this ranks in memory.
     */
    public String getLatestVersion(String namespace, int resourceId) {
        List<String> versions = listVersions(namespace, resourceId);
        return versions.isEmpty() ? null : versions.get(versions.size() - 1);
    }

    /**
     * @return the content of the highest-ranking version, or {@code null} if the resource has
     * no versions.
     */
    public String getLatestVersionContent(String namespace, int resourceId) {
        String latest = getLatestVersion(namespace, resourceId);
        return latest == null ? null : getVersion(namespace, resourceId, latest);
    }

    /**
     * @return how many resources of this type exist in a namespace. See
     * {@link MongoVersionDocumentStore#countHeaders} for why this exists.
     *
     * <p>A scan rather than an index count — CalmHub creates no Nitrite indexes — but it
     * reads only the small header documents, where sizing an ADR summary list would read
     * and parse every ADR's latest revision content.</p>
     */
    public int countHeaders(String namespace) {
        return countHeaders(namespace, true);
    }

    /** As {@link #countHeaders(String)}. Without {@code includeArchived} it leaves out the archived documents. */
    public int countHeaders(String namespace, boolean includeArchived) {
        lock.readLock().lock();
        try {
            if (includeArchived) {
                return (int) headerCollection.find(namespaceFilter(namespace)).size();
            }
            int count = 0;
            for (Document header : headerCollection.find(namespaceFilter(namespace))) {
                if (stateOf(header).status() != ArchiveStatus.ARCHIVED) {
                    count++;
                }
            }
            return count;
        } finally {
            lock.readLock().unlock();
        }
    }

    /**
     * Lists resource summaries for a namespace.
     *
     * <p>Nitrite has no server-side paging equivalent, so the window is applied in
     * memory after materialising and sorting the namespace's headers — the same
     * approach the existing Nitrite stores take. Sorted by id so the window is
     * stable across calls.</p>
     */
    public List<NamespaceResourceSummary> listSummariesPaged(String namespace, PageRequest page) {
        return listSummariesPaged(namespace, page, true);
    }

    /** As {@link #listSummariesPaged(String, PageRequest)}, leaving out archived documents unless asked. */
    public List<NamespaceResourceSummary> listSummariesPaged(String namespace, PageRequest page,
                                                             boolean includeArchived) {
        lock.readLock().lock();
        try {
            List<Document> headers = new ArrayList<>();
            for (Document header : headerCollection.find(namespaceFilter(namespace))) {
                if (includeArchived || stateOf(header).status() != ArchiveStatus.ARCHIVED) {
                    headers.add(header);
                }
            }
            // Null-safe because the id is read straight off the stored header and a header
            // missing its id field yields a null one. Comparing with Integer.compare unboxes,
            // so a single such document would NPE the whole listing into a 500 — where Mongo,
            // which sorts database-side, returns 200 with that row included. toSummary
            // renders it ("<Type> null"), which is the honest representation of a malformed
            // header.
            //
            // Rendered here but skipped by search (MongoSearchStore/NitriteSearchStore), on
            // purpose: a search hit is a link the caller is expected to follow, so an
            // unaddressable one is worse than absent, while a listing row is informational and
            // showing it is how an operator finds out the bad header exists at all.
            //
            // Nulls first, not last, so the two backends put it in the same place: BSON's
            // sort order ranks Null below every number, so Mongo's ascending sort returns it
            // first. Under paging the difference is visible — nulls last would surface the
            // row on page 1 here and on the final page there, for the same data.
            //
            // Sorted on the stored number, not on the summary's text id, which would put 10 before 8.
            headers.sort(Comparator.comparing((Document header) -> header.get(idField, Integer.class),
                    Comparator.nullsFirst(Comparator.<Integer>naturalOrder())));
            return page.apply(headers.stream().map(this::toSummary).toList());
        } finally {
            lock.readLock().unlock();
        }
    }

    private NamespaceResourceSummary toSummary(Document header) {
        Integer resourceId = header.get(idField, Integer.class);
        String name = header.get(NAME_FIELD, String.class);
        String description = header.get(DESCRIPTION_FIELD, String.class);
        Integer versionCount = header.get(VERSION_COUNT_FIELD, Integer.class);
        NamespaceResourceSummary summary = new NamespaceResourceSummary(
                name == null ? resourceLabel + " " + resourceId : name,
                description == null ? "" : description,
                resourceId,
                versionCount == null ? 0 : versionCount);
        WriteStamps stamps = stampsOf(header);
        summary.setStamps(WriteStamps.NONE.equals(stamps) ? null : stamps);
        return summary;
    }

    private static WriteStamps stampsOf(Document document) {
        return new WriteStamps(document.get(WriteStamp.CREATION_DATE_TIME_FIELD, String.class),
                document.get(WriteStamp.CREATED_BY_FIELD, String.class),
                document.get(WriteStamp.UPDATE_DATE_TIME_FIELD, String.class),
                document.get(WriteStamp.UPDATED_BY_FIELD, String.class));
    }

    /**
     * Keeps the header in step with a version write: the update stamp always, and the
     * denormalised {@code versionCount} when the write inserted a version. Always called
     * with the write lock already held, and always <em>after</em> the version document is
     * stored.
     *
     * <p>Best-effort by design, matching {@code MongoVersionDocumentStore}: neither a
     * missing header nor a failure of the header write itself is worth failing an
     * otherwise-successful write over, since the version content is already stored.
     * Both leave the header stale until corrected — the drift ADR 0001 accepts.</p>
     */
    private void recordVersionWrite(String namespace, int resourceId, WriteStamp stamp, boolean inserted) {
        try {
            Filter filter = headerFilter(namespace, resourceId);
            Document header = headerCollection.find(filter).firstOrNull();
            if (header == null) {
                LOG.warn("Wrote a version with no matching header to record it on [namespace={}, {}={}] — "
                        + "the header's versionCount and update stamp are now stale", namespace, idField, resourceId);
                return;
            }
            if (inserted) {
                Integer current = header.get(VERSION_COUNT_FIELD, Integer.class);
                header.put(VERSION_COUNT_FIELD, (current == null ? 0 : current) + 1);
            }
            putUpdatedFields(header, stamp);
            headerCollection.update(filter, header);
        } catch (NitriteException e) {
            LOG.warn("Failed to record a version write on its header [namespace={}, {}={}] — "
                    + "the header's versionCount and update stamp are now stale", namespace, idField, resourceId, e);
        }
    }

    private static void putCreatedFields(Document document, WriteStamp stamp) {
        document.put(WriteStamp.CREATION_DATE_TIME_FIELD, stamp.dateTime());
        document.put(WriteStamp.CREATED_BY_FIELD, stamp.by());
        putUpdatedFields(document, stamp);
    }

    private static void putUpdatedFields(Document document, WriteStamp stamp) {
        document.put(WriteStamp.UPDATE_DATE_TIME_FIELD, stamp.dateTime());
        document.put(WriteStamp.UPDATED_BY_FIELD, stamp.by());
    }

    /**
     * Undoes {@link #recordVersionWrite}, called only after a version document has
     * actually been removed. Best-effort, matching {@link #recordVersionWrite}: a
     * derived counter must not fail a delete that already succeeded.
     */
    private void decrementVersionCount(String namespace, int resourceId) {
        try {
            Filter filter = headerFilter(namespace, resourceId);
            Document header = headerCollection.find(filter).firstOrNull();
            if (header == null) {
                LOG.warn("Deleted a version with no matching header to count it [namespace={}, {}={}] — "
                        + "versionCount for this resource is now overstated", namespace, idField, resourceId);
                return;
            }
            Integer current = header.get(VERSION_COUNT_FIELD, Integer.class);
            header.put(VERSION_COUNT_FIELD, Math.max(0, (current == null ? 0 : current) - 1));
            headerCollection.update(filter, header);
        } catch (NitriteException e) {
            LOG.warn("Failed to decrement versionCount after deleting a version [namespace={}, {}={}] — "
                    + "versionCount for this resource is now overstated", namespace, idField, resourceId, e);
        }
    }

    /**
     * @return the metadata of a document, or {@code null} if it does not exist. The archive date and user are the
     * document's own.
     */
    public ItemMetadata getHeaderMetadata(String namespace, int resourceId) {
        lock.readLock().lock();
        try {
            Document header = headerCollection.find(headerFilter(namespace, resourceId)).firstOrNull();
            return header == null ? null : ItemMetadata.ofDocument(stateOf(header));
        } finally {
            lock.readLock().unlock();
        }
    }

    /**
     * @return the metadata of a version, or {@code null} if it does not exist. The archive date and user are the
     * earlier of the version's own and its document's.
     */
    public ItemMetadata getVersionMetadata(String namespace, int resourceId, String version) {
        String canonicalVersion = versionScheme.canonicalise(version);
        lock.readLock().lock();
        try {
            Document versionDocument = versionCollection.find(versionFilter(namespace, resourceId, canonicalVersion))
                    .firstOrNull();
            if (versionDocument == null) {
                return null;
            }
            Document header = headerCollection.find(headerFilter(namespace, resourceId)).firstOrNull();
            return ItemMetadata.ofVersion(stateOf(versionDocument),
                    header == null ? MetadataState.EMPTY : stateOf(header));
        } finally {
            lock.readLock().unlock();
        }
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

    private boolean patchMetadata(NitriteCollection collection, Filter filter, MetadataPatch patch) {
        lock.writeLock().lock();
        try {
            Document stored = collection.find(filter).firstOrNull();
            if (stored == null) {
                return false;
            }
            WriteStamp now = stamper.stamp();
            MetadataState current = stateOf(stored);
            MetadataState next = current.apply(patch, now.dateTime(), now.by());
            Document metadata = stored.get(METADATA_FIELD, Document.class);
            if (metadata == null) {
                metadata = Document.createDocument();
            }
            // Nitrite merges the nested documents of an update into the stored ones, so a key that is left out of
            // the update stays stored. A removed value is therefore written as null, which reads back as absent.
            metadata.put("status", next.status() == ArchiveStatus.ARCHIVED ? ArchiveStatus.ARCHIVED.name() : null);
            if (!next.user().equals(current.user())) {
                // Clear it first, so that a key that the patch removed is not merged back in.
                collection.update(filter, Document.createDocument()
                        .put(METADATA_FIELD, Document.createDocument().put("user", null)));
            }
            metadata.put("user", next.user().isEmpty() ? null : toDocument(next.user()));
            Document calm = metadata.get("calm", Document.class);
            if (calm == null) {
                calm = Document.createDocument();
            }
            calm.put("archivedDateTime", next.archivedDateTime());
            calm.put("archivedBy", next.archivedBy());
            metadata.put("calm", calm);
            stored.put(METADATA_FIELD, metadata);
            collection.update(filter, stored);
            return true;
        } catch (NitriteException e) {
            LOG.error("Failed to patch metadata", e);
            throw StorageWriteException.writeFailed(e);
        } finally {
            lock.writeLock().unlock();
        }
    }

    private static MetadataState stateOf(Document document) {
        Document metadata = document.get(METADATA_FIELD, Document.class);
        if (metadata == null) {
            return MetadataState.EMPTY;
        }
        Document user = metadata.get("user", Document.class);
        Document calm = metadata.get("calm", Document.class);
        return new MetadataState(ArchiveStatus.ofStored(metadata.get("status", String.class)),
                user == null ? Map.of() : toMap(user),
                calm == null ? null : calm.get("archivedDateTime", String.class),
                calm == null ? null : calm.get("archivedBy", String.class),
                calm == null || calm.get(ProposalWrites.KEY, Document.class) == null
                        ? null : withoutNulls(toMap(calm.get(ProposalWrites.KEY, Document.class))));
    }

    /** A key that a write cleared with null is absent, as in Mongo. */
    private static Map<String, Object> withoutNulls(Map<String, Object> map) {
        map.values().removeIf(Objects::isNull);
        return map;
    }

    /** A Nitrite document is not a {@link Map}, so nested documents are converted on the way out and in. */
    private static Map<String, Object> toMap(Document document) {
        Map<String, Object> map = new LinkedHashMap<>();
        // Iterating gives the top-level pairs. getFields() would flatten a nested document to dotted paths.
        for (Pair<String, Object> field : document) {
            map.put(field.getFirst(), fromStored(field.getSecond()));
        }
        return map;
    }

    private static Object fromStored(Object value) {
        if (value instanceof Document nested) {
            return toMap(nested);
        }
        if (value instanceof List<?> list) {
            List<Object> converted = new ArrayList<>();
            list.forEach(element -> converted.add(fromStored(element)));
            return converted;
        }
        return value;
    }

    private static Document toDocument(Map<String, Object> map) {
        Document document = Document.createDocument();
        map.forEach((key, value) -> document.put(key, toStored(value)));
        return document;
    }

    @SuppressWarnings("unchecked")
    private static Object toStored(Object value) {
        if (value instanceof Map<?, ?> map) {
            return toDocument((Map<String, Object>) map);
        }
        if (value instanceof List<?> list) {
            List<Object> converted = new ArrayList<>();
            list.forEach(element -> converted.add(toStored(element)));
            return converted;
        }
        return value;
    }

    /** @return the ids of the documents of a namespace that are archived themselves */
    public Set<Integer> archivedHeaderIds(String namespace) {
        lock.readLock().lock();
        try {
            Set<Integer> ids = new HashSet<>();
            for (Document header : headerCollection.find(namespaceFilter(namespace))) {
                Integer id = header.get(idField, Integer.class);
                if (id != null && stateOf(header).status() == ArchiveStatus.ARCHIVED) {
                    ids.add(id);
                }
            }
            return ids;
        } finally {
            lock.readLock().unlock();
        }
    }

    private Filter headerFilter(String namespace, int resourceId) {
        return withDiscriminator(where(NAMESPACE_FIELD).eq(namespace), where(idField).eq(resourceId));
    }

    private Filter versionFilter(String namespace, int resourceId, String version) {
        return withDiscriminator(where(NAMESPACE_FIELD).eq(namespace),
                where(idField).eq(resourceId),
                where(VERSION_FIELD).eq(version));
    }

    private Filter namespaceFilter(String namespace) {
        return withDiscriminator(where(NAMESPACE_FIELD).eq(namespace));
    }

    private Filter withDiscriminator(Filter... filters) {
        if (discriminatorField == null) {
            return filters.length == 1 ? filters[0] : Filter.and(filters);
        }
        Filter[] filtersWithDiscriminator = java.util.Arrays.copyOf(filters, filters.length + 1);
        filtersWithDiscriminator[filters.length] = where(discriminatorField).eq(discriminatorValue);
        return Filter.and(filtersWithDiscriminator);
    }

    private void addDiscriminator(Document document) {
        if (discriminatorField != null) {
            document.put(discriminatorField, discriminatorValue);
        }
    }
}
