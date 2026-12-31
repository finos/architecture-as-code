import path from 'path';
import { mkdir, writeFile, readdir, readFile, rm } from 'fs/promises';
import { existsSync } from 'fs';
import { refuseLinks } from '@finos/calm-shared';
import { MANIFEST_FILENAME } from './bundle';

/**
 * Return the absolute path to a named workspace bundle directory.
 * Centralises the path formula so it is defined in exactly one place.
 * The name can come from a cloned repository, so it must not lead out of the bundles directory, also not through a link.
 */
export function getWorkspaceBundlePath(gitRoot: string, workspaceName: string): string {
    const bundlesPath = path.join(gitRoot, '.calm-workspace', 'bundles');
    const bundlePath = path.join(bundlesPath, workspaceName);
    const relative = path.relative(bundlesPath, bundlePath);
    if (relative === '' || relative.split(path.sep)[0] === '..') {
        throw new Error(`Invalid workspace name '${workspaceName}'`);
    }
    refuseLinks(path.dirname(bundlesPath), bundlePath);
    return bundlePath;
}

/**
 * Ensure the workspace bundle exists at the given target directory and workspace name.
 * Creates .calm-workspace/bundles/<workspaceName> and writes workspace.json.
 * Returns the absolute path to the bundle directory.
 */
export async function ensureWorkspaceBundle(targetDir: string, workspaceName: string): Promise<string> {
    const bundleDir = getWorkspaceBundlePath(targetDir, workspaceName);

    await mkdir(bundleDir, { recursive: true });

    await setActiveWorkspace(targetDir, workspaceName);

    return bundleDir;
}

export async function getActiveWorkspace(targetDir: string): Promise<string | null> {
    const workspaceJsonPath = path.join(targetDir, '.calm-workspace', 'workspace.json');
    if (!existsSync(workspaceJsonPath)) {
        return null;
    }
    try {
        const content = await readFile(workspaceJsonPath, 'utf8');
        const json = JSON.parse(content);
        return typeof json.name === 'string' ? json.name : null;
    } catch {
        throw new Error('Error loading workspace file. Please look at the file at ' + workspaceJsonPath + ' for errors and fix or delete it.');
    }
}

export async function listWorkspaces(targetDir: string): Promise<string[]> {
    const bundlesPath = path.join(targetDir, '.calm-workspace', 'bundles');
    if (!existsSync(bundlesPath)) {
        return [];
    }
    const entries = await readdir(bundlesPath, { withFileTypes: true });
    return entries.filter(e => e.isDirectory()).map(e => e.name);
}

export async function setActiveWorkspace(targetDir: string, workspaceName: string): Promise<void> {
    const calmWorkspacePath = path.join(targetDir, '.calm-workspace');
    const workspaceJsonPath = path.join(calmWorkspacePath, 'workspace.json');
    const workspaceJson = { name: workspaceName };
    refuseLinks(calmWorkspacePath, workspaceJsonPath);
    await writeFile(workspaceJsonPath, JSON.stringify(workspaceJson, null, 2), 'utf8');
}

/**
 * Clean a specific workspace bundle by deleting its files directory and resetting the manifest.
 * Does not modify workspace.json (active workspace setting).
 * The workspace bundle directory itself is preserved.
 */
export async function cleanWorkspaceBundle(targetDir: string, workspaceName: string): Promise<void> {
    const bundlePath = getWorkspaceBundlePath(targetDir, workspaceName);
    const manifestPath = path.join(bundlePath, MANIFEST_FILENAME);
    refuseLinks(targetDir, manifestPath);
    if (existsSync(bundlePath)) {
        // Delete the files directory
        const filesPath = path.join(bundlePath, 'files');
        if (existsSync(filesPath)) {
            await rm(filesPath, { recursive: true, force: true });
        }
        // Reset the manifest to empty
        await writeFile(manifestPath, '{}', 'utf8');
    }
}

/**
 * Clean all workspace bundles and reset workspace.json.
 */
export async function cleanAllWorkspaces(targetDir: string): Promise<void> {
    const calmWorkspacePath = path.join(targetDir, '.calm-workspace');
    const bundlesPath = path.join(calmWorkspacePath, 'bundles');
    const workspaceJsonPath = path.join(calmWorkspacePath, 'workspace.json');

    refuseLinks(targetDir, bundlesPath);
    refuseLinks(targetDir, workspaceJsonPath);

    // Delete all bundle files
    if (existsSync(bundlesPath)) {
        for (const file of await readdir(bundlesPath)) {
            await rm(path.join(bundlesPath, file), { recursive: true, force: true });
        }
    }

    // Reset the bundle manifest
    if (existsSync(workspaceJsonPath)) {
        await writeFile(workspaceJsonPath, JSON.stringify({}, null, 2), 'utf8');
    }
}