import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach } from 'vitest';
import { cleanWorkspaceBundle, cleanAllWorkspaces, ensureWorkspaceBundle, getActiveWorkspace, listWorkspaces, setActiveWorkspace } from './workspace';
import { addFileToBundle, MANIFEST_FILENAME, saveManifest } from './bundle';
import { findWorkspaceManifestPath } from '../../workspace-resolver';
import { mkdir, mkdtemp, writeFile, rm, readdir, readFile, symlink } from 'fs/promises';
import os from 'os';
import path from 'path';
import { existsSync } from 'fs';

describe('workspace', () => {
    const testDir = path.join(__dirname, 'test-workspace');
    const calmWorkspacePath = path.join(testDir, '.calm-workspace');
    const bundlesPath = path.join(calmWorkspacePath, 'bundles');
    const workspaceJsonPath = path.join(calmWorkspacePath, 'workspace.json');

    beforeAll(async () => {
        // Create a test directory
        await mkdir(testDir, { recursive: true });
    });

    afterAll(async () => {
        // Cleanup the test directory
        await rm(testDir, { recursive: true, force: true });
    });

    describe('getActiveWorkspace', () => {
        beforeEach(async () => {
            await mkdir(calmWorkspacePath, { recursive: true });
        });

        it('should return null when workspace.json does not exist', async () => {
            // Remove workspace.json if it was created by a previous test
            const fp = path.join(calmWorkspacePath, 'workspace.json');
            if (existsSync(fp)) await rm(fp);
            const result = await getActiveWorkspace(testDir);
            expect(result).toBeNull();
        });

        it('should throw error when workspace.json contains invalid JSON', async () => {
            await writeFile(workspaceJsonPath, 'not valid json');
            await expect(() => getActiveWorkspace(testDir))
                .rejects
                .toThrow();
        });

        it('should return null when workspace.json is missing name property', async () => {
            await writeFile(workspaceJsonPath, '{"other": "value"}');
            const result = await getActiveWorkspace(testDir);
            expect(result).toBeNull();
        });

        it('should return null when name is not a string', async () => {
            await writeFile(workspaceJsonPath, '{"name": 123}');
            const result = await getActiveWorkspace(testDir);
            expect(result).toBeNull();
        });

        it('should return the workspace name when valid', async () => {
            await writeFile(workspaceJsonPath, '{"name": "my-workspace"}');
            const result = await getActiveWorkspace(testDir);
            expect(result).toBe('my-workspace');
        });
    });

    describe('listWorkspaces', () => {
        it('returns empty array when bundles directory does not exist', async () => {
            const emptyDir = path.join(testDir, 'no-bundles-here');
            await mkdir(emptyDir, { recursive: true });
            const result = await listWorkspaces(emptyDir);
            expect(result).toEqual([]);
        });
    });

    describe('cleanWorkspaceBundle', () => {
        beforeEach(async () => {
            // Setup dummy workspaces with files directories
            await ensureWorkspaceBundle(testDir, 'test-bundle');
            const testFilesPath = path.join(bundlesPath, 'test-bundle', 'files');
            await mkdir(testFilesPath, { recursive: true });
            await writeFile(path.join(testFilesPath, 'file1.json'), '{}');
            await writeFile(path.join(bundlesPath, 'test-bundle', MANIFEST_FILENAME), '{"doc1": "files/file1.json"}');

            await ensureWorkspaceBundle(testDir, 'another-bundle');
            const anotherFilesPath = path.join(bundlesPath, 'another-bundle', 'files');
            await mkdir(anotherFilesPath, { recursive: true });
            await writeFile(path.join(anotherFilesPath, 'file2.json'), '{}');
            await writeFile(path.join(bundlesPath, 'another-bundle', MANIFEST_FILENAME), '{"doc2": "files/file2.json"}');
        });

        it('does nothing when the bundle path does not exist', async () => {
            await expect(cleanWorkspaceBundle(testDir, 'nonexistent-bundle')).resolves.not.toThrow();
        });

        it('does not throw when files directory is already absent', async () => {
            await ensureWorkspaceBundle(testDir, 'no-files-bundle');
            // Don't create a files sub-directory
            await expect(cleanWorkspaceBundle(testDir, 'no-files-bundle')).resolves.not.toThrow();
        });

        it('should delete files directory and reset manifest but keep the workspace', async () => {
            // Pre-check
            expect(await listWorkspaces(testDir)).toContain('test-bundle');
            expect(await listWorkspaces(testDir)).toContain('another-bundle');
            expect(existsSync(path.join(bundlesPath, 'test-bundle', 'files', 'file1.json'))).toBe(true);

            // Run clean on specific bundle
            await cleanWorkspaceBundle(testDir, 'test-bundle');

            // Post-check - test-bundle should still exist but be clean
            const workspaces = await listWorkspaces(testDir);
            expect(workspaces).toContain('test-bundle');
            expect(workspaces).toContain('another-bundle');

            // Files directory should be deleted
            expect(existsSync(path.join(bundlesPath, 'test-bundle', 'files'))).toBe(false);

            // Manifest should be empty
            const manifest = JSON.parse(await readFile(path.join(bundlesPath, 'test-bundle', MANIFEST_FILENAME), 'utf8'));
            expect(manifest).toEqual({});

            // Another bundle should be untouched
            expect(existsSync(path.join(bundlesPath, 'another-bundle', 'files', 'file2.json'))).toBe(true);
            const anotherManifest = JSON.parse(await readFile(path.join(bundlesPath, 'another-bundle', MANIFEST_FILENAME), 'utf8'));
            expect(anotherManifest).toEqual({ 'doc2': 'files/file2.json' });
        });
    });

    describe('cleanAllWorkspaces', () => {
        beforeEach(async () => {
            // Setup dummy workspaces
            await ensureWorkspaceBundle(testDir, 'test-bundle');
            await writeFile(path.join(bundlesPath, 'test-bundle', 'file1.json'), '{}');
            await ensureWorkspaceBundle(testDir, 'another-bundle');
            await writeFile(path.join(bundlesPath, 'another-bundle', 'file2.json'), '{}');
        });

        it('does nothing when .calm-workspace directory does not exist', async () => {
            const freshDir = path.join(testDir, 'fresh-no-workspace');
            await mkdir(freshDir, { recursive: true });
            await expect(cleanAllWorkspaces(freshDir)).resolves.not.toThrow();
        });

        it('cleans bundles but does nothing to workspace.json when it is absent', async () => {
            const freshDir = path.join(testDir, 'fresh-no-json');
            const calmPath = path.join(freshDir, '.calm-workspace');
            const bundlesPath2 = path.join(calmPath, 'bundles');
            await mkdir(bundlesPath2, { recursive: true });
            // workspace.json intentionally absent
            await expect(cleanAllWorkspaces(freshDir)).resolves.not.toThrow();
        });

        it('should delete all bundles and reset the manifest', async () => {
            // Pre-check
            expect(await listWorkspaces(testDir)).toContain('test-bundle');
            expect(await listWorkspaces(testDir)).toContain('another-bundle');
            expect(await getActiveWorkspace(testDir)).toBe('another-bundle');

            // Run clean all
            await cleanAllWorkspaces(testDir);

            // Post-check
            expect(existsSync(bundlesPath)).toBe(true); // bundles folder should still exist
            const bundles = await readdir(bundlesPath);
            expect(bundles.length).toBe(0); // but be empty

            const workspaceJson = JSON.parse(await readFile(workspaceJsonPath, 'utf8'));
            expect(workspaceJson).toEqual({});
        });
    });

    describe('in a repository that points outside itself', () => {
        let root: string;
        let repo: string;
        let outside: string;

        beforeEach(async () => {
            root = await mkdtemp(path.join(os.tmpdir(), 'calm-clean-'));
            repo = path.join(root, 'repo');
            outside = path.join(root, 'outside');
            await mkdir(path.join(repo, '.calm-workspace', 'bundles', 'demo', 'files'), { recursive: true });
            await mkdir(path.join(outside, 'files'), { recursive: true });
            await writeFile(path.join(outside, 'files', 'keep.txt'), 'keep');
            await writeFile(path.join(outside, 'keep.json'), 'keep');
        });

        afterEach(async () => {
            expect(await readFile(path.join(outside, 'files', 'keep.txt'), 'utf8')).toBe('keep');
            expect(await readFile(path.join(outside, 'keep.json'), 'utf8')).toBe('keep');
            expect((await readdir(outside)).sort()).toEqual(['files', 'keep.json']);
            await rm(root, { recursive: true, force: true });
        });

        const link = async (target: string, ...at: string[]) => {
            const linkPath = path.join(repo, '.calm-workspace', ...at);
            await rm(linkPath, { recursive: true, force: true });
            await symlink(target, linkPath);
        };

        it.each(['../../../outside', '..', '.', ''])('refuses the workspace name "%s"', async (name) => {
            await expect(cleanWorkspaceBundle(repo, name)).rejects.toThrow('Invalid workspace name');
            await expect(ensureWorkspaceBundle(repo, name)).rejects.toThrow('Invalid workspace name');

            await writeFile(path.join(repo, '.calm-workspace', 'workspace.json'), JSON.stringify({ name }));
            expect(() => findWorkspaceManifestPath(repo)).toThrow('Invalid workspace name');
        });

        it('keeps a workspace name with a folder in it', async () => {
            await ensureWorkspaceBundle(repo, 'team/payments');

            await cleanWorkspaceBundle(repo, 'team/payments');

            expect(await readFile(path.join(repo, '.calm-workspace', 'bundles', 'team', 'payments', MANIFEST_FILENAME), 'utf8')).toBe('{}');
        });

        it('does not clean a linked bundles directory', async () => {
            await link(root, 'bundles');

            await expect(cleanAllWorkspaces(repo)).rejects.toThrow('symbolic link');
            await expect(cleanWorkspaceBundle(repo, 'outside')).rejects.toThrow('symbolic link');
        });

        it('does not clean a linked bundle', async () => {
            await link(outside, 'bundles', 'demo');

            await expect(cleanWorkspaceBundle(repo, 'demo')).rejects.toThrow('symbolic link');
        });

        it.each([
            { linked: 'bundle', at: ['bundles', 'demo'], name: 'demo' },
            { linked: 'bundles directory', at: ['bundles'], name: 'outside' },
        ])('does not use a linked $linked, because other commands write there', async ({ at, name }) => {
            await writeFile(path.join(repo, '.calm-workspace', 'workspace.json'), JSON.stringify({ name }));
            await link(at.length === 1 ? root : outside, ...at);

            expect(() => findWorkspaceManifestPath(repo)).toThrow('symbolic link');
            await expect(ensureWorkspaceBundle(repo, name)).rejects.toThrow('symbolic link');
        });

        it('does not clean a linked .calm-workspace directory', async () => {
            await mkdir(path.join(root, 'elsewhere', 'bundles', 'demo', 'files'), { recursive: true });
            await link(path.join(root, 'elsewhere'));

            await expect(cleanWorkspaceBundle(repo, 'demo')).rejects.toThrow('symbolic link');
            await expect(cleanAllWorkspaces(repo)).rejects.toThrow('symbolic link');
            expect(existsSync(path.join(root, 'elsewhere', 'bundles', 'demo', 'files'))).toBe(true);
        });

        it('deletes nothing when the file it resets is a link', async () => {
            await link(path.join(outside, 'keep.json'), 'bundles', 'demo', MANIFEST_FILENAME);
            await link(path.join(outside, 'keep.json'), 'workspace.json');

            await expect(cleanWorkspaceBundle(repo, 'demo')).rejects.toThrow('symbolic link');
            await expect(cleanAllWorkspaces(repo)).rejects.toThrow('symbolic link');
            expect(existsSync(path.join(repo, '.calm-workspace', 'bundles', 'demo', 'files'))).toBe(true);
        });

        it('does not write its own files through a link', async () => {
            await link(path.join(outside, 'keep.json'), 'bundles', 'demo', MANIFEST_FILENAME);
            await link(path.join(outside, 'keep.json'), 'workspace.json');

            await expect(setActiveWorkspace(repo, 'demo')).rejects.toThrow('symbolic link');
            await expect(saveManifest(path.join(repo, '.calm-workspace', 'bundles', 'demo'), {})).rejects.toThrow('symbolic link');
        });

        it('does not copy a document over what a link points to', async () => {
            const source = path.join(root, 'source.json');
            await writeFile(source, '{}');
            const bundle = path.join(repo, '.calm-workspace', 'bundles', 'demo');
            await link(path.join(outside, 'keep.json'), 'bundles', 'demo', 'files', 'source.json');

            await expect(addFileToBundle(bundle, source, { id: 'source', copy: true })).rejects.toThrow('symbolic link');
        });

        it('switches the workspace when the workspace directory is a link', async () => {
            const project = path.join(root, 'project');
            await mkdir(project);
            await symlink(path.join(repo, '.calm-workspace'), path.join(project, '.calm-workspace'));

            await setActiveWorkspace(project, 'demo');

            expect(await getActiveWorkspace(repo)).toBe('demo');
        });

        it('removes a linked files directory, but not what it points to', async () => {
            await link(path.join(outside, 'files'), 'bundles', 'demo', 'files');

            await cleanWorkspaceBundle(repo, 'demo');

            expect(existsSync(path.join(repo, '.calm-workspace', 'bundles', 'demo', 'files'))).toBe(false);
        });

        it('removes a linked bundle with --all, but not what it points to', async () => {
            await link(outside, 'bundles', 'demo');

            await cleanAllWorkspaces(repo);

            expect(await listWorkspaces(repo)).toEqual([]);
        });
    });
});
