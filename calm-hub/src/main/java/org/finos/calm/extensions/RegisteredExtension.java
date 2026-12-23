package org.finos.calm.extensions;

import org.finos.calm.domain.extensions.ExtensionManifest;

import java.net.URI;
import java.util.Optional;

/**
 * An enabled extension with its operator settings. The backend URL is for Hub only. {@code appliesProposals} is true
 * when the operator lets Hub apply the extension's chat proposals as snapshot versions (#4108).
 */
public record RegisteredExtension(ExtensionManifest manifest, int order, Optional<URI> backendUrl, ExtensionLimits limits,
                                  boolean sendsIdentity, boolean appliesProposals) {

    public RegisteredExtension(ExtensionManifest manifest, int order, Optional<URI> backendUrl, ExtensionLimits limits) {
        this(manifest, order, backendUrl, limits, true);
    }

    public RegisteredExtension(ExtensionManifest manifest, int order, Optional<URI> backendUrl, ExtensionLimits limits,
                               boolean sendsIdentity) {
        this(manifest, order, backendUrl, limits, sendsIdentity, false);
    }

    public String id() {
        return manifest.id();
    }
}
