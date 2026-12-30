// SPDX-FileCopyrightText: 2026 CalmStudio Contributors
//
// SPDX-License-Identifier: Apache-2.0

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Logger } from '../../logger.js';
import type { ExportManifest } from '../export/export-core.js';

export interface ImportCommandOptions {
    inputPath: string;
    outputDir?: string;
    /** The name of the new folder. Default: the archive name without `.zip`. */
    directoryName?: string;
    verbose: boolean;
}

export interface ImportResult {
    archivePath: string;
    destinationPath: string;
    fileCount: number;
}

/** The names that Git refuses in a tree, because a file system can read them as `.git`. */
const GIT_FOLDER = /(^|\/)(\.git|git~1)[ .]*(:|\/|$)/i;
/** A bare repository needs `HEAD`. */
const GIT_HEAD = /(^|\/)head[ .]*(:|$)/i;

/** Some file systems ignore invisible characters. */
const withoutInvisible = (entryPath: string) => entryPath.replace(/[\p{Cf}\p{DI}]/gu, '');

/** True if the path is a `.git` folder or is in one. Git runs commands that the files there name. */
export function isInGitFolder(filePath: string): boolean {
    return GIT_FOLDER.test(withoutInvisible(filePath.split(path.sep).join('/')));
}

/** True if the path makes a Git repository. Git runs commands that the config of a repository names. A folder path ends with `/`. */
export function isGitRepositoryPath(entryPath: string): boolean {
    return isInGitFolder(entryPath) || GIT_HEAD.test(withoutInvisible(entryPath));
}

function archiveDirectoryName(archivePath: string): string {
    const name = path.basename(archivePath);
    return name.toLowerCase().endsWith('.zip') ? name.slice(0, -4) : name;
}

export function getImportDestination(
    inputPath: string,
    outputDir?: string,
    directoryName = archiveDirectoryName(path.resolve(inputPath))
): string {
    const parent = outputDir ? path.resolve(outputDir) : path.dirname(path.resolve(inputPath));
    if (!directoryName || directoryName !== path.basename(directoryName) || directoryName.startsWith('.') ||
        isGitRepositoryPath(`${directoryName}/`)) {
        throw new Error(`Import needs a valid destination directory name: ${directoryName}`);
    }
    return path.join(parent, directoryName);
}

export function assertSafeEntryPath(entryName: string): void {
    const normalized = entryName.replaceAll('\\', '/');
    // Windows drops a drive prefix from each segment, so `docs/C:.git` is `docs/.git`.
    if (!normalized || normalized.startsWith('/') || /(^|\/)[A-Za-z]:/.test(normalized)) {
        throw new Error(`Unsafe ZIP entry path: ${entryName}`);
    }

    const segments = normalized.split('/');
    if (segments.some((segment) => segment === '..')) {
        throw new Error(`Unsafe ZIP entry path: ${entryName}`);
    }
    if (isGitRepositoryPath(normalized)) {
        throw new Error(`Unsafe ZIP entry path: ${entryName}. A bundle must not contain a Git repository. Export it again with the latest version.`);
    }
}

function assertNoSymlinksOutsideDestination(destination: string, entryName: string): void {
    const normalized = entryName.replaceAll('\\', '/');
    // Security: Reject if destination itself is a symlink before resolving
    if (fs.existsSync(destination) && fs.lstatSync(destination).isSymbolicLink()) {
        throw new Error(`Unsafe ZIP extraction destination: ${destination} is a symlink`);
    }
    const destinationRoot = fs.existsSync(destination) ? fs.realpathSync(destination) : path.resolve(destination);
    let cursor = destinationRoot;

    for (const segment of normalized.split('/').filter(Boolean)) {
        cursor = path.join(cursor, segment);
        if (!fs.existsSync(cursor)) {
            continue;
        }

        const stat = fs.lstatSync(cursor);
        if (stat.isSymbolicLink()) {
            throw new Error(`Unsafe ZIP entry path: ${entryName} (destination contains a symlink)`);
        }

        const realPath = fs.realpathSync(cursor);
        const relative = path.relative(destinationRoot, realPath);
        if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
            throw new Error(`Unsafe ZIP entry path: ${entryName} (destination contains a symlink outside the import tree)`);
        }
    }
}

function ensureWithinDestination(destination: string, entryName: string): string {
    const normalized = entryName.replaceAll('\\', '/');
    const target = path.resolve(destination, ...normalized.split('/'));
    const relative = path.relative(destination, target);
    if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
        throw new Error(`Unsafe ZIP entry path: ${entryName}`);
    }
    assertNoSymlinksOutsideDestination(destination, entryName);
    return target;
}

export interface ZipEntry {
    entryName: string;
    isDirectory: boolean;
    /** The largest number of bytes that `getData` can return. */
    size: number;
    getData(): Buffer;
}

export interface ZipReader {
    getEntries(): ZipEntry[];
}

const MAX_BUNDLE_MB = 200;
export const MAX_BUNDLE_BYTES = MAX_BUNDLE_MB * 1024 * 1024;
const MAX_BUNDLE_ENTRIES = 10_000;

function assertWithinLimits(count: number, size: number): void {
    if (count > MAX_BUNDLE_ENTRIES || size > MAX_BUNDLE_BYTES) {
        throw new Error(`The CALM bundle is too large. The limit is ${MAX_BUNDLE_MB} MB of extracted files, in ${MAX_BUNDLE_ENTRIES} entries.`);
    }
}

