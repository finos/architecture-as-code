import fs, { lstatSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { refuseLinks, resolveOutputFile, resolveOutputPath, setAllowedLinkTargets } from './output-links';

vi.mock('node:fs', async (importOriginal) => {
    const original = await importOriginal<typeof fs>();
    return { ...original, lstatSync: vi.fn(original.lstatSync) };
});

describe('resolveOutputPath', () => {
    let root: string;
    let repo: string;
    let outside: string;

    beforeEach(() => {
        root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'output-links-')));
        repo = path.join(root, 'repo');
        outside = path.join(root, 'outside');
        fs.mkdirSync(path.join(repo, 'docs'), { recursive: true });
        fs.mkdirSync(outside);
        vi.spyOn(process, 'cwd').mockReturnValue(repo);
        vi.stubEnv('PWD', repo);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllEnvs();
        fs.rmSync(root, { recursive: true, force: true });
    });

    it.each(['.', 'new.json', 'docs/new/site', '../sibling/site'])('allows %s when no link is in the way', (output) => {
        expect(resolveOutputPath(output)).toBe(path.join(repo, output));
        expect(resolveOutputPath(path.join(repo, output))).toBe(path.join(repo, output));
    });

    it('refuses a link to a file, a folder or nothing', () => {
        fs.writeFileSync(path.join(outside, 'file'), '');
        fs.symlinkSync(path.join(outside, 'file'), path.join(repo, 'to-file'));
        fs.symlinkSync(outside, path.join(repo, 'to-folder'));
        fs.symlinkSync(path.join(outside, 'missing'), path.join(repo, 'to-nothing'));

        for (const output of ['to-file', 'to-folder', 'to-folder/site', 'docs/../to-file', 'to-nothing']) {
            expect(() => resolveOutputPath(output), output).toThrow('is a symbolic link');
            expect(() => resolveOutputPath(path.join(repo, output)), output).toThrow('is a symbolic link');
        }
    });

    it('returns a path that does not go through a link removed by ..', () => {
        fs.symlinkSync(path.join(outside, 'folder'), path.join(repo, 'linked'));

        expect(resolveOutputPath('linked/../new.json')).toBe(path.join(repo, 'new.json'));
    });

    it('refuses a link on a relative path that starts above the current directory', () => {
        vi.mocked(process.cwd).mockReturnValue(path.join(repo, 'docs'));
        fs.symlinkSync(outside, path.join(repo, 'linked'));

        expect(() => resolveOutputPath('../linked/site')).toThrow('is a symbolic link');
    });

    it('refuses a link on an absolute path outside the current directory', () => {
        vi.mocked(process.cwd).mockReturnValue(path.join(repo, 'docs'));
        fs.mkdirSync(path.join(root, 'other-repo'));
        fs.symlinkSync(outside, path.join(root, 'other-repo/linked'));

        expect(() => resolveOutputPath(path.join(root, 'other-repo/linked/site'))).toThrow('is a symbolic link');
    });

    it('accepts the name that the shell has for the current directory, but not another link to it', () => {
        fs.symlinkSync(repo, path.join(root, 'shell-name'));
        fs.symlinkSync(repo, path.join(root, 'other-name'));
        fs.symlinkSync(outside, path.join(repo, 'linked'));
        vi.stubEnv('PWD', path.join(root, 'shell-name'));

        expect(resolveOutputPath(path.join(root, 'shell-name/site'))).toBe(path.join(root, 'shell-name/site'));
        expect(() => resolveOutputPath(path.join(root, 'shell-name/linked/site'))).toThrow('is a symbolic link');
        expect(() => resolveOutputPath(path.join(root, 'other-name/site'))).toThrow('is a symbolic link');
    });

    it('does not trust a PWD that is not the current directory', () => {
        fs.symlinkSync(outside, path.join(root, 'elsewhere'));
        vi.stubEnv('PWD', path.join(root, 'elsewhere'));

        expect(() => resolveOutputPath(path.join(root, 'elsewhere/site'))).toThrow('is a symbolic link');
    });

    describe('when the user is in a linked folder', () => {
        const goTo = (shellName: string, folder = outside) => {
            vi.mocked(process.cwd).mockReturnValue(folder);
            vi.stubEnv('PWD', shellName);
        };

        it.each(['.', 'site', '../site'])('refuses %s if the link is in a repository, and leads into another one', (output) => {
            fs.mkdirSync(path.join(repo, '.git'));
            fs.mkdirSync(path.join(outside, '.git'));
            fs.mkdirSync(path.join(outside, 'folder'));
            fs.symlinkSync(outside, path.join(repo, 'linked'));
            goTo(path.join(repo, 'linked/folder'), path.join(outside, 'folder'));

            expect(() => resolveOutputPath(output)).toThrow('is a symbolic link');
        });

        it('refuses an absolute path through that link, but not the path that it leads to', () => {
            fs.mkdirSync(path.join(repo, '.git'));
            fs.symlinkSync(outside, path.join(repo, 'linked'));
            goTo(path.join(repo, 'linked'));

            expect(() => resolveOutputPath(path.join(repo, 'linked/site'))).toThrow('is a symbolic link');
            expect(resolveOutputPath(path.join(outside, 'site'))).toBe(path.join(outside, 'site'));
        });

        it.skipIf(!fs.existsSync(os.tmpdir().toUpperCase()))('refuses it also when the names differ only in the case of letters', () => {
            fs.mkdirSync(path.join(repo, '.git'));
            fs.symlinkSync(path.join(root, 'OUTSIDE'), path.join(repo, 'linked'));
            goTo(path.join(repo, 'LINKED'));

            expect(() => resolveOutputPath('site')).toThrow('is a symbolic link');
        });

        it('allows a link above the repository', () => {
            fs.mkdirSync(path.join(outside, '.git'));
            fs.symlinkSync(outside, path.join(root, 'shell-name'));
            goTo(path.join(root, 'shell-name'));

            expect(resolveOutputPath('site')).toBe(path.join(outside, 'site'));
        });
    });

    describe('with directories that the user allows', () => {
        const allow = (...targets: string[]) => setAllowedLinkTargets(() => targets);

        beforeEach(() => {
            fs.mkdirSync(path.join(outside, 'allowed/folder'), { recursive: true });
            fs.writeFileSync(path.join(outside, 'allowed/file'), '');
            allow(path.join(outside, 'allowed'));
        });

        afterEach(() => allow());

        it.each([
            ['', 'linked/new/site', 'new/site'],
            ['', 'linked', ''],
            ['folder', 'linked/site', 'folder/site'],
            ['..', 'linked/allowed/site', 'site'],
        ])('returns the real path for a link to allowed/%s and the output %s', (target, output, expected) => {
            fs.symlinkSync(path.join(outside, 'allowed', target), path.join(repo, 'linked'));

            expect(resolveOutputPath(output)).toBe(path.join(outside, 'allowed', expected));
        });

        it.each([
            ['..', 'linked/site'],
            ['', 'linked/out/site'],
            ['file', 'linked'],
            ['missing', 'linked/site'],
        ])('refuses a link to allowed/%s for the output %s', (target, output) => {
            fs.symlinkSync(outside, path.join(outside, 'allowed/out'));
            fs.symlinkSync(path.join(outside, 'allowed', target), path.join(repo, 'linked'));

            expect(() => resolveOutputPath(output)).toThrow('is a symbolic link');
        });

        it.each(['.git', '.GIT/hooks'])('refuses a link to %s, where Git can run a file', (folder) => {
            allow(root);
            fs.mkdirSync(path.join(repo, folder), { recursive: true });
            fs.symlinkSync(folder, path.join(repo, 'linked'));

            for (const output of ['linked', 'linked/site']) {
                expect(() => resolveOutputPath(output), output).toThrow('is a symbolic link into a .git folder');
            }
        });

        it.each(['head', 'head: notes', '.github'])('allows a link to %s, which is not a .git folder', (folder) => {
            fs.symlinkSync(path.join(outside, 'allowed'), path.join(repo, 'linked'));

            expect(resolveOutputPath(path.join('linked', folder))).toBe(path.join(outside, 'allowed', folder));
        });

        it('refuses a link of the user when a repository changes where it leads', () => {
            const mine = path.join(root, 'mine');
            fs.symlinkSync(path.join(repo, 'docs'), mine);
            allow(path.join(repo, 'docs'));
            expect(resolveOutputPath(path.join(mine, 'site'))).toBe(path.join(repo, 'docs/site'));

            fs.rmdirSync(path.join(repo, 'docs'));
            fs.symlinkSync(outside, path.join(repo, 'docs'));
            expect(() => resolveOutputPath(path.join(mine, 'site'))).toThrow('is a symbolic link');
        });

        it('ignores a path that is not absolute', () => {
            fs.symlinkSync(path.join(repo, 'docs'), path.join(repo, 'linked'));
            allow('', '.', 'docs');

            expect(() => resolveOutputPath('linked/site')).toThrow('is a symbolic link');
        });

        it('applies also when the user is in a linked folder of a repository', () => {
            fs.mkdirSync(path.join(repo, '.git'));
            fs.symlinkSync(path.join(outside, 'allowed'), path.join(repo, 'linked'));
            vi.mocked(process.cwd).mockReturnValue(path.join(outside, 'allowed'));
            vi.stubEnv('PWD', path.join(repo, 'linked'));

            expect(resolveOutputPath('site')).toBe(path.join(outside, 'allowed/site'));
            expect(() => resolveOutputPath('../site')).toThrow('is a symbolic link');
        });

        it('does not apply to refuseLinks, which protects files that no user gave a path for', () => {
            fs.symlinkSync(path.join(outside, 'allowed'), path.join(repo, 'linked'));

            expect(() => refuseLinks(repo, path.join(repo, 'linked/site'))).toThrow('is a symbolic link');
        });
    });
});

