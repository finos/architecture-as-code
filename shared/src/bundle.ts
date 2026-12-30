// Node-only entry for bundle export/import and the network path check. Keeps consumers such as the
// VSCode extension from pulling in the full barrel (docify, playwright, spectral).
export { refuseNetworkPath } from './document-loader/request-guards.js';
export {
    runExportCommand,
    runExportCommandSimple,
    discoverDependencies,
    extractMarkdownReferences,
    extractJsonReferences,
    computeCommonBaseDir,
    computeZipEntryNames,
    type ExportCommandOptions,
    type ExportManifest,
    type ManifestFileEntry,
    type DiscoveryResult,
    type SimpleZipArchive,
} from './commands/export/export-core.js';
export {
    runImportCommand,
    getImportDestination,
    assertBundleSize,
    assertEntryCount,
    assertSafeEntryPath,
    MAX_BUNDLE_BYTES,
    type ImportCommandOptions,
    type ImportResult,
    type ZipEntry,
    type ZipReader,
} from './commands/import/import-core.js';
export type { Logger } from './logger.js';
