import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { resolveLocalPath, resolveSafeWritePath } from './path-resolver';

let rootA: string;
let rootB: string;
let external: string;

beforeAll(() => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'calm-pathres-'));
    rootA = path.join(base, 'rootA');
    rootB = path.join(base, 'rootB');
    external = path.join(base, 'external');
    fs.mkdirSync(path.join(rootA, 'controls'), { recursive: true });
    fs.mkdirSync(path.join(rootB, 'controls'), { recursive: true });
    fs.mkdirSync(path.join(external, 'controls'), { recursive: true });
    fs.writeFileSync(path.join(rootA, 'controls', 'a.requirement.json'), '{}');
    fs.writeFileSync(path.join(rootB, 'controls', 'b.requirement.json'), '{}');
    fs.writeFileSync(path.join(external, 'controls', 'e.requirement.json'), '{}');
    // Same relative path present in both roots — first root must win.
    fs.writeFileSync(path.join(rootA, 'controls', 'dup.requirement.json'), '{"r":"a"}');
    fs.writeFileSync(path.join(rootB, 'controls', 'dup.requirement.json'), '{"r":"b"}');
});

afterAll(() => {
    fs.rmSync(path.dirname(rootA), { recursive: true, force: true });
});

describe('resolveLocalPath', () => {
    it('resolves a file in the first workspace root', () => {
        const resolved = resolveLocalPath('controls/a.requirement.json', [rootA, rootB]);
        expect(resolved).toBe(path.join(rootA, 'controls', 'a.requirement.json'));
    });

    it('falls through to a later root', () => {
        const resolved = resolveLocalPath('controls/b.requirement.json', [rootA, rootB]);
        expect(resolved).toBe(path.join(rootB, 'controls', 'b.requirement.json'));
    });

    it('is deterministic: first root wins on a duplicate relative path', () => {
        const resolved = resolveLocalPath('controls/dup.requirement.json', [rootA, rootB]);
        expect(resolved).toBe(path.join(rootA, 'controls', 'dup.requirement.json'));
    });

    it('searches the external assets path last', () => {
        const resolved = resolveLocalPath(
            'controls/e.requirement.json',
            [rootA, rootB],
            external
        );
        expect(resolved).toBe(path.join(external, 'controls', 'e.requirement.json'));
    });

    it('rejects parent traversal', () => {
        expect(resolveLocalPath('../rootB/controls/b.requirement.json', [rootA])).toBeNull();
    });

    it('rejects an absolute POSIX path', () => {
        expect(resolveLocalPath('/etc/passwd', [rootA])).toBeNull();
    });

    it('rejects a Windows drive-letter path', () => {
        expect(resolveLocalPath('C:\\Windows\\x', [rootA])).toBeNull();
    });

    it('resolves a file when the root is the root of the file system', () => {
        const { root } = path.parse(rootA);
        const file = path.join(fs.realpathSync(rootA), 'controls/a.requirement.json');

        expect(resolveLocalPath(path.relative(root, file), [root])).toBe(file);
    });

    it('returns null when the file does not exist in any root', () => {
        expect(resolveLocalPath('controls/missing.requirement.json', [rootA, rootB])).toBeNull();
    });
});

describe('resolveSafeWritePath', () => {
    it('returns the write target when the parent directory exists', () => {
        const target = resolveSafeWritePath('controls/new.requirement.json', rootA);
        expect(target).toBe(path.join(rootA, 'controls', 'new.requirement.json'));
    });

    it('accepts a missing folder, but not in a folder that leads outside the root', () => {
        expect(resolveSafeWritePath('missing/dir/new.json', rootA)).toBe(path.join(rootA, 'missing/dir/new.json'));

        fs.symlinkSync(external, path.join(rootA, 'linked'));
        fs.symlinkSync(path.join(external, 'missing'), path.join(rootA, 'dangling'));
        expect(resolveSafeWritePath('linked/dir/new.json', rootA)).toBeNull();
        expect(resolveSafeWritePath('dangling/dir/new.json', rootA)).toBeNull();
    });

    it('returns null when the root is missing', () => {
        expect(resolveSafeWritePath('controls/new.json', path.join(rootA, 'missing-root'))).toBeNull();
    });

    it('rejects traversal on write', () => {
        expect(resolveSafeWritePath('../escape.json', rootA)).toBeNull();
    });

    it('rejects an absolute path on write', () => {
        expect(resolveSafeWritePath('/tmp/x.json', rootA)).toBeNull();
    });

    it('rejects a symlink that points outside the workspace root', () => {
        const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'calm-outside-'));
        const outsideFile = path.join(outsideDir, 'secret.json');
        fs.writeFileSync(outsideFile, '{}');
        const symlinkPath = path.join(rootA, 'controls', 'escape.requirement.json');
        try {
            fs.symlinkSync(outsideFile, symlinkPath);
            expect(resolveSafeWritePath('controls/escape.requirement.json', rootA)).toBeNull();
        } finally {
            try { fs.unlinkSync(symlinkPath); } catch { /* cleanup */ }
            fs.rmSync(outsideDir, { recursive: true, force: true });
        }
    });

    it('allows a symlink that stays within the workspace root', () => {
        const realFile = path.join(rootA, 'controls', 'a.requirement.json');
        const symlinkPath = path.join(rootA, 'controls', 'alias.requirement.json');
        try {
            fs.symlinkSync(realFile, symlinkPath);
            const target = resolveSafeWritePath('controls/alias.requirement.json', rootA);
            expect(target).toBe(symlinkPath);
        } finally {
            try { fs.unlinkSync(symlinkPath); } catch { /* cleanup */ }
        }
    });
});

describe('with a symbolic link', () => {
    const link = 'controls/link.requirement.json';

    afterEach(() => fs.rmSync(path.join(rootA, link), { force: true }));

    it('reads a linked file only from a root that holds its target', () => {
        fs.symlinkSync(path.join(rootB, 'controls/b.requirement.json'), path.join(rootA, link));
        expect(resolveLocalPath(link, [rootA, rootB])).toBeNull();

        fs.rmSync(path.join(rootA, link));
        fs.symlinkSync(path.join(rootA, 'controls/a.requirement.json'), path.join(rootA, link));
        expect(resolveLocalPath(link, [rootA])).toBe(path.join(rootA, link));
    });

    it('does not write through a link to a missing file', () => {
        fs.symlinkSync(path.join(external, 'missing.json'), path.join(rootA, link));

        expect(resolveSafeWritePath(link, rootA)).toBeNull();
    });
});
