package org.finos.calm.store;

import org.finos.calm.domain.exception.SchemaVersionExistsException;

import java.util.List;
import java.util.Map;

public interface CoreSchemaStore {
    List<String> getVersions();
    Map<String, Object> getSchemasForVersion(String version);

    /**
     * Saves the schemas of a new version. An existing version is never changed.
     *
     * @throws SchemaVersionExistsException if the version already exists, also when another request has just created it
     */
    void createSchemaVersion(String version, Map<String, Object> schemas) throws SchemaVersionExistsException;
}
