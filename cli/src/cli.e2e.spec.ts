import { execSync } from 'child_process';
import http from 'http';
import type { AddressInfo } from 'net';
import path from 'path';
import * as fs from 'fs';
import { parseStringPromise } from 'xml2js';
import { expectDirectoryMatch, expectFilesMatch } from '../../shared/src/test/file-comparison';
import { installPackedCli, type CliInstall } from './test_helpers/cli-runner';
import { patchJson } from './test_helpers/json-file';
import testArchitectures from '../../calm-models/src/diff/fixtures/diff-test-architectures.json' with { type: 'json' };
import testPatterns from '../../calm-models/src/diff/fixtures/diff-test-patterns.json' with { type: 'json' };
import { STATIC_GETTING_STARTED_MAPPING_PATH } from './test_helpers/getting-started-url-mapping';
import { CALM_META_SCHEMA_BASE_URL } from './command-helpers/calm-schema-release';

const millisPerSecond = 1000;
const integrationTestPrefix = 'calm-consumer-test';
let cli: CliInstall;
let tempDir: string;
const repoRoot = path.resolve(__dirname);
const GETTING_STARTED_TEST_FIXTURES_DIR = path.resolve(
    __dirname,
    '../test_fixtures/getting-started'
);

function mustMatch(text: string, pattern: RegExp, what: string): RegExpMatchArray {
    const match = text.match(pattern);
    if (!match) throw new Error(`${what} not found. Update this test if the tutorial changed.`);
    return match;
}

function lastTutorialBlock(text: string, pattern: RegExp, what: string): RegExpMatchArray {
    const matches = [...text.matchAll(pattern)];
    const match = matches[matches.length - 1];
    if (!match) throw new Error(`${what} not found. Update this test if the tutorial changed.`);
    return match;
}

function tutorialElement<T extends Array<{ 'unique-id': string }>>(elements: T, id: string, what: string): T[number] {
    const element = elements.find(element => element['unique-id'] === id);
    if (!element) throw new Error(`${what}: '${id}' not found. Update this test if the tutorial changed.`);
    return element;
}

function tutorialControl(prompt: string, what: string) {
    const requirements = [...prompt.matchAll(/requirement-url: "([^"\n]+)"\s+config(?: \(inline\))?(-url)?: (.*)/g)];
    if (!requirements.length) throw new Error(`${what} requirements not found. Update this test if the tutorial changed.`);
    return {
        description: mustMatch(prompt, /description: "([^"\n]+)"/, `${what} description`)[1],
        requirements: requirements.map(([, url, external, config]) => ({
            'requirement-url': url,
            [external ? 'config-url' : 'config']: JSON.parse(config),
        })),
    };
}

const tutorials = path.resolve(__dirname, '../../docs/docs/tutorials');
// Tutorial 07 renders its reference example (diagram and JSON block) from this file.
const tutorialArchitectureFile = path.join(tutorials, 'beginner/architectures/ecommerce-platform.calm.json');
function tutorialArchitecture() {
    return JSON.parse(fs.readFileSync(tutorialArchitectureFile, 'utf8'));
}
// Tutorial 09 renders its flow diagrams and reference flows from this file.
const tutorialFlowsFile = path.join(tutorials, 'intermediate/architectures/ecommerce-platform-flows.calm.json');

function tutorialCommand(tutorial: string, what: string) {
    return lastTutorialBlock(tutorial, /```bash\ncalm (validate[^\n]+)\n```/g,
        `${what} final validation command`)[1].split(' ');
}

const validTutorialOutput = {
    hasErrors: false,
    hasWarnings: false,
    jsonSchemaValidationOutputs: [],
    spectralSchemaValidationOutputs: [],
};

describe('Tutorial extraction guards', () => {
    test('keeps first lookup and final block lookup distinct', () => {
        const text = 'block:first block:last';
        expect(mustMatch(text, /block:(\w+)/, 'Tutorial 08 description')[1]).toBe('first');
        expect(lastTutorialBlock(text, /block:(\w+)/g, 'Tutorial 07 final architecture')[1]).toBe('last');
    });

    test('names missing tutorial fields, blocks, commands, and reference nodes', () => {
        expect(() => mustMatch('', /description: "([^"]+)"/, 'Tutorial 08 security description'))
            .toThrow('Tutorial 08 security description not found. Update this test if the tutorial changed.');
        expect(() => lastTutorialBlock('', /```json\n([\s\S]*?)\n```/g, 'Tutorial 07 final architecture JSON block'))
            .toThrow('Tutorial 07 final architecture JSON block not found. Update this test if the tutorial changed.');
        expect(() => tutorialCommand('', 'Tutorial 09'))
            .toThrow('Tutorial 09 final validation command not found. Update this test if the tutorial changed.');
        expect(() => tutorialElement([], 'payment-service', 'Tutorial 08 reference node'))
            .toThrow('Tutorial 08 reference node: \'payment-service\' not found. Update this test if the tutorial changed.');
        expect(() => tutorialControl('description: "Audit"', 'Tutorial 09 audit control'))
            .toThrow('Tutorial 09 audit control requirements not found. Update this test if the tutorial changed.');
    });
});

