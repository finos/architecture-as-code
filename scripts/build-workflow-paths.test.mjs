import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const WORKFLOWS = join(ROOT, '.github/workflows');

const MODULE_POMS = ['calm-hub/pom.xml', 'cli/pom.xml', 'calm/pom.xml', 'docs/pom.xml', 'shared/pom.xml'];

/**
 * Each build workflow that runs on pull requests only when its paths change.
 * - `folders`: the folders that it builds and tests. The test reads their files for the paths that they use.
 * - `dependencies`: workspaces that the build bundles without a package.json dependency on them.
 * - `inputs`: paths list entries for reads that the test cannot find, such as paths that code puts together,
 *   paths in Java relative to the Maven module and files that the script tests read.
 * - `partial`: folders that the files name, but of which the build reads only the `inputs`.
 */
const BUILDS = {
    'build-calm-models.yml': {
        folders: ['calm-models'],
        maven: true,
        // projection.spec.ts reads these through resolve(__dirname, '../../..', path). The Maven build of
        // calm-models runs from the root, so Maven reads every module POM.
        inputs: [
            'calm/architecture/calm-4.json',
            'calm/architecture/calm-hub-detail.architecture.json',
            'examples/fluxnova/fluxnova-kyc-onboarding.architecture.json',
            ...MODULE_POMS,
        ],
    },
    'build-calm-widgets.yml': { folders: ['calm-widgets'] },
    'build-shared.yml': {
        folders: ['shared'],
        // calm-hub-seed.spec.ts validates the documents that the seed scripts hold.
        inputs: ['calm-hub/mongo/**', 'calm-hub/nitrite/**'],
        partial: ['calm-hub'],
    },
    // build-cli.yml is the only build that runs the script tests (npm run test:scripts).
    'build-cli.yml': {
        folders: ['cli', 'scripts'],
        dependencies: ['shared'],
        inputs: ['.github/workflows/build-*.yml', '.github/workflows/calm-schema-compatibility.yml'],
        partial: ['.github/workflows'],
    },
    'build-calm-server.yml': { folders: ['calm-server'], dependencies: ['shared'] },
    'build-calm-hub-ui.yml': { folders: ['calm-hub-ui'] },
    'build-calm-hub.yml': {
        folders: ['calm-hub', 'calm-hub-ui'],
        maven: true,
        // The extension tests read calm-hub-extensions through a Path.of relative to calm-hub.
        inputs: ['calm-hub-extensions/**'],
    },
    'build-calm-hub-extensions.yml': { folders: ['calm-hub-extensions/c4', 'calm-hub-extensions/compliance', 'calm-hub-extensions/ea-layers'] },
    'build-vscode-extension.yml': { folders: ['calm-plugins/vscode'] },
    'build-docs.yml': { folders: ['docs'] },
    'build-calm-diagram.yml': { folders: ['calm-diagram', 'calm-docusaurus-plugin'] },
    'build-calm-lab.yml': { folders: ['calm-lab'] },
};

const NPM_FILES = ['package.json', 'package-lock.json', '.nvmrc', '.npmrc', 'tsconfig.base.json', 'vitest-globals.d.ts'];
const MAVEN_FILES = ['pom.xml', '.mvn/maven.config', 'mvnw'];
const SCANNED = /\.(ts|tsx|mts|cts|js|mjs|cjs|json|xml)$/;
const SKIPPED_FOLDERS = new Set(['node_modules', 'dist', 'build', 'coverage', 'target', 'out', '.docusaurus']);
// Files that the build does not run: release configs and watch scripts.
const SKIPPED_FILES = /(^|\/)(release\.config\.mjs|watch\.mjs)$/;
// The files of a dependency that only its own tests use.
const TEST_FILES = /(\.(spec|test|e2e)\.[a-z]+$|\/(test|tests|__tests__|test_fixtures|test_helpers|mocks|scripts)\/)/;

