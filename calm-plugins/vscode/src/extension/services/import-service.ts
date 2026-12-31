// SPDX-FileCopyrightText: 2026 CalmStudio Contributors
//
// SPDX-License-Identifier: Apache-2.0

import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs/promises';
import AdmZip from 'adm-zip';
import {
    runImportCommand,
    getImportDestination,
    assertBundleSize,
    assertEntryCount,
    assertSafeEntryPath,
    MAX_BUNDLE_BYTES,
    type ImportCommandOptions,
    type ImportResult as CoreImportResult,
    type ZipReader,
    type ZipEntry,
} from '@finos/calm-shared/bundle';

export interface ImportOptions {
    zipPath?: string;
}

export interface ImportResult {
    extractedPath: string;
    fileCount: number;
    entryPoint?: string;
}

export interface CalmManifest {
    generatedAt: string;
    entryPoint: string;
    fileCount: number;
    files: Array<{
        path: string;
        sha256: string;
        size: number;
    }>;
}

// VSCode-compatible ZipReader implementation using adm-zip
class VSCodeZipReader implements ZipReader {
    private archive: AdmZip;

    constructor(archivePath: string) {
        this.archive = new AdmZip(archivePath);
        // Before getEntries, which makes an object for each entry, and then counts folders that are not entries.
        assertEntryCount(this.archive.getEntryCount());
    }

    getEntries(): ZipEntry[] {
        return this.archive.getEntries().map((entry: import('adm-zip').IZipEntry) => ({
            entryName: entry.entryName,
            isDirectory: entry.isDirectory,
            // adm-zip stops at the declared size, except for an entry that is stored without compression.
            size: Math.max(entry.header.size, entry.header.compressedSize),
            getData: () => entry.getData(),
        }));
    }
}

export class ImportService {
    private log: vscode.OutputChannel;

    constructor(outputChannel: vscode.OutputChannel) {
        this.log = outputChannel;
    }

    /**
     * Import a CALM architecture bundle
     */
    async importBundle(options: ImportOptions = {}): Promise<ImportResult> {
        this.log.appendLine('[Import] Starting import bundle process');

        // Get ZIP path if not provided
        const zipPath = options.zipPath ?? await this.promptForZipFile();
        if (!zipPath) {
            throw new ImportCancelledError('Import cancelled by user');
        }

        this.log.appendLine(`[Import] Importing from: ${zipPath}`);

        // Validate ZIP
        const { manifest, zipReader } = await this.validateAndGetManifest(zipPath);
        this.log.appendLine(`[Import] Valid manifest found, entry point: ${manifest.entryPoint}`);

        // Prompt for extraction directory
        const extractDir = await this.promptForExtractionDir();

        // Core extracts into <extractDir>/<zip name>, and refuses a folder that exists
        const destination = getImportDestination(zipPath, extractDir);
        const directoryName = await this.exists(destination)
            ? await this.promptForDirectoryName(zipPath, extractDir, path.basename(destination))
            : undefined;

        // Run import using shared core
        const importOptions: ImportCommandOptions = {
            inputPath: zipPath,
            outputDir: extractDir,
            directoryName,
            verbose: false,
        };

        const coreResult: CoreImportResult = await runImportCommand(
            importOptions,
            zipReader,
            {
                log: (level: string, msg: string) => this.log.appendLine(`[Import] ${level}: ${msg}`),
                info: (msg: string) => this.log.appendLine(`[Import] ${msg}`),
                warn: (msg: string) => this.log.appendLine(`[Import] warn: ${msg}`),
                debug: (msg: string) => this.log.appendLine(`[Import] debug: ${msg}`),
                error: (msg: string) => this.log.appendLine(`[Import] error: ${msg}`),
            }
        );

        // Open the imported architecture
        await this.openImportedArchitecture(coreResult.destinationPath, manifest);

        return {
            extractedPath: coreResult.destinationPath,
            fileCount: coreResult.fileCount,
            entryPoint: manifest.entryPoint,
        };
    }

    /**
     * Prompt user to select a ZIP file
     */
    private async promptForZipFile(): Promise<string | undefined> {
        const uris = await vscode.window.showOpenDialog({
            canSelectMany: false,
            filters: {
                'CALM Bundle': ['zip'],
                'All Files': ['*'],
            },
            title: 'Select CALM Bundle to Import',
        });

        return uris?.[0]?.fsPath;
    }

    /**
     * Prompt user for extraction directory
     */
    private async promptForExtractionDir(): Promise<string> {
        const workspaceRoot = this.getWorkspaceRoot();
        const uris = await vscode.window.showOpenDialog({
            canSelectFiles: false,
            canSelectFolders: true,
            canSelectMany: false,
            defaultUri: vscode.Uri.file(workspaceRoot),
            title: 'Select Folder to Extract CALM Bundle',
        });

        const uri = uris?.[0];
        if (!uri) {
            throw new ImportCancelledError('Import cancelled by user');
        }

        return uri.fsPath;
    }