describe('CLI Integration Tests', () => {
    vi.setConfig({ testTimeout: 30 * millisPerSecond });

    beforeAll(() => {
        cli = installPackedCli(repoRoot, integrationTestPrefix);
        tempDir = cli.tempDir;
    }, millisPerSecond * 30);

    afterAll(() => {
        cli?.cleanup();
    });

    test('calm --version works', async () => {
        const { stdout } = await cli.run(['--version']);
        expect(stdout.trim()).toMatch(/^\d+\.\d+\.\d+$/);
    });

    test('shows help if no arguments provided', async () => {
        await expect(cli.run([])).rejects.toHaveProperty(
            'stderr',
            expect.stringContaining('Usage:')
        );
    });

    test('calm -h shows help', async () => {
        const { stdout } = await cli.run(['-h']);
        expect(stdout).toContain(
            'A set of tools for interacting with the Common Architecture Language Model'
        );
        expect(stdout).toContain('Usage:');
    });

    test('calm --help shows help', async () => {
        const { stdout } = await cli.run(['--help']);
        expect(stdout).toContain(
            'A set of tools for interacting with the Common Architecture Language Model'
        );
        expect(stdout).toContain('Usage:');
    });

    test('calm init-ai --help shows help', async () => {
        const { stdout } = await cli.run(['init-ai', '--help']);
        expect(stdout).toContain('Augment a git repository with AI assistance for CALM');
        expect(stdout).toContain('Options:');
    });

    describe.each(['copilot', 'kiro', 'claude', 'codex', 'bob', 'opencode'])('calm init-ai -p %s', (provider) => {
        const expectedPaths: Record<string, { topLevelDir: string; mainPromptFile: string; skillPromptsDir: string; frontmatterContains: string[]; frontmatterNotContains?: string[] }> = {
            copilot: {
                topLevelDir: '.github/agents',
                mainPromptFile: '.github/agents/CALM.agent.md',
                skillPromptsDir: '.github/agents/calm-prompts',
                frontmatterContains: [
                    'description:',
                    'tools:',
                    'search/codebase',
                    'edit/editFiles',
                    'web/fetch',
                    'execute/runInTerminal',
                ],
                frontmatterNotContains: ['tools: [\'codebase\'', 'model:'],
            },
            kiro: {
                topLevelDir: '.kiro',
                mainPromptFile: '.kiro/steering/CALM.chatmode.md',
                skillPromptsDir: '.kiro/calm-prompts',
                frontmatterContains: ['inclusion: manual'],
            },
            claude: {
                topLevelDir: '.claude/skills/calm',
                mainPromptFile: '.claude/skills/calm/SKILL.md',
                skillPromptsDir: '.claude/skills/calm/calm-prompts',
                frontmatterContains: ['name: calm', 'description:', 'user-invocable: true'],
            },
            codex: {
                topLevelDir: '.agents/skills/calm',
                mainPromptFile: '.agents/skills/calm/SKILL.md',
                skillPromptsDir: '.agents/skills/calm/calm-prompts',
                frontmatterContains: ['name: calm', 'description:'],
            },
            bob: {
                topLevelDir: '.bob/skills/calm',
                mainPromptFile: '.bob/skills/calm/SKILL.md',
                skillPromptsDir: '.bob/skills/calm/calm-prompts',
                frontmatterContains: ['name: calm', 'description:'],
            },
            opencode: {
                topLevelDir: '.opencode/skills/finos-calm',
                mainPromptFile: '.opencode/skills/finos-calm/SKILL.md',
                skillPromptsDir: '.opencode/skills/finos-calm/references',
                frontmatterContains: ['name: finos-calm', 'description:'],
            },
        };

        test('creates correct directory structure and files', async () => {
            const testDir = path.join(tempDir, `init-ai-${provider}-test`);
            fs.mkdirSync(testDir, { recursive: true });

            // Initialize a git repository to avoid warning
            execSync('git init', { cwd: testDir, stdio: 'inherit' });

            // Run calm init-ai with the specified provider
            await cli.run(['init-ai', '-p', provider, '--directory', testDir]);

            const paths = expectedPaths[provider];

            // Verify top-level directory exists
            expect(fs.existsSync(path.join(testDir, paths.topLevelDir))).toBe(true);

            // Verify main prompt file exists and contains expected content
            const mainPromptPath = path.join(testDir, paths.mainPromptFile);
            expect(fs.existsSync(mainPromptPath)).toBe(true);
            const mainPromptContent = fs.readFileSync(mainPromptPath, 'utf8');
            expect(mainPromptContent).toContain('FINOS CALM');
            expect(mainPromptContent).toContain('Common Architecture Language Model');

            // Verify frontmatter content
            const frontmatterMatch = mainPromptContent.match(/^---\n([\s\S]*?)\n---/);
            expect(frontmatterMatch).not.toBeNull();
            const frontmatter = frontmatterMatch![1];
            paths.frontmatterContains.forEach((key) => expect(frontmatter).toContain(key));
            paths.frontmatterNotContains?.forEach((key) => expect(frontmatter).not.toContain(key));

            // Verify calm-prompts directory exists
            const skillPromptsPath = path.join(testDir, paths.skillPromptsDir);
            expect(fs.existsSync(skillPromptsPath)).toBe(true);

            // Verify all 14 skill prompt files exist
            const expectedSkillFiles = [
                'architecture-creation.md',
                'calm-cli-instructions.md',
                'node-creation.md',
                'relationship-creation.md',
                'interface-creation.md',
                'metadata-creation.md',
                'control-creation.md',
                'flow-creation.md',
                'pattern-creation.md',
                'documentation-creation.md',
                'standards-creation.md',
                'moment-creation.md',
                'timeline-creation.md',
                'decorator-creation.md',
            ];

            expectedSkillFiles.forEach((skillFile) => {
                const skillFilePath = path.join(skillPromptsPath, skillFile);
                expect(fs.existsSync(skillFilePath)).toBe(true);
                // Verify file has content
                const content = fs.readFileSync(skillFilePath, 'utf8');
                expect(content.length).toBeGreaterThan(0);
            });

            // Clean up test directory
            fs.rmSync(testDir, { recursive: true, force: true });
        });

        test('generated main prompt references every configured skill prompt', async () => {
            const testDir = path.join(tempDir, `init-ai-${provider}-references-test`);
            fs.mkdirSync(testDir, { recursive: true });

            // Initialize a git repository to avoid warning
            execSync('git init', { cwd: testDir, stdio: 'inherit' });

            // Run calm init-ai with the specified provider
            await cli.run(['init-ai', '-p', provider, '--directory', testDir]);

            const paths = expectedPaths[provider];

            // Load the provider configuration from the built calm-ai bundle
            const calmAiDir = path.resolve(__dirname, '..', 'dist', 'calm-ai');
            const configPath = path.join(calmAiDir, 'ai-assistants', `${provider}.json`);
            const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));

            // Verify every skill prompt declared in the config was copied to the generated directory
            config.skillPrompts.forEach((skillPrompt: string) => {
                const skillFilePath = path.join(testDir, paths.skillPromptsDir, path.basename(skillPrompt));
                expect(fs.existsSync(skillFilePath)).toBe(true);

                const content = fs.readFileSync(skillFilePath, 'utf8');
                expect(content.length).toBeGreaterThan(0);
            });

            // Clean up test directory
            fs.rmSync(testDir, { recursive: true, force: true });
        });
    });

    describe('in a repository with symbolic links', () => {
        const agentFile = '.claude/skills/calm/SKILL.md';
        const promptFile = '.claude/skills/calm/calm-prompts/node-creation.md';
        let repo: string;
        let outside: string;

        beforeEach(() => {
            repo = fs.mkdtempSync(path.join(tempDir, 'linked-repo-'));
            outside = fs.mkdtempSync(path.join(tempDir, 'outside-'));
            fs.writeFileSync(path.join(outside, 'file'), 'original');
            fs.writeFileSync(path.join(repo, 'page.md'), 'page');
            fs.writeFileSync(path.join(repo, 'arch.json'), JSON.stringify(testArchitectures.baseArchitecture));
            fs.writeFileSync(path.join(repo, 'timeline.json'), JSON.stringify({ moments: [] }));
            fs.writeFileSync(path.join(repo, 'pattern.json'), JSON.stringify({ properties: { nodes: { type: 'array', prefixItems: [] } } }));
        });

        function link(target: string, name: string) {
            fs.mkdirSync(path.dirname(path.join(repo, name)), { recursive: true });
            fs.symlinkSync(target, path.join(repo, name));
        }

        test.each([
            ['architecture.json', 'generate -p pattern.json'],
            ['site/output.md', 'template -a arch.json -t page.md -o site/'],
            ['output.md', 'template -a arch.json -t page.md -o output.md'],
            ['site/output.md', 'docify -a arch.json -t page.md -o site/ --scaffold'],
            ['site/output.md', 'docify -a arch.json -t page.md -o site/'],
            ['out.json', 'validate -a arch.json -o out.json'],
            ['out.json', 'diff -a arch.json -b arch.json -o out.json'],
            ['out.json', 'diff --timeline timeline.json -o out.json'],
            ['out.json', 'timeline -a arch.json -o out.json'],
            [agentFile, 'init-ai -p claude'],
            [promptFile, 'init-ai -p claude'],
        ])('a link at %s does not lead calm %s out of it', async (name, command) => {
            link(path.join(outside, 'file'), name);

            const result = await cli.run(command.split(' '), { cwd: repo, reject: false });

            expect(result.stdout + result.stderr).toContain('is a symbolic link');
            expect(result.exitCode).toBe(1);
            expect(fs.readFileSync(path.join(outside, 'file'), 'utf8')).toBe('original');
        });

        test('calm validate writes to the path without the link that .. removes', async () => {
            fs.mkdirSync(path.join(outside, 'folder'));
            link(path.join(outside, 'folder'), 'linked');

            await cli.run(['validate', '-a', 'arch.json', '-o', 'linked/../out.json'], { cwd: repo, reject: false });

            expect(fs.existsSync(path.join(repo, 'out.json'))).toBe(true);
            expect(fs.readdirSync(outside).sort()).toEqual(['file', 'folder']);
        });

        test.each(['out.json/', 'out.json/.', 'out.json/docs/..'])('calm timeline does not overwrite a file for the folder name %s', async (output) => {
            fs.writeFileSync(path.join(repo, 'out.json'), 'original');

            const result = await cli.run(['timeline', '-a', 'arch.json', '-o', output], { cwd: repo, reject: false });

            expect(result.exitCode).toBe(1);
            expect(fs.readFileSync(path.join(repo, 'out.json'), 'utf8')).toBe('original');
        });

        test('commands write through a link into a directory that the user allows with init-config, and do not clear it', async () => {
            const env = { HOME: fs.mkdtempSync(path.join(tempDir, 'home-')) };
            const config = path.join(env.HOME, '.calm.json');
            const allowed = path.join(outside, 'allowed');
            fs.mkdirSync(allowed);
            fs.writeFileSync(config, JSON.stringify({ allowedLinkTargets: outside })); // Not a list
            link(allowed, 'mine');

            await cli.run(['init-config', '--allowed-link-targets', 'mine'], { cwd: repo, env });
            expect(JSON.parse(fs.readFileSync(config, 'utf8'))).toEqual({ allowedLinkTargets: [fs.realpathSync.native(allowed)] });

            await cli.run(['timeline', '-a', 'arch.json', '-o', 'mine/timeline.json'], { cwd: repo, env });
            const timeline = JSON.parse(fs.readFileSync(path.join(allowed, 'timeline.json'), 'utf8'));
            const architecture = path.join(fs.realpathSync(allowed), timeline.moments[0].details['detailed-architecture']);
            expect(fs.realpathSync(architecture)).toBe(fs.realpathSync(path.join(repo, 'arch.json')));

            const template = ['template', '-a', 'arch.json', '-t', 'page.md', '-o', 'mine/'];
            await expect(cli.run([...template, '--clear-output-directory'], { cwd: repo, env })).rejects.toThrow('does not work through a symbolic link');
            await cli.run(template, { cwd: repo, env });
            expect(fs.readdirSync(allowed)).toEqual(['output.md', 'timeline.json']);
        });

        test.each(['template', 'docify'])('calm %s does not clear the current directory through an allowed link', async (command) => {
            const cwd = path.join(repo, 'linked');
            fs.mkdirSync(path.join(repo, '.git'));
            fs.mkdirSync(path.join(outside, 'site'));
            fs.writeFileSync(path.join(outside, 'site/old.md'), '');
            link(outside, 'linked');
            const env = { PWD: cwd, CALM_ALLOWED_LINK_TARGETS: fs.realpathSync.native(outside) };
            const args = [command, '-a', path.join(repo, 'arch.json'), '-t', path.join(repo, 'page.md'), '-o', 'site/'];

            await expect(cli.run([...args, '--clear-output-directory'], { cwd, env })).rejects.toThrow('does not work through a symbolic link');
            expect(fs.readdirSync(path.join(outside, 'site'))).toEqual(['old.md']);
        });

        test('calm init-config does not allow a file', async () => {
            const env = { HOME: fs.mkdtempSync(path.join(tempDir, 'home-')) };

            await expect(cli.run(['init-config', '--allowed-link-targets', 'page.md'], { cwd: repo, env })).rejects.toThrow('is not a directory');
            expect(fs.readdirSync(env.HOME)).toEqual([]);
        });

        test('a command does not write to the current directory if that is a linked folder of the repository', async () => {
            fs.mkdirSync(path.join(repo, '.git'));
            link(outside, 'linked');
            const cwd = path.join(repo, 'linked');

            await expect(cli.run(['timeline', '-a', path.join(repo, 'arch.json'), '-o', 'new.json'], { cwd, env: { PWD: cwd } }))
                .rejects.toThrow('is a symbolic link');
            expect(fs.readdirSync(outside)).toEqual(['file']);
        });

        test.each([
            ['a missing file outside the repository', agentFile, () => path.join(outside, 'missing')],
            ['another file in the repository', agentFile, () => path.join(repo, 'page.md')],
            ['a folder outside the repository', '.claude/skills', () => outside],
            ['the Git folder', '.claude/skills', () => path.join(repo, '.git')],
        ])('calm init-ai refuses a link to %s', async (_, name, target) => {
            fs.mkdirSync(path.join(repo, '.git'));
            link(target(), name);

            // The list applies only to the target directory, and not to the folders in it.
            const env = { CALM_ALLOWED_LINK_TARGETS: `${fs.realpathSync.native(outside)},${fs.realpathSync.native(repo)}` };
            await expect(cli.run(['init-ai', '-p', 'claude'], { cwd: repo, env })).rejects.toThrow('is a symbolic link');
            expect(fs.readdirSync(outside)).toEqual(['file']);
            expect(fs.readdirSync(path.join(repo, '.git'))).toEqual([]);
            expect(fs.readFileSync(path.join(repo, 'page.md'), 'utf8')).toBe('page');
        });

        test('calm init-ai refuses a linked target directory', async () => {
            link(outside, 'project');

            await expect(cli.run(['init-ai', '-p', 'claude', '-d', 'project'], { cwd: repo })).rejects.toThrow('is a symbolic link');
            expect(fs.readdirSync(outside)).toEqual(['file']);
        });

        test('calm init-ai uses a linked folder that stays in the repository', async () => {
            fs.mkdirSync(path.join(repo, 'shared-skills'));
            link('../shared-skills', '.claude/skills');

            await cli.run(['init-ai', '-p', 'claude'], { cwd: repo });

            expect(fs.existsSync(path.join(repo, 'shared-skills/calm/SKILL.md'))).toBe(true);
        });
    });

    test('calm init-ai -p invalidprovider reports error', async () => {
        const testDir = path.join(tempDir, 'init-ai-invalid-provider-test');
        fs.mkdirSync(testDir, { recursive: true });

        // Initialize a git repository to avoid warning
        execSync('git init', { cwd: testDir, stdio: 'inherit' });

        // Attempt to run calm init-ai with an invalid provider
        await expect(
            cli.run(['init-ai', '-p', 'invalidprovider', '--directory', testDir])
        ).rejects.toMatchObject({
            stderr: expect.stringContaining('error: option \'-p, --provider <provider>\' argument \'invalidprovider\' is invalid. Allowed choices are copilot, kiro, claude, codex, bob, opencode.')
        });

        // Clean up test directory
        fs.rmSync(testDir, { recursive: true, force: true });
    });

    test('validate command outputs JSON to stdout', async () => {
        const apiGatewayPath = path.join(
            __dirname,
            '../test_fixtures/api-gateway/api-gateway.json'
        );
        const apiGatewayArchPath = path.join(
            __dirname,
            '../test_fixtures/api-gateway/api-gateway-architecture.json'
        );
        const { stdout } = await cli.run(['validate', '-p', apiGatewayPath, '-a', apiGatewayArchPath]);
        const expected = JSON.parse(
            fs.readFileSync(
                path.join(__dirname, '../test_fixtures/validate_output.json'),
                'utf8'
            )
        );
        const parsedOutput = JSON.parse(stdout);
        removeLineNumbers(parsedOutput);
        removeLineNumbers(expected);
        expect(parsedOutput).toEqual(expected);
    });

    test('validates the complete architecture tutorial reference example with the documented command', async () => {
        const tutorial = fs.readFileSync(path.join(tutorials, 'beginner/07-complete-architecture.md'), 'utf8');
        expect(tutorial).toContain('<CalmDiagram src="./architectures/ecommerce-platform.calm.json" />');
        expect(tutorial).toContain('import { architecture as ecommercePlatform } from \'./architectures/ecommerce-platform.calm.json\'');
        const tutorialDir = path.join(tempDir, 'complete-architecture-tutorial');
        fs.mkdirSync(path.join(tutorialDir, 'architectures'), { recursive: true });
        fs.copyFileSync(tutorialArchitectureFile, path.join(tutorialDir, 'architectures/ecommerce-platform.json'));
        const { stdout } = await cli.run(tutorialCommand(tutorial, 'Tutorial 07'), { cwd: tutorialDir });
        expect(JSON.parse(String(stdout))).toMatchObject(validTutorialOutput);
    });

    test('validates the controls tutorial with the documented command', async () => {
        const tutorial = fs.readFileSync(path.join(tutorials, 'intermediate/08-controls.md'), 'utf8');
        const architecture = tutorialArchitecture();
        const tutorialDir = path.join(tempDir, 'controls-tutorial');
        fs.mkdirSync(path.join(tutorialDir, 'architectures'), { recursive: true });

        const [, filename, content] = mustMatch(tutorial, /```json title="(controls\/tls-config\.json)"\n([\s\S]*?)\n```/,
            'Tutorial 08 TLS configuration JSON block');
        const target = path.join(tutorialDir, filename);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, content);

        // Read the prompt values, so this also exercises the examples readers copy.
        const prompts = [...tutorial.matchAll(/```text\n([\s\S]*?)\n```/g)];
        expect(prompts, 'Tutorial 08 control prompt blocks').toHaveLength(4);
        const controls = prompts.map(([, prompt], index) => tutorialControl(prompt, `Tutorial 08 control ${index + 1}`));
        expect(controls.map(control => control.requirements.length)).toEqual([2, 2, 1, 2]);
        architecture.controls = { security: controls[0], performance: controls[1] };
        tutorialElement(architecture.nodes, 'payment-service', 'Tutorial 08 reference node').controls = {
            compliance: controls[2],
        };
        tutorialElement(architecture.nodes, 'api-gateway', 'Tutorial 08 reference node').controls = {
            performance: controls[3],
        };
        const architecturePath = path.join(tutorialDir, 'architectures/ecommerce-platform.json');
        fs.writeFileSync(architecturePath, JSON.stringify(architecture));
        const command = tutorialCommand(tutorial, 'Tutorial 08');
        const { stdout } = await cli.run(command, { cwd: tutorialDir });
        expect(JSON.parse(stdout)).toMatchObject({
            hasErrors: false,
            hasWarnings: false,
            jsonSchemaValidationOutputs: [],
            spectralSchemaValidationOutputs: [],
        });

        const comparison = JSON.parse(lastTutorialBlock(tutorial, /```json\n([\s\S]*?)\n```/g,
            'Tutorial 08 inline/external comparison JSON block')[1]);
        expect(comparison.requirements).toEqual(architecture.controls.security.requirements);

        const requirement = architecture.controls.security.requirements[0];
        const controlId = requirement.config['control-id'];
        delete requirement.config['control-id'];
        fs.writeFileSync(architecturePath, JSON.stringify(architecture));
        await expect(cli.run(command, { cwd: tutorialDir })).rejects.toMatchObject({
            exitCode: 1,
            stdout: expect.stringContaining('must have required property \'control-id\''),
        });

        // Restore the inline config before checking the external config independently.
        requirement.config['control-id'] = controlId;
        fs.writeFileSync(architecturePath, JSON.stringify(architecture));
        const configPath = path.join(tutorialDir, architecture.controls.security.requirements[1]['config-url']);
        const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        delete config.name;
        fs.writeFileSync(configPath, JSON.stringify(config));
        await expect(cli.run(command, { cwd: tutorialDir })).rejects.toMatchObject({
            exitCode: 1,
            stdout: expect.stringContaining('must have required property \'name\''),
        });
    });

    test('validates tutorial 09 flow controls and rejects malformed configuration', async () => {
        const tutorial = fs.readFileSync(path.join(tutorials, 'intermediate/09-business-flows.md'), 'utf8');
        const architecture = tutorialArchitecture();
        const flowExample = mustMatch(tutorial, /```json\n([\s\S]*?)\n```/,
            'Tutorial 09 flow structure JSON block');
        architecture.flows = JSON.parse(flowExample[1]).flows;
        const flow = tutorialElement(architecture.flows, 'order-processing-flow', 'Tutorial 09 reference flow');
        for (const transition of flow.transitions) {
            tutorialElement(architecture.relationships, transition['relationship-unique-id'], 'Tutorial 09 reference relationship');
        }
        const prompt = mustMatch(tutorial, /```text\n(Add a controls section[\s\S]*?)\n```/,
            'Tutorial 09 flow control prompt')[1];
        flow.controls = { audit: tutorialControl(prompt, 'Tutorial 09 audit control') };
        expect(flow.controls.audit.requirements).toHaveLength(1);
        const tutorialDir = path.join(tempDir, 'flows-tutorial');
        const architecturePath = path.join(tutorialDir, 'architectures/ecommerce-platform.json');
        fs.mkdirSync(path.dirname(architecturePath), { recursive: true });
        fs.writeFileSync(architecturePath, JSON.stringify(architecture));
        const command = tutorialCommand(tutorial, 'Tutorial 09');
        const { stdout } = await cli.run(command, { cwd: tutorialDir });
        expect(JSON.parse(String(stdout))).toMatchObject(validTutorialOutput);

        delete flow.controls.audit.requirements[0].config.description;
        fs.writeFileSync(architecturePath, JSON.stringify(architecture));
        await expect(cli.run(command, { cwd: tutorialDir })).rejects.toMatchObject({
            exitCode: 1,
            stdout: expect.stringContaining('must have required property \'description\''),
        });
    });

    test('validates the business flows tutorial reference flows against the prompts and the documented command', async () => {
        const tutorial = fs.readFileSync(path.join(tutorials, 'intermediate/09-business-flows.md'), 'utf8');
        expect(tutorial).toContain('import { architecture as ecommerceFlows } from \'./architectures/ecommerce-platform-flows.calm.json\'');
        const { flows, ...architecture } = JSON.parse(fs.readFileSync(tutorialFlowsFile, 'utf8'));
        // Only the flows are new; the rest is the tutorial 07 reference example.
        expect(architecture).toEqual(tutorialArchitecture());

        const prompts = [...tutorial.matchAll(/```text\n(Add (?:a flows array|a second flow)[\s\S]*?)\n```/g)];
        expect(prompts, 'Tutorial 09 flow prompt blocks').toHaveLength(2);
        expect(flows).toHaveLength(prompts.length);
        prompts.forEach(([, prompt], index) => {
            const what = `Tutorial 09 flow ${index + 1}`;
            const flow = flows[index];
            expect(flow['unique-id']).toBe(mustMatch(prompt, /unique-id: "([^"\n]+)"/, `${what} unique-id`)[1]);
            expect(flow.name).toBe(mustMatch(prompt, /name: "([^"\n]+)"/, `${what} name`)[1]);
            expect(flow.description).toBe(mustMatch(prompt, /description: "([^"\n]+)"/, `${what} description`)[1]);
            const steps = [...prompt.matchAll(/^\s+\d+\. .*?"([^"\n]+)", direction: "([^"\n]+)"$/gm)];
            expect(steps.length, `${what} transitions`).toBeGreaterThan(0);
            expect(flow.transitions.map((transition: Record<string, unknown>) =>
                [transition['sequence-number'], transition.description, transition.direction]))
                .toEqual(steps.map(([, description, direction], step) => [step + 1, description, direction]));
            for (const transition of flow.transitions) {
                tutorialElement(architecture.relationships, transition['relationship-unique-id'], 'Tutorial 09 reference relationship');
            }
            expect(tutorial).toContain(`<CalmDiagram src="./architectures/ecommerce-platform-flows.calm.json" flow="${flow['unique-id']}" />`);
        });

        const tutorialDir = path.join(tempDir, 'flows-reference-tutorial');
        fs.mkdirSync(path.join(tutorialDir, 'architectures'), { recursive: true });
        fs.copyFileSync(tutorialFlowsFile, path.join(tutorialDir, 'architectures/ecommerce-platform.json'));
        const { stdout } = await cli.run(tutorialCommand(tutorial, 'Tutorial 09'), { cwd: tutorialDir });
        expect(JSON.parse(String(stdout))).toMatchObject(validTutorialOutput);
    });

    test('validates tutorial 14 architecture and node controls and rejects malformed configurations', async () => {
        const tutorial = fs.readFileSync(path.join(tutorials, 'intermediate/14-ai-advisor.md'), 'utf8');
        const architecture = tutorialArchitecture();
        // Supply the cluster from step 4; the AI-generated topology is outside this controls regression.
        architecture.nodes.push({
            'unique-id': 'order-database-cluster',
            'node-type': 'system',
            name: 'Order database cluster',
            description: 'Primary and replica order databases',
        });
        architecture.relationships.push({
            'unique-id': 'order-database-composition',
            description: 'Order database cluster composition',
            'relationship-type': {
                'composed-of': { container: 'order-database-cluster', nodes: ['order-database'] },
            },
        });
        const prompts = [...tutorial.matchAll(/```text\n(Add (?:an architecture-level|a "failover"|a "circuit-breaker")[\s\S]*?)\n```/g)];
        expect(prompts, 'Tutorial 14 resilience control prompt blocks').toHaveLength(3);
        const controls = prompts.map(([, prompt], index) => tutorialControl(prompt, `Tutorial 14 control ${index + 1}`));
        expect(controls.map(control => control.requirements.length)).toEqual([1, 1, 1]);
        architecture.controls = { 'high-availability': controls[0] };
        tutorialElement(architecture.nodes, 'order-database-cluster', 'Tutorial 14 reference node').controls = {
            failover: controls[1],
        };
        tutorialElement(architecture.nodes, 'order-service', 'Tutorial 14 reference node').controls = {
            'circuit-breaker': controls[2],
        };
        const comparison = JSON.parse(lastTutorialBlock(tutorial, /```json\n([\s\S]*?)\n```/g,
            'Tutorial 14 resilience controls JSON block')[1]);
        expect(comparison.controls).toEqual(architecture.controls);
        const tutorialDir = path.join(tempDir, 'advisor-tutorial');
        const architecturePath = path.join(tutorialDir, 'architectures/ecommerce-platform.json');
        fs.mkdirSync(path.dirname(architecturePath), { recursive: true });
        fs.writeFileSync(architecturePath, JSON.stringify(architecture));
        const command = tutorialCommand(tutorial, 'Tutorial 14');
        const { stdout } = await cli.run(command, { cwd: tutorialDir });
        expect(JSON.parse(String(stdout))).toMatchObject(validTutorialOutput);

        for (const control of controls) {
            const config = control.requirements[0].config;
            const controlId = config['control-id'];
            delete config['control-id'];
            fs.writeFileSync(architecturePath, JSON.stringify(architecture));
            await expect(cli.run(command, { cwd: tutorialDir })).rejects.toMatchObject({
                exitCode: 1,
                stdout: expect.stringContaining('must have required property \'control-id\''),
            });
            config['control-id'] = controlId;
        }
    });

    test('validate command outputs JSON to file', async () => {
        const apiGatewayPath = path.join(
            __dirname,
            '../test_fixtures/api-gateway/api-gateway.json'
        );
        const apiGatewayArchPath = path.join(
            __dirname,
            '../test_fixtures/api-gateway/api-gateway-architecture.json'
        );
        const targetOutputFile = path.join(tempDir, 'validate-output.json');
        await cli.run(['validate', '-p', apiGatewayPath, '-a', apiGatewayArchPath, '-o', targetOutputFile]);
        expect(fs.existsSync(targetOutputFile)).toBe(true);
        const expectedJson = JSON.parse(
            fs.readFileSync(targetOutputFile, 'utf8')
        );
        const parsedOutput = JSON.parse(
            fs.readFileSync(
                path.join(__dirname, '../test_fixtures/validate_output.json'),
                'utf8'
            )
        );
        removeLineNumbers(parsedOutput);
        removeLineNumbers(expectedJson);
        expect(parsedOutput).toEqual(expectedJson);
    });

    test('validate command resolves custom schemas from --schema-directory', async () => {
        const schemaDir = path.join(tempDir, 'custom-schemas');
        fs.mkdirSync(schemaDir, { recursive: true });
        const customSchemaId = 'https://example.org/calm/custom-pattern.json';
        fs.writeFileSync(
            path.join(schemaDir, 'custom-pattern.json'),
            JSON.stringify({
                $schema: 'https://calm.finos.org/release/1.2/meta/calm.json',
                $id: customSchemaId,
                type: 'object',
            })
        );
        const archPath = path.join(tempDir, 'custom-arch.json');
        fs.writeFileSync(
            archPath,
            JSON.stringify({
                $schema: customSchemaId,
                nodes: [
                    {
                        'unique-id': 'svc-a',
                        'node-type': 'service',
                        name: 'Service A',
                        description: 'First service',
                    },
                    {
                        'unique-id': 'svc-b',
                        'node-type': 'service',
                        name: 'Service B',
                        description: 'Second service',
                    },
                ],
                relationships: [
                    {
                        'unique-id': 'rel-ab',
                        description: 'A calls B',
                        'relationship-type': {
                            interacts: {
                                actor: 'svc-a',
                                nodes: ['svc-b'],
                            },
                        },
                    },
                ],
            })
        );

        const { exitCode, stdout } = await cli.run(['validate', '-a', archPath, '-s', schemaDir]);
        expect(exitCode).toBe(0);
        expect(JSON.parse(stdout).hasErrors).toBe(false);
    });

    test('validate command outputs JUNIT to stdout', async () => {
        const apiGatewayPath = path.join(
            __dirname,
            '../test_fixtures/api-gateway/api-gateway.json'
        );
        const apiGatewayArchPath = path.join(
            __dirname,
            '../test_fixtures/api-gateway/api-gateway-architecture.json'
        );
        const { stdout } = await cli.run(['validate', '-p', apiGatewayPath, '-a', apiGatewayArchPath, '-f', 'junit']);
        const actual = await parseStringPromise(stdout);
        const expected = await parseStringPromise(
            fs.readFileSync(
                path.join(
                    __dirname,
                    '../test_fixtures/validate_output_junit.xml'
                ),
                'utf8'
            )
        );
        expect(actual).toEqual(expected);
    });

    test('validate command outputs JUNIT to file', async () => {
        const apiGatewayPath = path.join(
            __dirname,
            '../test_fixtures/api-gateway/api-gateway.json'
        );
        const apiGatewayArchPath = path.join(
            __dirname,
            '../test_fixtures/api-gateway/api-gateway-architecture.json'
        );
        const targetOutputFile = path.join(tempDir, 'validate-output.xml');
        await cli.run(['validate', '-p', apiGatewayPath, '-a', apiGatewayArchPath, '-f', 'junit', '-o', targetOutputFile]);
        expect(fs.existsSync(targetOutputFile)).toBe(true);
        const actual = await parseStringPromise(
            fs.readFileSync(targetOutputFile, 'utf8')
        );
        const expected = await parseStringPromise(
            fs.readFileSync(
                path.join(
                    __dirname,
                    '../test_fixtures/validate_output_junit.xml'
                ),
                'utf8'
            )
        );
        expect(actual).toEqual(expected);
    });

    test('validate command outputs PRETTY to stdout', async () => {
        const p = path.join(
            __dirname,
            '../test_fixtures/api-gateway/api-gateway.json'
        );
        const a = path.join(
            __dirname,
            '../test_fixtures/api-gateway/api-gateway-architecture.json'
        );
        const { stdout } = await cli.run(['validate', '-p', p, '-a', a, '-f', 'pretty']);
        expect(stdout).toContain('WARN');
        expect(stdout).toContain('architecture-has-no-placeholder-properties-numerical');
        expect(stdout).toContain('/nodes/api-producer/interfaces/producer-ingress/port');
        expect(stdout).toContain('Numerical placeholder (-1) detected in architecture.');
    });

    describe('with a direct URL auth module that cannot load', () => {
        const env = () => ({
            CALM_DIRECT_URL_AUTH_MODULE: path.join(tempDir, 'missing-direct-url-auth.js'),
            CALM_DIRECT_URL_AUTH_AUTHENTICATED_HOSTS: 'protected.example.com',
        });

        test('validate does not load it when no document is on an authenticated host', async () => {
            const p = path.join(__dirname, '../test_fixtures/api-gateway/api-gateway.json');
            const a = path.join(__dirname, '../test_fixtures/api-gateway/api-gateway-architecture.json');

            const { stdout } = await cli.run(['validate', '-p', p, '-a', a], { env: env() });

            expect(JSON.parse(stdout)).toHaveProperty('hasErrors', false);
        });

        test('validate fails a document on an authenticated host, and says why', async () => {
            const architecture = path.join(tempDir, 'direct-url-auth-protected.arch.json');
            fs.writeFileSync(architecture, JSON.stringify({
                $schema: 'https://protected.example.com/patterns/protected.pattern.json',
                nodes: [],
                relationships: [],
            }));

            const error = await cli.run(['validate', '-a', architecture], { env: env() }).catch(e => e);

            expect(error.exitCode).toBe(1);
            expect(`${error.stdout}${error.stderr}`).toContain('direct URL auth module file not found');
        });

        test('generate does not load it when no document is on an authenticated host', async () => {
            const pattern = path.join(GETTING_STARTED_TEST_FIXTURES_DIR, 'conference-signup.pattern.json');
            const output = path.join(tempDir, 'direct-url-auth-generate.arch.json');

            await cli.run(['generate', '-p', pattern, '-o', output], { env: env() });

            expect(fs.existsSync(output)).toBe(true);
        });
    });

    test('validate command fails when neither architecture nor pattern is provided', async () => {
        await expect(cli.run(['validate'])).rejects.toMatchObject({
            stderr: expect.stringContaining(
                'error: one of the required options \'-p, --pattern <file>\', \'-a, --architecture <file>\' or \'--timeline <file>\' was not specified'
            )
        });
    });

    test('validate command validates an architecture only', async () => {
        const apiGatewayArchPath = path.join(__dirname, '../test_fixtures/api-gateway/api-gateway-architecture.json');
        const targetOutputFile = path.join(tempDir, 'validate-output.json');

        await cli.run(['validate', '-a', apiGatewayArchPath, '-o', targetOutputFile]);
        const outputFile = fs.readFileSync(targetOutputFile, 'utf-8');

        const parsedOutput = JSON.parse(outputFile);
        const expectedFilePath = path.join(__dirname, '../test_fixtures/validate_architecture_only_output.json');
        const expectedOutput = JSON.parse(fs.readFileSync(expectedFilePath, 'utf-8'));

        removeLineNumbers(parsedOutput);
        removeLineNumbers(expectedOutput);

        expect(parsedOutput).toEqual(expectedOutput);
    });

    test('validate command loads the 2026-03 draft from the bundled schemas', async () => {
        const architecture = path.join(tempDir, 'draft-2026-03.arch.json');
        fs.writeFileSync(architecture, JSON.stringify({
            $schema: 'https://calm.finos.org/draft/2026-03/meta/calm.json',
            nodes: [],
            relationships: [],
        }));

        // calm.finos.org is not an allowed host, so the CLI cannot fetch the draft.
        const { stdout } = await cli.run(['validate', '-a', architecture], {
            env: { CALM_ALLOWED_REMOTE_HOSTS: 'remote-loading-disabled.invalid' },
        });

        expect(JSON.parse(stdout)).toHaveProperty('hasErrors', false);
    });

    test('validate command validates a timeline only', async () => {
        const apiGatewayTimelinePath = path.join(__dirname, '../test_fixtures/api-gateway/api-gateway-timeline.json');
        const targetOutputFile = path.join(tempDir, 'validate-timeline-output2.json');

        await expect(cli.run(['validate', '--timeline', apiGatewayTimelinePath, '-o', targetOutputFile]))
            .rejects.toHaveProperty('exitCode', 1);
        const outputFile = fs.readFileSync(targetOutputFile, 'utf-8');

        const parsedOutput = JSON.parse(outputFile);
        const expectedFilePath = path.join(__dirname, '../test_fixtures/validate_timeline_output.json');
        const expectedOutput = JSON.parse(fs.readFileSync(expectedFilePath, 'utf-8'));

        removeLineNumbers(parsedOutput);
        removeLineNumbers(expectedOutput);

        expect(parsedOutput).toEqual(expectedOutput);
    });

    test('validate command reports timeline issues at their line in the timeline file', async () => {
        const apiGatewayTimelinePath = path.join(__dirname, '../test_fixtures/api-gateway/api-gateway-timeline.json');
        const targetOutputFile = path.join(tempDir, 'validate-timeline-positions.json');

        await expect(cli.run(['validate', '--timeline', apiGatewayTimelinePath, '-o', targetOutputFile]))
            .rejects.toHaveProperty('exitCode', 1);
        const parsedOutput = JSON.parse(fs.readFileSync(targetOutputFile, 'utf-8'));

        expect(parsedOutput.jsonSchemaValidationOutputs[0]).toMatchObject({ path: '/moments/api-gateway-v2/valid-from', line_start: 19 });
        expect(parsedOutput.spectralSchemaValidationOutputs[0]).toMatchObject({ path: '/current-moment', line_start: 3 });
    });

    test('validate command rejects a timeline with no schema', async () => {
        const apiGatewayTimelinePath = path.join(__dirname, '../test_fixtures/timeline/timeline-no-schema.json');
        const targetOutputFile = path.join(tempDir, 'validate-timeline-output3.json');

        await expect(cli.run(['validate', '--timeline', apiGatewayTimelinePath, '-o', targetOutputFile]))
            .rejects.toHaveProperty('exitCode', 1);
    });

    describe('validate command with URL mapping', () => {
        const urlMappingFixtures = path.join(__dirname, '../test_fixtures/url-mapping');

        test('validates with URL mapping file when pattern has $id', async () => {
            const patternPath = path.join(urlMappingFixtures, 'patterns/pattern-with-id.json');
            const archPath = path.join(urlMappingFixtures, 'architectures/compliant.json');
            const mappingPath = path.join(urlMappingFixtures, 'url-mapping.json');

            const { stdout } = await cli.run(['validate', '-p', patternPath, '-a', archPath, '-u', mappingPath]);
            const result = JSON.parse(stdout);
            expect(result.hasErrors).toBe(false);
        });

        test('validates with relative refs when pattern has no $id', async () => {
            const patternPath = path.join(urlMappingFixtures, 'patterns/pattern-without-id.json');
            const archPath = path.join(urlMappingFixtures, 'architectures/compliant.json');

            const { stdout } = await cli.run(['validate', '-p', patternPath, '-a', archPath]);
            const result = JSON.parse(stdout);
            expect(result.hasErrors).toBe(false);
        });

        test('fails validation for non-compliant architecture with relative refs', async () => {
            const patternPath = path.join(urlMappingFixtures, 'patterns/pattern-without-id.json');
            const archPath = path.join(urlMappingFixtures, 'architectures/non-compliant.json');

            try {
                await cli.run(['validate', '-p', patternPath, '-a', archPath]);
                expect.fail('Expected validation to fail');
            } catch (error: unknown) {
                const result = JSON.parse((error as { stdout: string }).stdout);
                expect(result.hasErrors).toBe(true);
                expect(JSON.stringify(result)).toContain('owner');
            }
        });

        test('fails validation for non-compliant architecture with URL mapping', async () => {
            const patternPath = path.join(urlMappingFixtures, 'patterns/pattern-with-id.json');
            const archPath = path.join(urlMappingFixtures, 'architectures/non-compliant.json');
            const mappingPath = path.join(urlMappingFixtures, 'url-mapping.json');

            try {
                await cli.run(['validate', '-p', patternPath, '-a', archPath, '-u', mappingPath]);
                expect.fail('Expected validation to fail');
            } catch (error: unknown) {
                const result = JSON.parse((error as { stdout: string }).stdout);
                expect(result.hasErrors).toBe(true);
                expect(JSON.stringify(result)).toContain('owner');
            }
        });
    });

    test('generate command produces the expected output', async () => {
        const p = path.join(
            __dirname,
            '../test_fixtures/api-gateway/api-gateway.json'
        );
        const s = path.join(__dirname, '../dist/calm/release');
        const out = path.join(tempDir, 'generate-output.json');
        await cli.run(['generate', '-p', p, '-o', out, '-s', s]);
        const actual = JSON.parse(fs.readFileSync(out, 'utf8'));
        const expected = JSON.parse(
            fs.readFileSync(
                path.join(__dirname, '../test_fixtures/generate_output.json'),
                'utf8'
            )
        );
        expect(actual).toEqual(expected);
    });

    // RE2 refuses the first expression. Only JavaScript refuses the second.
    test.each(['^(?=a)', '\\A'])('generate exits with an error for the pattern expression %s', async (expression) => {
        const pattern = path.join(tempDir, 'expression.pattern.json');
        const output = path.join(tempDir, 'expression.arch.json');
        fs.writeFileSync(pattern, JSON.stringify({
            properties: { metadata: { type: 'object', properties: { a: { type: 'string' } }, patternProperties: { [expression]: {} } } },
        }));

        await expect(cli.run(['generate', '-p', pattern, '-o', output])).rejects.toMatchObject({
            exitCode: 1,
            stderr: expect.stringContaining(`Cannot use the regular expression ${JSON.stringify(expression)}`),
        });
        expect(fs.existsSync(output)).toBe(false);
    });

    test('template command generates expected output', async () => {
        const fixtureDir = path.resolve(__dirname, '../test_fixtures/template');
        const testModelPath = path.join(
            fixtureDir,
            'model/document-system.json'
        );
        const localDirectory = path.join(
            fixtureDir,
            'model/url-to-file-directory.json'
        );
        const templateBundlePath = path.join(
            fixtureDir,
            'template-bundles/doc-system'
        );
        const expectedOutput = path.join(
            fixtureDir,
            'expected-output/cli-e2e-output.html'
        );
        const outputDir = path.join(tempDir, 'output');
        const outputFile = path.join(outputDir, 'cli-e2e-output.html');

        await cli.run([
            'template',
            '--architecture', testModelPath,
            '--bundle', templateBundlePath,
            '--output', outputDir,
            '--url-to-local-file-mapping', localDirectory
        ]);

        expect(fs.existsSync(outputFile)).toBe(true);
        const actualContent = fs.readFileSync(outputFile, 'utf8').trim();
        const expectedContent = fs.readFileSync(expectedOutput, 'utf8').trim();
        expect(actualContent).toEqual(expectedContent);
    });

    test('template command loads a TypeScript transformer', async () => {
        const fixtureDir = path.resolve(__dirname, '../test_fixtures/template');
        const outputDir = path.join(tempDir, 'output-ts');
        const outputFile = path.join(outputDir, 'cli-e2e-output.html');

        await cli.run([
            'template',
            '--architecture', path.join(fixtureDir, 'model/document-system.json'),
            '--bundle', path.join(fixtureDir, 'template-bundles/doc-system-ts'),
            '--output', outputDir,
            '--url-to-local-file-mapping', path.join(fixtureDir, 'model/url-to-file-directory.json')
        ]);

        const actualContent = fs.readFileSync(outputFile, 'utf8').trim();
        const expectedContent = fs.readFileSync(path.join(fixtureDir, 'expected-output/cli-e2e-output.html'), 'utf8').trim();
        expect(actualContent).toEqual(expectedContent);
    });

    test('template command works with --template mode', async () => {
        const fixtureDir = path.resolve(__dirname, '../test_fixtures/template');
        const testModelPath = path.join(fixtureDir, 'model/document-system.json');
        const templatePath = path.join(fixtureDir, 'self-provided/single-template.hbs');
        const expectedOutputPath = path.join(fixtureDir, 'expected-output/single-template-output.md');
        const outputDir = path.join(fixtureDir, 'actual-output/single-template');
        const outputFile = path.join(outputDir, 'simple-template-output.md');

        if (fs.existsSync(outputDir)) {
            fs.rmSync(outputDir, { recursive: true });
        }

        await cli.run(['template', '--architecture', testModelPath, '--template', templatePath, '--output', outputFile]);

        expect(fs.existsSync(outputFile)).toBe(true);
        const actual = fs.readFileSync(outputFile, 'utf8').trim();
        const expected = fs.readFileSync(expectedOutputPath, 'utf8').trim();
        expect(actual).toEqual(expected);

        fs.rmSync(outputDir, { recursive: true });
    });

    test('template command works with --template-dir mode', async () => {
        const fixtureDir = path.resolve(__dirname, '../test_fixtures/template');
        const testModelPath = path.join(fixtureDir, 'model/document-system.json');
        const templateDirPath = path.join(fixtureDir, 'self-provided/template-dir');
        const expectedOutputDir = path.join(fixtureDir, 'expected-output/template-dir');
        const actualOutputDir = path.join(fixtureDir, 'actual-output/template-dir');

        if (fs.existsSync(actualOutputDir)) {
            fs.rmSync(actualOutputDir, { recursive: true });
        }

        await cli.run(['template', '--architecture', testModelPath, '--template-dir', templateDirPath, '--output', actualOutputDir]);

        await expectDirectoryMatch(expectedOutputDir, actualOutputDir);

        fs.rmSync(actualOutputDir, { recursive: true });
    });



    test('docify command generates expected files', async () => {
        const fixtureDir = path.resolve(__dirname, '../test_fixtures/template');
        const testModelPath = path.join(
            fixtureDir,
            'model/document-system.json'
        );
        const localDirectory = path.join(
            fixtureDir,
            'model/url-to-file-directory.json'
        );
        const outputDir = path.join(tempDir, 'output/documentation');
        await cli.run(['docify', '--architecture', testModelPath, '--output', outputDir, '--url-to-local-file-mapping', localDirectory]);
        [
            'docs/index.md',
            'docs/flows/flow-document-upload.md',
            'docs/nodes/document-system.md',
            'docs/nodes/db-docs.md',
            'docs/nodes/svc-storage.md',
            'docs/nodes/svc-upload.md',
        ].forEach((f) =>
            expect(fs.existsSync(path.join(outputDir, f))).toBeTruthy()
        );
    });


    test('docify command works with --template mode', async () => {
        const fixtureDir = path.resolve(__dirname, '../test_fixtures/template');
        const testModelPath = path.join(fixtureDir, 'model/document-system.json');
        const localDirectory = path.join(fixtureDir, 'model/url-to-file-directory.json');
        const templatePath = path.join(fixtureDir, 'self-provided/single-template.hbs');
        const expectedOutputPath = path.join(fixtureDir, 'expected-output/docify/single-template-output.md');
        const outputDir = path.join(fixtureDir, 'actual-output/single-template-docify');
        const outputFile = path.join(outputDir, 'simple-template-output.md');

        if (fs.existsSync(outputDir)) {
            fs.rmSync(outputDir, { recursive: true });
        }

        await cli.run(['docify', '--architecture', testModelPath, '--template', templatePath, '--output', outputFile, '--url-to-local-file-mapping', localDirectory]);

        expect(fs.existsSync(outputFile)).toBe(true);
        const actual = fs.readFileSync(outputFile, 'utf8').trim();
        const expected = fs.readFileSync(expectedOutputPath, 'utf8').trim();
        expect(actual).toEqual(expected);

        fs.rmSync(outputDir, { recursive: true });
    });

    test('docify command works with --template-dir mode', async () => {
        const fixtureDir = path.resolve(__dirname, '../test_fixtures/template');
        const testModelPath = path.join(fixtureDir, 'model/document-system.json');
        const localDirectory = path.join(fixtureDir, 'model/url-to-file-directory.json');
        const templateDirPath = path.join(fixtureDir, 'self-provided/template-dir');
        const expectedOutputDir = path.join(fixtureDir, 'expected-output/docify/template-dir');
        const actualOutputDir = path.join(fixtureDir, 'actual-output/template-dir-docify');

        if (fs.existsSync(actualOutputDir)) {
            fs.rmSync(actualOutputDir, { recursive: true });
        }

        await cli.run(['docify', '--architecture', testModelPath, '--template-dir', templateDirPath, '--output', actualOutputDir, '--url-to-local-file-mapping', localDirectory]);

        await expectDirectoryMatch(expectedOutputDir, actualOutputDir);

        fs.rmSync(actualOutputDir, { recursive: true });
    });

    // Docify widget rendering verifies every template keeps working with the
    // getting-started assets bundled in the repo, so we use the static mapping
    // to avoid hitting the public site during CI.
    describe('calm docify command - widget rendering', () => {
        const normalizeLineEndings = (str: string) => str.replaceAll('\r\n', '\n');
        const expectToBeSameIgnoringLineEndings = (actual: string, expected: string) => {
            expect(normalizeLineEndings(actual.trim())).toBe(normalizeLineEndings(expected));
        };

        function runTemplateWidgetTest(templateName: string, outputName: string) {
            return async () => {

                const testModelPath = path.resolve(
                    GETTING_STARTED_TEST_FIXTURES_DIR,
                    'STEP-3/conference-signup-with-flow.arch.json'
                );
                const fixtureDir = path.resolve(__dirname, '../test_fixtures/template');
                const templatePath = path.join(fixtureDir, `widget-tests/${templateName}`);
                const expectedOutputPath = path.join(fixtureDir, `expected-output/widget-tests/${outputName}`);
                const outputDir = path.join(fixtureDir, 'actual-output/widget-tests');
                const outputFile = path.join(outputDir, outputName);

                if (fs.existsSync(outputFile)) {
                    fs.rmSync(outputFile);
                }

                await cli.run([
                    'docify',
                    '--architecture',
                    testModelPath,
                    '--template',
                    templatePath,
                    '--output',
                    outputFile,
                    '--url-to-local-file-mapping',
                    STATIC_GETTING_STARTED_MAPPING_PATH,
                ]);

                expect(fs.existsSync(outputFile)).toBe(true);
                const actual = fs.readFileSync(outputFile, 'utf8').trim();
                const expected = fs.readFileSync(expectedOutputPath, 'utf8').trim();
                expectToBeSameIgnoringLineEndings(actual, expected);

                fs.rmSync(outputFile);
            };
        }

        test('A user can render a table widget', runTemplateWidgetTest('table-test.hbs', 'table-test.md'));

        test('A user can render a list widget', runTemplateWidgetTest('list-test.hbs', 'list-test.md'));

        test('A user can render a flow sequence widget', runTemplateWidgetTest('flow-sequence-test.hbs', 'flow-sequence-test.md'));

        test('A user can render a related nodes widget', runTemplateWidgetTest('related-nodes-test.hbs', 'related-nodes-test.md'));

        test('A user can render a blocked architecture widget', runTemplateWidgetTest('block-architecture-test.hbs', 'block-architecture-test.md'));

        test('A user can render a json view their document or parts of their document', runTemplateWidgetTest('json-viewer-test.hbs', 'json-viewer-test.md'));

        test('A user can render a SAD document', runTemplateWidgetTest('sad-test.hbs', 'sad-test.md'));
    });


    test('Getting Started Verification - CLI Steps', async () => {
        // Runs generate and docify end to end, with URLs resolved to local fixtures.
        const actualOutputDir = path.resolve(GETTING_STARTED_TEST_FIXTURES_DIR, 'actual-output');

        if (fs.existsSync(actualOutputDir)) {
            fs.rmSync(actualOutputDir, { recursive: true });
        }
        fs.mkdirSync(actualOutputDir, { recursive: true });

        //STEP 1: Generate Architecture From Pattern
        const inputPattern = path.resolve(
            GETTING_STARTED_TEST_FIXTURES_DIR,
            'conference-signup.pattern.json'
        );
        const outputArchitecture = path.resolve(
            actualOutputDir,
            'conference-signup.arch.json'
        );
        await cli.run(['generate', '-p', inputPattern, '-o', outputArchitecture]);

        const expectedOutputArchitecture = path.resolve(
            GETTING_STARTED_TEST_FIXTURES_DIR,
            'STEP-1/conference-signup.arch.json'
        );
        await expectFilesMatch(expectedOutputArchitecture, outputArchitecture);

        //STEP 2: Generate Docify Website From Architecture
        const outputWebsite = path.resolve(actualOutputDir, 'website');
        await cli.run([
            'docify',
            '--architecture',
            outputArchitecture,
            '--output',
            outputWebsite,
            '--url-to-local-file-mapping',
            STATIC_GETTING_STARTED_MAPPING_PATH,
        ]);

        const expectedOutputDocifyWebsite = path.resolve(
            GETTING_STARTED_TEST_FIXTURES_DIR,
            'STEP-2/website'
        );
        await expectDirectoryMatch(expectedOutputDocifyWebsite, outputWebsite);

        //STEP 3: Add flow to architecture-document
        const flowUrl = 'https://calm.finos.org/getting-started/flows/conference-signup.flow.json';


        patchJson(outputArchitecture, (arch) => {
            arch['flows'] = [
                {
                    $schema: 'https://calm.finos.org/release/1.3/meta/flow.json',
                    $id: flowUrl,
                    'unique-id': 'flow-conference-signup',
                    name: 'Conference Signup Flow',
                    description: 'Flow for registering a user through the conference website and storing their details in the attendee database.',
                    transitions: [
                        {
                            'relationship-unique-id': 'conference-website-load-balancer',
                            'sequence-number': 1,
                            description: 'User submits sign-up form via Conference Website to Load Balancer',
                        },
                        {
                            'relationship-unique-id': 'load-balancer-attendees',
                            'sequence-number': 2,
                            description: 'Load Balancer forwards request to Attendees Service',
                        },
                        {
                            'relationship-unique-id': 'attendees-attendees-store',
                            'sequence-number': 3,
                            description: 'Attendees Service stores attendee info in the Attendees Store',
                        },
                    ],
                },
            ];
        });

        await expectFilesMatch(
            path.resolve(GETTING_STARTED_TEST_FIXTURES_DIR, 'STEP-3/conference-signup-with-flow.arch.json'),
            outputArchitecture
        );


        const outputWebsiteWithFlow = path.resolve(
            actualOutputDir,
            'website-with-flow'
        );
        await cli.run([
            'docify',
            '--architecture',
            outputArchitecture,
            '--output',
            outputWebsiteWithFlow,
            '--url-to-local-file-mapping',
            STATIC_GETTING_STARTED_MAPPING_PATH,
        ]);

        const expectedOutputDocifyWebsiteWithFLow = path.resolve(
            GETTING_STARTED_TEST_FIXTURES_DIR,
            'STEP-3/website'
        );
        await expectDirectoryMatch(
            expectedOutputDocifyWebsiteWithFLow,
            outputWebsiteWithFlow
        );

        fs.rmSync(actualOutputDir, { recursive: true });
    });

    test('diff --timeline reports adjacent moment changes in summary format', async () => {
        const timelinePath = path.join(__dirname, '../test_fixtures/timeline-diff/timeline.json');
        const { stdout } = await cli.run(['diff', '--timeline', timelinePath, '-f', 'summary']);
        expect(stdout).toContain('moment-v1 -> moment-v2');
        expect(stdout).toContain('service-c');
    });

    test('diff --timeline with --from/--to diffs a specific moment pair as JSON', async () => {
        const timelinePath = path.join(__dirname, '../test_fixtures/timeline-diff/timeline.json');
        const { stdout } = await cli.run(['diff', '--timeline', timelinePath, '--from', 'moment-v1', '--to', 'moment-v2', '-f', 'json']);
        const parsed = JSON.parse(stdout);
        expect(parsed).toHaveLength(1);
        expect(parsed[0]).toMatchObject({ from: 'moment-v1', to: 'moment-v2' });
        expect(parsed[0].diff.nodesAdded.map((n: { 'unique-id': string }) => n['unique-id'])).toContain('service-c');
    });

    test.each([
        ['flowTwoMissingIdsArchitecture', 'flowOneMissingIdArchitecture', 3],
        ['flowTwoMissingIdsArchitecture', 'flowRemovalArchitecture', 2],
        ['flowRemovalArchitecture', 'flowOneMissingIdArchitecture', 1],
    ] as const)('diff --exit-code rejects missing flow IDs from %s versus %s', async (a, b, count) => {
        const fileA = path.join(tempDir, 'flow-a.json');
        const fileB = path.join(tempDir, 'flow-b.json');
        fs.writeFileSync(fileA, JSON.stringify(testArchitectures[a]));
        fs.writeFileSync(fileB, JSON.stringify(testArchitectures[b]));
        await expect(cli.run(['diff', '-a', fileA, '-b', fileB, '--format', 'summary', '--exit-code']))
            .rejects.toMatchObject({
                exitCode: 1,
                stdout: expect.stringContaining(`+ ${count} flow(s) skipped (missing unique-id)`),
            });
    });

    test('diff --exit-code passes unchanged valid flows and rejects changed valid flows', async () => {
        const fileA = path.join(tempDir, 'valid-flow-a.json');
        const fileB = path.join(tempDir, 'valid-flow-b.json');
        fs.writeFileSync(fileA, JSON.stringify(testArchitectures.flowBaseArchitecture));
        const unchanged = await cli.run(['diff', '-a', fileA, '-b', fileA, '--exit-code']);
        expect(JSON.parse(unchanged.stdout).flowsSame).toHaveLength(1);
        fs.writeFileSync(fileB, JSON.stringify(testArchitectures.flowChangedArchitecture));
        await expect(cli.run(['diff', '-a', fileA, '-b', fileB, '--exit-code']))
            .rejects.toHaveProperty('exitCode', 1);
    });

    test('diff --exit-code preserves pattern diffs without flow fields', async () => {
        const patternPath = path.join(tempDir, 'flow-regression.pattern.json');
        fs.writeFileSync(patternPath, JSON.stringify(testPatterns.basePattern));
        const result = await cli.run(['diff', '-a', patternPath, '-b', patternPath, '--exit-code']);
        expect(JSON.parse(result.stdout)).not.toHaveProperty('flowsSame');
    });

    test('diff --timeline --exit-code exits non-zero when moments differ', async () => {
        const timelinePath = path.join(__dirname, '../test_fixtures/timeline-diff/timeline.json');
        await expect(
            cli.run(['diff', '--timeline', timelinePath, '--exit-code'])
        ).rejects.toHaveProperty('exitCode', 1);
    });

    test('diff rejects --timeline combined with -a/-b', async () => {
        const timelinePath = path.join(__dirname, '../test_fixtures/timeline-diff/timeline.json');
        await expect(
            cli.run(['diff', '--timeline', timelinePath, '-a', 'a.json'])
        ).rejects.toMatchObject({
            stderr: expect.stringContaining('--timeline cannot be combined with')
        });
    });

    test('diff rejects --from without --to', async () => {
        const timelinePath = path.join(__dirname, '../test_fixtures/timeline-diff/timeline.json');
        await expect(
            cli.run(['diff', '--timeline', timelinePath, '--from', 'moment-v1'])
        ).rejects.toMatchObject({
            stderr: expect.stringContaining('--from and --to must be supplied together')
        });
    });

    test('timeline command generates a timeline that calm validate --timeline can load', async () => {
        const archV1 = path.join(__dirname, '../test_fixtures/timeline-diff/arch-v1.json');
        const archV2 = path.join(__dirname, '../test_fixtures/timeline-diff/arch-v2.json');
        const outputFile = path.join(tempDir, 'generated-timeline.json');

        await cli.run(['timeline', '-a', archV1, '-a', archV2, '-o', outputFile]);

        expect(fs.existsSync(outputFile)).toBe(true);
        const generated = JSON.parse(fs.readFileSync(outputFile, 'utf8'));
        expect(generated.$schema).toBe(`${CALM_META_SCHEMA_BASE_URL}/calm-timeline.json`);
        expect(generated.moments.map((m: { 'unique-id': string }) => m['unique-id'])).toEqual(['arch-v1', 'arch-v2']);
        expect(generated['current-moment']).toBe('arch-v2');

        // The generated timeline must be reloadable: validate should parse it and
        // resolve its (relative) detailed-architecture references without crashing.
        const validateOutput = path.join(tempDir, 'generated-timeline-validation.json');
        await cli.run(['validate', '--timeline', outputFile, '-o', validateOutput]).catch(() => undefined);
        expect(fs.existsSync(validateOutput)).toBe(true);
        const validation = JSON.parse(fs.readFileSync(validateOutput, 'utf8'));
        // A loadable timeline yields a structured validation outcome (not a loader crash).
        expect(validation).toHaveProperty('hasErrors');
    });

    test('timeline command prints to stdout when no output file is given', async () => {
        const archV1 = path.join(__dirname, '../test_fixtures/timeline-diff/arch-v1.json');
        const { stdout } = await cli.run(['timeline', '-a', archV1]);
        const generated = JSON.parse(stdout);
        expect(generated.moments).toHaveLength(1);
        expect(generated.moments[0]['node-type']).toBe('moment');
    });

    describe('workspace snapshot and release', () => {
        // Stub CalmHub: snapshot and release only read the published versions of a mapping.
        let publishedVersions: string[] = [];
        let hub: http.Server;
        let hubUrl: string;
        let wsDir: string;
        let docFile: string;

        const docId = (version: string) =>
            `${hubUrl}/calm/namespaces/e2e/architectures/svc-arch/versions/${version}`;
        const readDocId = () => JSON.parse(fs.readFileSync(docFile, 'utf8'))['$id'];
        const run = (args: string[]) => cli.run([...args, '--calm-hub-url', hubUrl], { cwd: wsDir });

        beforeAll(async () => {
            hub = http.createServer((req, res) => {
                res.setHeader('Content-Type', 'application/json');
                if (req.url === '/calm/namespaces/e2e/architectures/svc-arch/versions') {
                    res.end(JSON.stringify({ values: publishedVersions }));
                } else {
                    res.statusCode = 404;
                    res.end('{}');
                }
            });
            await new Promise<void>(resolve => hub.listen(0, '127.0.0.1', resolve));
            hubUrl = `http://127.0.0.1:${(hub.address() as AddressInfo).port}`;

            wsDir = path.join(tempDir, 'workspace-snapshot-test');
            fs.mkdirSync(wsDir, { recursive: true });
            docFile = path.join(wsDir, 'svc-arch.architecture.json');
            fs.writeFileSync(docFile, JSON.stringify({
                $schema: 'https://calm.finos.org/release/1.0/meta/calm.json',
                $id: docId('1.0.0'),
                title: 'svc-arch',
                nodes: [],
                relationships: [],
            }, null, 2));

            await cli.run(['workspace', 'init', 'e2e-ws'], { cwd: wsDir });
            await cli.run(['workspace', 'add', docFile, '--id', 'svc-arch', '--type', 'architecture', '--namespace', 'e2e'], { cwd: wsDir });
        });

        afterAll(async () => {
            await new Promise(resolve => hub.close(resolve));
        });

        test('snapshot bumps a published document to a -SNAPSHOT version', async () => {
            publishedVersions = ['1.0.0'];
            await run(['workspace', 'snapshot', 'svc-arch', '--minor']);
            expect(readDocId()).toBe(docId('1.1.0-SNAPSHOT'));
        });

        test('snapshot fails when the document is already a snapshot', async () => {
            await expect(run(['workspace', 'snapshot', 'svc-arch', '--minor'])).rejects.toHaveProperty('exitCode', 1);
            expect(readDocId()).toBe(docId('1.1.0-SNAPSHOT'));
        });

        test('release fails when the release version is already published', async () => {
            publishedVersions = ['1.0.0', '1.1.0'];
            await expect(run(['workspace', 'release', 'svc-arch'])).rejects.toHaveProperty('exitCode', 1);
            expect(readDocId()).toBe(docId('1.1.0-SNAPSHOT'));
        });

        test('release strips the -SNAPSHOT suffix', async () => {
            publishedVersions = ['1.0.0', '1.1.0-SNAPSHOT'];
            await run(['workspace', 'release', 'svc-arch']);
            expect(readDocId()).toBe(docId('1.1.0'));
        });

        test('release fails when the document is not a snapshot', async () => {
            await expect(run(['workspace', 'release', 'svc-arch'])).rejects.toHaveProperty('exitCode', 1);
        });
    });

    // Utility to recursively remove specific line/character fields from JSON
    function removeLineNumbers(obj: unknown): void {
        const fieldsToRemove = [
            'line_start',
            'line_end',
            'character_start',
            'character_end',
        ];
        if (Array.isArray(obj)) {
            obj.forEach(removeLineNumbers);
        } else if (obj !== null && typeof obj === 'object') {
            const record = obj as Record<string, unknown>;
            for (const key of Object.keys(record)) {
                if (fieldsToRemove.includes(key)) {
                    delete record[key];
                } else {
                    removeLineNumbers(record[key]);
                }
            }
        }
    }
});