/** The paths list of the pull_request trigger, read line by line because the repository has no YAML parser. */
function pullRequestPaths(text) {
    const lines = text.split('\n');
    const start = lines.findIndex(line => /^\s+pull_request:\s*$/.test(line));
    if (start < 0) {
        return undefined;
    }
    const indent = lines[start].search(/\S/);
    const paths = [];
    let inPaths = false;
    for (const line of lines.slice(start + 1)) {
        if (line.trim() === '' || line.trim().startsWith('#')) {
            continue;
        }
        if (line.search(/\S/) <= indent) {
            break;
        }
        if (/^\s+paths:\s*$/.test(line)) {
            inPaths = true;
        } else if (inPaths && /^\s+- /.test(line)) {
            paths.push(line.trim().slice(2).trim().replace(/^'(.*)'$/, '$1'));
        } else {
            inPaths = false;
        }
    }
    return inPaths || paths.length > 0 ? paths : undefined;
}

/** The GitHub filter pattern as a regular expression: ** matches any characters, * any characters except /. */
function patternRegExp(entry) {
    const source = entry
        .split('**')
        .map(part => part.split('*').map(text => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*'))
        .join('.*');
    return new RegExp(`^${source}$`);
}

/** True when an entry of the paths list matches the file. */
function coversFile(paths, file) {
    return paths.some(entry => patternRegExp(entry).test(file));
}

/** True when an entry of the paths list matches every path in the folder. */
function coversFolder(paths, folder) {
    const parts = folder.split('/');
    return parts.some((_, index) => paths.includes(`${parts.slice(0, index + 1).join('/')}/**`));
}

function isFolder(path) {
    return !existsSync(join(ROOT, path)) || statSync(join(ROOT, path)).isDirectory();
}

function workspaceFolders() {
    const { workspaces } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    return new Map(
        workspaces.map(folder => [JSON.parse(readFileSync(join(ROOT, folder, 'package.json'), 'utf8')).name, folder]),
    );
}

/** The folders of the npm workspaces that the folder depends on, directly or through other workspaces. */
function workspaceDependencies(folder, byName, seen = new Set()) {
    const manifest = join(ROOT, folder, 'package.json');
    if (!existsSync(manifest)) {
        return seen;
    }
    const { dependencies = {}, devDependencies = {}, peerDependencies = {} } = JSON.parse(readFileSync(manifest, 'utf8'));
    for (const name of Object.keys({ ...dependencies, ...devDependencies, ...peerDependencies })) {
        const dependency = byName.get(name);
        if (dependency && dependency !== folder && !seen.has(dependency)) {
            seen.add(dependency);
            workspaceDependencies(dependency, byName, seen);
        }
    }
    return seen;
}

function* sourceFiles(folder) {
    for (const entry of readdirSync(join(ROOT, folder), { withFileTypes: true })) {
        const path = `${folder}/${entry.name}`;
        if (entry.isDirectory() && !SKIPPED_FOLDERS.has(entry.name)) {
            yield* sourceFiles(path);
        } else if (entry.isFile() && SCANNED.test(entry.name) && !SKIPPED_FILES.test(path)) {
            yield path;
        }
    }
}

/**
 * The repository paths outside the folder that its files name with a ../ chain, as fixtures that tests read or
 * files that a build copies. Only paths in a top-level folder or file that exists count, so that test strings
 * such as "../../etc" do not. A copy pattern such as "../calm-ai/tools/**" gives its folder.
 */
function pathsReadFrom(folder, { productionOnly = false } = {}) {
    const found = new Map();
    for (const file of sourceFiles(folder)) {
        if (productionOnly && TEST_FILES.test(`/${relative(folder, file)}`)) {
            continue;
        }
        for (const [, chain, rest] of readFileSync(join(ROOT, file), 'utf8').matchAll(/((?:\.\.\/)+)([\w.@*-][\w.@*/-]*)/g)) {
            const glob = rest.search(/\*/);
            const literal = glob < 0 ? rest : rest.slice(0, rest.lastIndexOf('/', glob) + 1);
            const path = relative(ROOT, normalize(join(ROOT, dirname(file), chain, literal))).replace(/\/+$/, '');
            const top = path.split('/')[0];
            if (path === '' || path.startsWith('..') || path === folder || path.startsWith(`${folder}/`) || top === 'node_modules' || top === 'sandbox') {
                continue;
            }
            if (existsSync(join(ROOT, top)) && !found.has(path)) {
                found.set(path, file);
            }
        }
    }
    return found;
}

describe('build workflow paths', () => {
    const byName = workspaceFolders();

    for (const [workflow, { folders, dependencies = [], inputs = [], partial = [], maven }] of Object.entries(BUILDS)) {
        describe(workflow, () => {
            const paths = pullRequestPaths(readFileSync(join(WORKFLOWS, workflow), 'utf8')) ?? [];
            const needed = new Set([...folders, ...dependencies]);
            for (const folder of needed) {
                workspaceDependencies(folder, byName).forEach(dependency => needed.add(dependency));
            }
            const own = path => folders.some(folder => path === folder || path.startsWith(`${folder}/`));

            it('runs on pull requests only for the paths that it lists', () => {
                assert.ok(paths.length, `${workflow} has no paths list for pull_request`);
            });

            it('uses only the patterns that this test can check', () => {
                assert.deepEqual(paths.filter(entry => entry.startsWith('!') || /[?[\]{}]/.test(entry)), []);
            });

            it('runs when the workflow, the npm files, the Maven files or its other inputs change', () => {
                const files = [`.github/workflows/${workflow}`, ...NPM_FILES, ...(maven ? MAVEN_FILES : [])];
                assert.deepEqual(files.filter(file => !coversFile(paths, file)), []);
                assert.deepEqual(inputs.filter(entry => !paths.includes(entry)), []);
            });

            it('runs when a folder that it builds, or an npm workspace that they depend on, changes', () => {
                assert.deepEqual([...needed].filter(folder => !coversFolder(paths, folder)), []);
            });

            it('runs when a path outside its folders that their files read changes', () => {
                const missing = [];
                const scans = [
                    ...folders.map(folder => pathsReadFrom(folder)),
                    ...[...needed].filter(folder => !folders.includes(folder)).map(folder => pathsReadFrom(folder, { productionOnly: true })),
                ];
                for (const found of scans) {
                    for (const [path, file] of found) {
                        const covered = own(path) || partial.includes(path) ||
                            (isFolder(path) ? coversFolder(paths, path) : coversFile(paths, path));
                        if (!covered) {
                            missing.push(`${path} (read by ${file})`);
                        }
                    }
                }
                assert.deepEqual(missing, []);
            });
        });
    }
});

describe('pullRequestPaths', () => {
    it('reads the paths of the pull_request trigger and not of the push trigger', () => {
        const text = [
            'on:',
            '    pull_request:',
            '        branches:',
            "            - 'main'",
            '        paths:',
            "            - 'cli/**'",
            '            - package.json',
            '    push:',
            '        paths:',
            "            - 'docs/**'",
        ].join('\n');
        assert.deepEqual(pullRequestPaths(text), ['cli/**', 'package.json']);
    });

    it('returns undefined when the pull_request trigger has no paths', () => {
        assert.equal(pullRequestPaths(['on:', '    pull_request:', '        branches:', "            - 'main'"].join('\n')), undefined);
    });
});

describe('coversFile and coversFolder', () => {
    it('matches ** across folders and * within one folder', () => {
        assert.equal(coversFile(['calm-hub/**'], 'calm-hub/src/pom.xml'), true);
        assert.equal(coversFile(['calm-hub/**'], 'calm-hub-ui/package.json'), false);
        assert.equal(coversFile(['.github/workflows/build-*.yml'], '.github/workflows/build-cli.yml'), true);
        assert.equal(coversFile(['.github/workflows/build-*.yml'], '.github/workflows/sub/build-cli.yml'), false);
        assert.equal(coversFile(['package.json'], 'cli/package.json'), false);
    });

    it('covers a folder only with an entry for the whole folder or a folder above it', () => {
        assert.equal(coversFolder(['calm-hub/**'], 'calm-hub/mongo'), true);
        assert.equal(coversFolder(['calm-hub/mongo/**'], 'calm-hub'), false);
        assert.equal(coversFolder(['calm-hub/mongo/**'], 'calm-hub/mongo'), true);
    });
});
