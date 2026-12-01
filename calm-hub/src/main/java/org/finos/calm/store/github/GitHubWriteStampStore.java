package org.finos.calm.store.github;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.inject.Typed;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.WriteStamps;
import org.finos.calm.store.WriteStampStore;
import org.finos.calm.store.util.StampedFamily;

import java.util.Map;

/** GitHub mode has no Hub writes, so it records no stamps. */
@ApplicationScoped
@Typed(GitHubWriteStampStore.class)
public class GitHubWriteStampStore implements WriteStampStore {

    @Override
    public WriteStamps getVersionStamps(StampedFamily family, String subtype, String namespace, ResourceId id,
                                        String version) {
        return WriteStamps.NONE;
    }

    @Override
    public Map<String, WriteStamps> getVersionStamps(StampedFamily family, String subtype, String namespace,
                                                     ResourceId id) {
        return Map.of();
    }
}
