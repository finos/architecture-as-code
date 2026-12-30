import * as fs from 'fs';
import * as path from 'path';

// Containment-checked resolution of workspace-relative asset paths. Extracted so
// the same rules apply to reads (drill/resolve) and writes (control save), and so
// the logic can be unit-tested without the VS Code API.

function isUnsafeRelative(relativePath: string): boolean {
    if (!relativePath) return true;
    if (relativePath.includes('..')) return true;
    // Reject absolute POSIX and Windows (drive-letter / UNC) paths.
    if (relativePath.startsWith('/') || relativePath.startsWith('\\')) return true;
    if (/^[a-zA-Z]:[\\/]/.test(relativePath)) return true;
    return false;
}

/** Real-path a directory to defeat symlink escape; falls back to the lexical path. */
function realpathDir(p: string): string {
    try {
        return fs.realpathSync(p);
    } catch {
        return p;
    }
}

function isInside(realPath: string, root: string): boolean {
    const relative = path.relative(realpathDir(root), realPath);
    return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

/** True for a file or folder that is in `root` after its links are followed. */
export function isRealPathInside(filePath: string, root: string): boolean {
    try {
        return isInside(fs.realpathSync(filePath), root);
    } catch {
        return false;
    }
}

/**
 * Resolve a workspace-relative path against a list of roots (in order), then an
 * optional external assets path. Returns the first existing, contained match, or
 * `null` if none resolve safely.
 */
export function resolveLocalPath(
    relativePath: string,
    workspaceRoots: string[],
    externalAssetsPath?: string
): string | null {
    if (isUnsafeRelative(relativePath)) return null;

    const roots = [...workspaceRoots];
    if (externalAssetsPath?.trim()) roots.push(externalAssetsPath.trim());

    for (const root of roots) {
        const candidate = path.resolve(root, relativePath);
        try {
            if (isInside(fs.realpathSync(candidate), root) && fs.statSync(candidate).isFile()) return candidate;
        } catch {
            /* try next root */
        }
    }
    return null;
}

/**
 * Resolve a safe write target for a new file inside `targetRoot`. The folder of
 * the file can be missing: make it after this check, because a link can lead
 * outside the root. Returns the full write path, or `null` if it is unsafe.
 */
export function resolveSafeWritePath(
    relativePath: string,
    targetRoot: string
): string | null {
    if (isUnsafeRelative(relativePath)) return null;

    const candidate = path.resolve(targetRoot, relativePath);
    try {
        let parent = path.dirname(candidate);
        // Stops at the root, because a missing drive has no folder that exists.
        while (parent.length > path.resolve(targetRoot).length && !fs.lstatSync(parent, { throwIfNoEntry: false })) {
            parent = path.dirname(parent);
        }
        if (!isInside(fs.realpathSync(parent), targetRoot) || !fs.statSync(parent).isDirectory()) return null;

        // A write through a link to a missing file makes that file, so a link must lead to a file in the root.
        const isLink = fs.lstatSync(candidate, { throwIfNoEntry: false })?.isSymbolicLink();
        if (isLink && !isInside(fs.realpathSync(candidate), targetRoot)) return null;
    } catch {
        return null;
    }

    return candidate;
}