/** For a `ZipReader` that knows the number of entries before it makes an object for each one. */
export function assertEntryCount(count: number): void {
    assertWithinLimits(count, 0);
}

/** A small archive can hold very large files, and an import holds all of them in memory. Call before `getData`. */
export function assertBundleSize(entries: ZipEntry[]): void {
    assertWithinLimits(entries.length, entries.reduce((total, entry) => total + entry.size, 0));
}

function verifyBundle(entries: ZipEntry[]): Map<string, Buffer> {
    assertBundleSize(entries);
    const archiveFiles = new Map<string, ZipEntry>();
    for (const entry of entries) {
        assertSafeEntryPath(entry.entryName);
        const name = entry.entryName.replaceAll('\\', '/');
        const segments = name.split('/');
        if (entry.isDirectory && name.endsWith('/')) segments.pop();
        if (segments.some(segment => !segment || segment === '.') || (!entry.isDirectory && name.endsWith('/'))) {
            throw new Error(`Invalid ZIP entry path: ${entry.entryName}`);
        }
        const key = entry.isDirectory ? name.replace(/\/$/, '') : name;
        if (archiveFiles.has(key)) {
            throw new Error(`Duplicate ZIP entry: ${key}`);
        }
        archiveFiles.set(key, entry);
    }

    const manifestEntry = archiveFiles.get('manifest.json');
    if (!manifestEntry || manifestEntry.isDirectory) {
        throw new Error('Invalid CALM bundle: manifest.json not found');
    }
    const manifestData = manifestEntry.getData();
    let manifest: ExportManifest;
    try {
        manifest = JSON.parse(manifestData.toString('utf8')) as ExportManifest;
    } catch {
        throw new Error('Invalid CALM bundle: manifest.json is not valid JSON');
    }
    if (!manifest || !Array.isArray(manifest.files) ||
        !Number.isSafeInteger(manifest.fileCount) || manifest.fileCount !== manifest.files.length ||
        typeof manifest.entryPoint !== 'string') {
        throw new Error('Invalid CALM bundle: invalid manifest structure');
    }
    assertSafeEntryPath(manifest.entryPoint);

    const verified = new Map<string, Buffer>();
    for (const file of manifest.files) {
        if (!file || typeof file.path !== 'string' || typeof file.sha256 !== 'string' ||
            !/^[a-f0-9]{64}$/.test(file.sha256) || !Number.isSafeInteger(file.size) || file.size < 0) {
            throw new Error('Invalid CALM bundle: invalid file entry');
        }
        assertSafeEntryPath(file.path);
        if (file.path === 'manifest.json' || file.path.includes('\\') ||
            file.path.split('/').some(segment => !segment || segment === '.')) {
            throw new Error(`Invalid CALM bundle: invalid file path: ${file.path}`);
        }
        if (verified.has(file.path)) {
            throw new Error(`Invalid CALM bundle: duplicate file: ${file.path}`);
        }
        const entry = archiveFiles.get(file.path);
        if (!entry || entry.isDirectory) {
            throw new Error(`Invalid CALM bundle: missing file: ${file.path}`);
        }
        const data = entry.getData();
        if (data.length !== file.size ||
            crypto.createHash('sha256').update(data).digest('hex') !== file.sha256) {
            throw new Error(`Invalid CALM bundle: integrity check failed: ${file.path}`);
        }
        verified.set(file.path, data);
    }
    if (!verified.has(manifest.entryPoint)) {
        throw new Error(`Invalid CALM bundle: entryPoint is not listed: ${manifest.entryPoint}`);
    }
    for (const [name, entry] of archiveFiles) {
        if (!entry.isDirectory && name !== 'manifest.json' && !verified.has(name)) {
            throw new Error(`Invalid CALM bundle: unlisted file: ${name}`);
        }
    }
    verified.set('manifest.json', manifestData);
    return verified;
}

/** Never import into a folder that exists: Git, an editor or a build tool can already trust the files there. */
function createDestination(destinationPath: string): void {
    fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
    try {
        fs.mkdirSync(destinationPath);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
            throw new Error(`Import destination already exists: ${destinationPath}`, { cause: error });
        }
        throw error;
    }
}

export function runImportCommand(
    options: ImportCommandOptions,
    zipReader: ZipReader,
    logger: Logger
): ImportResult {
    const archivePath = path.resolve(options.inputPath);

    if (!fs.existsSync(archivePath) || !fs.statSync(archivePath).isFile()) {
        throw new Error(`Import archive not found: ${options.inputPath}`);
    }
    if (!archivePath.toLowerCase().endsWith('.zip')) {
        throw new Error(`Import input must be a .zip file: ${options.inputPath}`);
    }

    const destinationPath = getImportDestination(archivePath, options.outputDir, options.directoryName);
    const entries = zipReader.getEntries();
    const verified = verifyBundle(entries);

    createDestination(destinationPath);
    let fileCount = 0;
    for (const entry of entries) {
        if (entry.isDirectory) {
            fs.mkdirSync(ensureWithinDestination(destinationPath, entry.entryName), { recursive: true });
            continue;
        }
        const target = ensureWithinDestination(destinationPath, entry.entryName);
        const data = verified.get(entry.entryName.replaceAll('\\', '/'));
        if (!data) {
            throw new Error(`Invalid CALM bundle: unverified file: ${entry.entryName}`);
        }
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, data);
        fileCount += 1;
        logger.debug(`Imported ${entry.entryName}`);
    }

    logger.info(`Imported ${fileCount} file(s) to ${destinationPath}`);
    return { archivePath, destinationPath, fileCount };
}
