import AdmZip from 'adm-zip';
import fs from 'node:fs';
import path from 'node:path';
import { initLogger } from '@finos/calm-shared';
import {
    runImportCommand as runImportCommandCore,
    type ImportCommandOptions,
    type ImportResult,
    getImportDestination,
    assertSafeEntryPath,
    type ZipEntry,
    type ZipReader,
} from '@finos/calm-shared/bundle';

// Re-export for tests and consumers
export { getImportDestination, assertSafeEntryPath, type ImportCommandOptions, type ImportResult };

class AdmZipReader implements ZipReader {
    private archive: AdmZip;

    constructor(archivePath: string) {
        this.archive = new AdmZip(archivePath);
    }

    getEntries(): ZipEntry[] {
        return this.archive.getEntries().map(entry => ({
            entryName: entry.entryName,
            isDirectory: entry.isDirectory,
            getData: () => entry.getData(),
        }));
    }
}

export function runImportCommand(options: ImportCommandOptions): ImportResult {
    const logger = initLogger(options.verbose, 'calm-import');
    const archivePath = path.resolve(options.inputPath);

    if (!fs.existsSync(archivePath) || !fs.statSync(archivePath).isFile()) {
        throw new Error(`Import archive not found: ${options.inputPath}`);
    }
    if (!archivePath.toLowerCase().endsWith('.zip')) {
        throw new Error(`Import input must be a .zip file: ${options.inputPath}`);
    }

    const zipReader = new AdmZipReader(archivePath);
    return runImportCommandCore(options, zipReader, logger);
}
