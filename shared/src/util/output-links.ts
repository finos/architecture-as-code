import { existsSync, lstatSync, realpathSync, statSync } from 'node:fs';
import * as path from 'node:path';
import { isInGitFolder } from '../commands/import/import-core.js';

const OUTPUT_STREAM = /^\/dev\/(stdout|stderr|fd\/\d+)$/;

/** On Windows, /tmp and /dev are folders of the current drive, which can be a repository. */
const isWindows = () => process.platform === 'win32';

/** Folders of the system that are links: /tmp and /var on macOS, and /home on some Linux distributions. */
const SYSTEM_FOLDERS = ['/tmp', '/var', '/home'];

let readAllowedTargets: () => string[] = () => [];

/**
 * Sets the function that reads the directories that a symbolic link in an output path can lead to, as real paths. They
 * must come only from the configuration of the user, because a repository must not be able to allow its own links.
 */
export function setAllowedLinkTargets(read: () => string[]): void {
    readAllowedTargets = read;
}

/** Thrown for a symbolic link where a command writes. Fatal: a caller must not turn it into a warning. */
export class LinkedOutputError extends Error {
    constructor(link: string, hint = '') {
        super(`Cannot use ${link}, because it is a symbolic link${hint}`);
        this.name = 'LinkedOutputError';
    }
}

/**
 * Refuses a symbolic link at `filePath` or at a folder between it and `baseDir`.
 * A cloned repository can hold a link to any file or directory on the machine.
 */
export function refuseLinks(baseDir: string, filePath: string): void {
    const link = findLink(baseDir, filePath);
    if (link) throw new LinkedOutputError(link);
}

function findLink(baseDir: string, filePath: string): string | undefined {
    let current = baseDir;
    for (const segment of path.relative(baseDir, filePath).split(path.sep).filter(Boolean)) {
        current = path.join(current, segment);
        if (lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) return current;
    }
    return undefined;
}

/**
 * Resolves a path that a user gives for output, and refuses a symbolic link in it, unless it leads into a directory
 * that the user allows. Then this returns the real path. A `.git` folder is never allowed, because Git runs commands
 * that its files name, and a directory that the user allows can hold the repository.
 * The user can go through a link to the current directory, and the system can have its own links.
 * With `clear`, no link is allowed: a repository can link to a directory that the user allows, but must not be able to
 * empty it.
 */
export function resolveOutputPath(outputPath: string, clear = false): string {
    const target = path.resolve(outputPath);
    const shellName = getShellName();
    const usesShellName = shellName && (!path.isAbsolute(outputPath) || isInside(shellName, target));
    const link = (usesShellName && findLinkOfRepository(shellName)) || findLink(findTrustedFolder(target, shellName), target);
    if (!link) return target;
    if (clear) throw new LinkedOutputError(link, '. --clear-output-directory does not work through a symbolic link. Give the path that the link leads to.');

    const allowed = readAllowedTargets().filter((dir) => path.isAbsolute(dir));
    const destination = allowed.length > 0 ? getDestination(target) : undefined;
    if (destination && isInGitFolder(destination)) {
        throw new LinkedOutputError(link, ' into a .git folder');
    }
    if (destination && allowed.some((dir) => isInside(dir, destination))) return destination;

    // No command to copy with the name of the link in it: a repository can put shell code in that name.
    throw new LinkedOutputError(link, '. If you made this link, give the path that it leads to, or allow the directory with \'calm init-config --allowed-link-targets <directory>\'.');
}

/** The real path of `target`, or nothing if `target` is a link to a file or if a link leads to nothing. */
function getDestination(target: string): string | undefined {
    let existing = target;
    while (!lstatSync(existing, { throwIfNoEntry: false })) existing = path.dirname(existing);
    if (lstatSync(existing).isSymbolicLink() && !(existsSync(existing) && statSync(existing).isDirectory())) return undefined;
    return path.join(realpathSync.native(existing), path.relative(existing, target));
}

/** As {@link resolveOutputPath}, for a command that writes one file. */
export function resolveOutputFile(outputPath: string): string {
    if (!isWindows() && OUTPUT_STREAM.test(outputPath)) return outputPath;

    const target = resolveOutputPath(outputPath);
    // `file/` and `file/.` name a folder. Without a last separator, the command would write to the file.
    const lastPart = outputPath.split(path.sep === '\\' ? /[\\/]/ : '/').pop()!;
    return ['', '.', '..'].includes(lastPart) ? path.join(target, path.sep) : target;
}

/** The folder of `target` that no repository can have made: the current directory, or a folder of the system. */
function findTrustedFolder(target: string, shellName: string | undefined): string {
    const root = path.parse(target).root;
    const names = [process.cwd(), shellName].filter((dir) => dir !== undefined && dir !== root) as string[];
    const systemFolders = isWindows() ? [] : SYSTEM_FOLDERS.filter((dir) => dir !== target);
    return [...names, ...systemFolders].find((dir) => isInside(dir, target)) ?? root;
}

/** The name that the user gave to the current directory. The shell keeps it, and it can go through links. */
function getShellName(): string | undefined {
    if (!path.isAbsolute(process.env.PWD ?? '')) return undefined;
    const dir = path.resolve(process.env.PWD!);
    if (!existsSync(dir) || !existsSync(process.cwd())) return undefined;
    // Not a comparison of names, because a file system can ignore the case of letters.
    const [named, current] = [dir, process.cwd()].map((folder) => statSync(folder, { bigint: true }));
    return named.dev === current.dev && named.ino === current.ino ? dir : undefined;
}

/** Finds a link on the way to `dir` that is in a repository. The user made the links above the repository. */
function findLinkOfRepository(dir: string): string | undefined {
    let repository = dir;
    for (let folder = dir; folder !== path.dirname(folder); folder = path.dirname(folder)) {
        // The outermost one, because the link can lead into another repository.
        if (existsSync(path.join(folder, '.git'))) repository = folder;
    }
    return findLink(repository, dir);
}

function isInside(dir: string, target: string): boolean {
    const relative = path.relative(dir, target);
    return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}