describe('resolveOutputFile', () => {
    it.each(['new.json/', 'new.json/.', 'new.json/docs/..'])('keeps %s a folder, so that a command does not write a file', (output) => {
        expect(resolveOutputFile(output)).toBe(path.join(path.resolve('new.json'), path.sep));
    });

    it.skipIf(process.platform === 'win32').each(['/dev/stdout', '/dev/stderr', '/dev/fd/3'])('allows %s', (output) => {
        expect(resolveOutputFile(output)).toBe(output);
    });
});

describe('with /tmp and /dev/stdout as links', () => {
    const { platform } = process;
    const setPlatform = (value: string) => Object.defineProperty(process, 'platform', { value });

    beforeEach(() => {
        const links = [path.resolve('/tmp'), path.resolve('/dev/stdout')];
        vi.mocked(lstatSync).mockImplementation(((file: string) => ({ isSymbolicLink: () => links.includes(file) })) as unknown as typeof lstatSync);
    });

    afterEach(() => {
        vi.mocked(lstatSync).mockRestore();
        setPlatform(platform);
    });

    it.skipIf(platform === 'win32')('accepts a path in /tmp, as on macOS', () => {
        setPlatform('darwin');

        expect(resolveOutputPath('/tmp/site')).toBe(path.resolve('/tmp/site'));
        expect(() => resolveOutputPath('/tmp')).toThrow('is a symbolic link');
    });

    it('refuses both on Windows, where they are on the current drive', () => {
        setPlatform('win32');

        expect(() => resolveOutputPath('/tmp/site')).toThrow('is a symbolic link');
        expect(() => resolveOutputFile('/dev/stdout')).toThrow('is a symbolic link');
    });
});