    /**
     * Prompt user for the name of a new folder, because the default one exists
     */
    private async promptForDirectoryName(zipPath: string, extractDir: string, existing: string): Promise<string> {
        const name = await vscode.window.showInputBox({
            title: 'Import CALM Bundle',
            prompt: `"${existing}" already exists. Enter a name for a new folder.`,
            value: existing,
            ignoreFocusOut: true,
            validateInput: async (value) => {
                try {
                    const destination = getImportDestination(zipPath, extractDir, value);
                    return await this.exists(destination) ? `"${value}" already exists.` : undefined;
                } catch (err) {
                    return err instanceof Error ? err.message : String(err);
                }
            },
        });
        if (name === undefined) {
            throw new ImportCancelledError('Import cancelled by user');
        }
        return name;
    }

    /**
     * Validate ZIP and extract manifest. The import uses the same reader, because the file can change.
     */
    private async validateAndGetManifest(zipPath: string): Promise<{ manifest: CalmManifest; zipReader: ZipReader }> {
        const stats = await fs.stat(zipPath).catch(() => undefined);
        if (!stats) {
            throw new Error(`ZIP file not found: ${zipPath}`);
        }
        // adm-zip reads the whole archive into memory.
        if (stats.size > MAX_BUNDLE_BYTES) {
            throw new Error(`The CALM bundle is too large: ${zipPath}`);
        }

        // Check it's a .zip file
        if (!zipPath.toLowerCase().endsWith('.zip')) {
            throw new Error('Import file must be a .zip archive');
        }

        // Read and validate manifest
        let manifest: CalmManifest;
        let zipReader: ZipReader;
        try {
            zipReader = new VSCodeZipReader(zipPath);
            const entries = zipReader.getEntries();
            assertBundleSize(entries);
            const manifestEntry = entries.find((entry) => entry.entryName === 'manifest.json');

            if (!manifestEntry) {
                throw new Error('Invalid CALM bundle: manifest.json not found');
            }

            manifest = JSON.parse(manifestEntry.getData().toString()) as CalmManifest;
        } catch (err) {
            if (err instanceof Error && err.message.includes('manifest.json')) {
                throw err;
            }
            throw new Error(`Failed to read CALM bundle: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
        }

        // Validate manifest structure
        if (!manifest.entryPoint) {
            throw new Error('Invalid CALM bundle: manifest.json missing entryPoint');
        }

        if (!Array.isArray(manifest.files)) {
            throw new Error('Invalid CALM bundle: manifest.json missing files array');
        }

        return { manifest, zipReader };
    }

    /** The architectures that the manifest lists, as safe paths relative to the bundle root. */
    private listedArchitectures(manifest: CalmManifest): string[] {
        return manifest.files
            .map((file) => file?.path)
            .filter((entry): entry is string => typeof entry === 'string' && /\.(calm|architecture)\.json$/.test(entry))
            .filter((entry) => {
                try {
                    assertSafeEntryPath(entry);
                    return true;
                } catch {
                    this.log.appendLine(`[Import] Ignoring unsafe manifest path: ${entry}`);
                    return false;
                }
            })
            .sort();
    }

    /**
     * Open the imported architecture in the editor
     */
    private async openImportedArchitecture(extractDir: string, manifest: CalmManifest): Promise<void> {
        // The entry point is often a generated index.md, so look for the architecture itself.
        const architectures = this.listedArchitectures(manifest);
        let chosen: string | undefined;
        if (architectures.includes(manifest.entryPoint)) {
            chosen = manifest.entryPoint;
        } else if (architectures.length === 1) {
            chosen = architectures[0];
        } else if (architectures.length > 1) {
            chosen = await vscode.window.showQuickPick(architectures, { title: 'Select the architecture to open' });
            if (!chosen) return;
        }

        if (!chosen) {
            this.log.appendLine('[Import] No architecture file found to open');
            await vscode.commands.executeCommand('revealInExplorer', vscode.Uri.file(extractDir));
            return;
        }

        const archPath = path.resolve(extractDir, chosen);
        this.log.appendLine(`[Import] Opening imported architecture: ${archPath}`);
        const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(archPath));
        await vscode.window.showTextDocument(doc);

        const openInCanvas = await vscode.window.showInformationMessage(
            'Open imported architecture in CALM Canvas?',
            'Yes',
            'No'
        );
        if (openInCanvas === 'Yes') {
            await vscode.commands.executeCommand('calm.openCanvas', vscode.Uri.file(archPath));
        }
    }

    /** True for a dangling symbolic link too, because the import cannot create a folder there. */
    private async exists(target: string): Promise<boolean> {
        try {
            await fs.lstat(target);
            return true;
        } catch (err) {
            if ((err as NodeJS.ErrnoException).code === 'ENOENT') return false;
            throw err;
        }
    }

    private getWorkspaceRoot(): string {
        const folders = vscode.workspace.workspaceFolders;
        if (folders && folders.length > 0) {
            return folders[0]!.uri.fsPath;
        }
        return process.cwd();
    }
}

export class ImportCancelledError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'ImportCancelledError';
    }
}
