import path from 'path';
import fs from 'node:fs';
import { ZipArchive } from 'archiver';
import { initLogger } from '@finos/calm-shared';
import {
    runExportCommand as runExportCommandCore,
    type ExportCommandOptions,
    type DiscoveryResult,
    discoverDependencies,
    extractMarkdownReferences,
    extractJsonReferences,
    computeCommonBaseDir,
    computeZipEntryNames,
    type ExportManifest,
    type ManifestFileEntry,
} from '@finos/calm-shared/bundle';

// Re-export for tests and consumers
export {
    discoverDependencies,
    extractMarkdownReferences,
    extractJsonReferences,
    computeCommonBaseDir,
    computeZipEntryNames,
    type ExportCommandOptions,
    type DiscoveryResult,
    type ExportManifest,
    type ManifestFileEntry,
};

/**
 * Bundles a CALM architecture and all of its discoverable OKF documentation,
 * building blocks, and other local assets into a single zip archive. Files are stored
 * relative to their common base directory. No absolute paths from the machine running
 * the export are recorded, and a
 * `manifest.json` recording each file's sha256 hash is added to the archive.
 */
export async function runExportCommand(options: ExportCommandOptions): Promise<void> {
    const logger = initLogger(options.verbose, 'calm-export');
    const entryPath = path.resolve(options.entryPath);

    if (!fs.existsSync(entryPath) ||
        !(fs.statSync(entryPath).isDirectory() ||
            (path.basename(entryPath) === 'index.md' && fs.lstatSync(entryPath).isFile()))) {
        logger.error(`Export input must be an existing directory or index.md file: ${options.entryPath}`);
        process.exit(1);
    }

    try {
        await runExportCommandCore(options, (format, opts) => new ZipArchive(opts), logger);
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        logger.error('An error occurred while exporting the CALM architecture: ' + message);
        if (err instanceof Error && err.stack) logger.debug(err.stack);
        process.exit(1);
    }
}
