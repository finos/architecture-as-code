import fs from 'fs';
import path from 'path';
import { TemplateBundleFileLoader, SelfProvidedTemplateLoader, SelfProvidedDirectoryTemplateLoader } from './template-bundle-file-loader';
import { IndexFile } from './types';
import { Mock } from 'vitest';

vi.mock('fs');

describe('TemplateBundleFileLoader', () => {
    const mockBundlePath = '/mock/template-bundle';
    const mockIndexJsonPath = path.join(mockBundlePath, 'index.json');
    const mockTemplateFiles: Record<string, string> = {
        'template1.hbs': '{{name}} template',
        'template2.hbs': '{{name}} another template',
    };

    beforeEach(() => {
        vi.resetAllMocks();
    });

    it('should load index.json and template files correctly', () => {
        (fs.existsSync as Mock).mockImplementation(function (filePath) {
            return filePath === mockIndexJsonPath || Object.keys(mockTemplateFiles).includes(path.basename(filePath));
        });

        (fs.readFileSync as Mock).mockImplementation(function (filePath: string) {
            if (filePath === mockIndexJsonPath) {
                return JSON.stringify({
                    name: 'mock-template',
                    transformer: 'mock-transformer',
                    templates: [{ template: 'template1.hbs', from: 'data', output: 'output.md', 'output-type': 'single' }]
                } as IndexFile);
            }
            return mockTemplateFiles[path.basename(filePath)];
        });

        (fs.readdirSync as Mock).mockReturnValue(Object.keys(mockTemplateFiles));
        (fs.statSync as Mock).mockReturnValue({ isDirectory: () => false });

        const loader = new TemplateBundleFileLoader(mockBundlePath);

        expect(loader.getConfig()).toEqual({
            name: 'mock-template',
            transformer: 'mock-transformer',
            templates: [{ template: 'template1.hbs', from: 'data', output: 'output.md', 'output-type': 'single' }]
        });

        expect(loader.getTemplateFiles()).toEqual(mockTemplateFiles);
    });

    it('should throw an error if index.json is missing', () => {
        (fs.existsSync as Mock).mockReturnValue(false);

        expect(() => new TemplateBundleFileLoader(mockBundlePath))
            .toThrowError(`index.json not found in template bundle: ${mockIndexJsonPath}`);
    });

    it('should throw an error if index.json is malformed', () => {
        (fs.existsSync as Mock).mockReturnValue(true);
        (fs.readFileSync as Mock).mockReturnValue('{ invalid-json }');

        expect(() => new TemplateBundleFileLoader(mockBundlePath))
            .toThrowError(/Failed to parse index.json/);
    });

    it('should throw an error if index.json is missing required fields', () => {
        (fs.existsSync as Mock).mockReturnValue(true);
        (fs.readFileSync as Mock).mockReturnValue(JSON.stringify({}));

        expect(() => new TemplateBundleFileLoader(mockBundlePath))
            .toThrowError('Invalid index.json format: Missing required fields');
    });

    it('should return an empty object if no template files exist', () => {
        (fs.existsSync as Mock).mockImplementation(function (filePath) { return filePath === mockIndexJsonPath; });
        (fs.readFileSync as Mock).mockImplementation(function (filePath: string) {
            if (filePath === mockIndexJsonPath) {
                return JSON.stringify({
                    name: 'mock-template',
                    transformer: 'mock-transformer',
                    templates: [],
                });
            }
            return '';
        });

        (fs.readdirSync as Mock).mockReturnValue([]);

        const loader = new TemplateBundleFileLoader(mockBundlePath);
        expect(loader.getTemplateFiles()).toEqual({});
    });

    it('should load template files from subdirectories with forward-slash keys', () => {
        const directories: Record<string, string[]> = {
            [mockBundlePath]: ['index.json', 'main.hbs', 'partials', 'LICENSE'],
            [path.join(mockBundlePath, 'partials')]: ['node.hbs', 'flows'],
            [path.join(mockBundlePath, 'partials', 'flows')]: ['flow.hbs'],
        };
        const contents: Record<string, string> = {
            [path.join(mockBundlePath, 'main.hbs')]: '{{> partials/node.hbs}}',
            [path.join(mockBundlePath, 'partials', 'node.hbs')]: '{{unique-id}}',
            [path.join(mockBundlePath, 'partials', 'flows', 'flow.hbs')]: '{{name}}',
        };
        const indexJson = JSON.stringify({
            name: 'nested-template',
            transformer: 'mock-transformer',
            templates: [{ template: 'main.hbs', from: 'document', output: 'out.md', 'output-type': 'single', partials: ['partials/node.hbs'] }]
        });

        (fs.existsSync as Mock).mockImplementation(function (filePath) { return filePath === mockIndexJsonPath; });
        (fs.readdirSync as Mock).mockImplementation(function (dir: string) { return directories[dir] ?? []; });
        (fs.statSync as Mock).mockImplementation(function (filePath: string) {
            return { isDirectory: () => filePath in directories };
        });
        (fs.readFileSync as Mock).mockImplementation(function (filePath: string) {
            return filePath === mockIndexJsonPath ? indexJson : contents[filePath];
        });

        const loader = new TemplateBundleFileLoader(mockBundlePath);

        expect(loader.getTemplateFiles()).toEqual({
            'index.json': indexJson,
            'main.hbs': '{{> partials/node.hbs}}',
            'partials/node.hbs': '{{unique-id}}',
            'partials/flows/flow.hbs': '{{name}}',
        });
    });

    it('should skip node_modules and .git but walk other dot-folders', () => {
        const directories: Record<string, string[]> = {
            [mockBundlePath]: ['index.json', 'node_modules', '.git', '.github'],
            [path.join(mockBundlePath, 'node_modules')]: ['dep.js'],
            [path.join(mockBundlePath, '.git')]: ['config.txt'],
            [path.join(mockBundlePath, '.github')]: ['workflow.yml.hbs'],
        };
        const indexJson = JSON.stringify({ name: 'dot-folders', transformer: 'mock-transformer', templates: [] });

        (fs.existsSync as Mock).mockImplementation(function (filePath) { return filePath === mockIndexJsonPath; });
        (fs.readdirSync as Mock).mockImplementation(function (dir: string) { return directories[dir] ?? []; });
        (fs.statSync as Mock).mockImplementation(function (filePath: string) {
            return { isDirectory: () => filePath in directories };
        });
        (fs.readFileSync as Mock).mockImplementation(function (filePath: string) {
            return filePath === mockIndexJsonPath ? indexJson : `content of ${path.basename(filePath)}`;
        });

        const loader = new TemplateBundleFileLoader(mockBundlePath);

        expect(loader.getTemplateFiles()).toEqual({
            'index.json': indexJson,
            '.github/workflow.yml.hbs': 'content of workflow.yml.hbs',
        });
        expect(fs.readdirSync).not.toHaveBeenCalledWith(path.join(mockBundlePath, 'node_modules'));
        expect(fs.readdirSync).not.toHaveBeenCalledWith(path.join(mockBundlePath, '.git'));
    });
});


describe('SelfProvidedTemplateLoader', () => {
    const templatePath = '/mock/single/template.md';
    const templateContent = '# Hello {{name}}';
    const outputPath = '/mock/output/output.md';

    beforeEach(() => {
        vi.resetAllMocks();
        (fs.readFileSync as Mock).mockReturnValue(templateContent);
        (fs.existsSync as Mock).mockReturnValue(true);
        (fs.statSync as Mock).mockReturnValue({ isDirectory: () => false });
    });

    it('should load a single template and default output file correctly', () => {
        const loader = new SelfProvidedTemplateLoader(templatePath, outputPath);

        expect(loader.getTemplateFiles()).toEqual({
            'template.md': templateContent,
        });

        expect(loader.getConfig()).toEqual({
            name: 'Self Provided Template',
            templates: [{
                template: 'template.md',
                from: 'document',
                output: 'output.md',
                'output-type': 'single'
            }]
        });
    });

    it('should default output file to "output.md" if output path is a directory', () => {
        (fs.statSync as Mock).mockReturnValue({ isDirectory: () => true });

        const loader = new SelfProvidedTemplateLoader(templatePath, '/mock/output/');
        expect(loader.getConfig().templates[0].output).toBe('output.md');
    });

    it('should default output file to "output.md" for a dotted directory path with a trailing slash', () => {
        (fs.existsSync as Mock).mockReturnValue(false);

        const loader = new SelfProvidedTemplateLoader(templatePath, '/mock/docs-v1.2/');
        expect(loader.getConfig().templates[0].output).toBe('output.md');
    });
});

describe('SelfProvidedTemplateLoaderFrontmatter', () => {
    const templatePath = '/mock/single/template.md';
    const templateContent = `---
widget-options:
    a-widget:
        option1: true
---
# Hello {{ name }}`;
    const outputPath = '/mock/output/output.md';

    beforeEach(() => {
        vi.resetAllMocks();
        (fs.readFileSync as Mock).mockReturnValue(templateContent);
        (fs.existsSync as Mock).mockReturnValue(true);
        (fs.statSync as Mock).mockReturnValue({ isDirectory: () => false });
    });

    it('should load a single template and default output file correctly', () => {
        const loader = new SelfProvidedTemplateLoader(templatePath, outputPath);

        expect(loader.getTemplateFiles()).toEqual({
            'template.md': templateContent,
        });

        expect(loader.getConfig()).toEqual({
            name: 'Self Provided Template',
            templates: [{
                template: 'template.md',
                from: 'document',
                output: 'output.md',
                'output-type': 'single',
                'front-matter': {
                    widgetOptions: {
                        'a-widget': {
                            option1: true
                        }
                    }
                }
            }]
        });
    });
});

describe('SelfProvidedTemplateLoaderFrontmatterNull', () => {
    const templatePath = '/mock/single/template.md';
    const templateContent = `---
name: Test Document
widget-options:
---
# Hello {{ name }}`;
    const outputPath = '/mock/output/output.md';

    beforeEach(() => {
        vi.resetAllMocks();
        (fs.readFileSync as Mock).mockReturnValue(templateContent);
        (fs.existsSync as Mock).mockReturnValue(true);
        (fs.statSync as Mock).mockReturnValue({ isDirectory: () => false });
    });

    it('should load a single template and default output file correctly', () => {
        const loader = new SelfProvidedTemplateLoader(templatePath, outputPath);

        expect(loader.getTemplateFiles()).toEqual({
            'template.md': templateContent,
        });

        expect(loader.getConfig()).toEqual({
            name: 'Self Provided Template',
            templates: [{
                template: 'template.md',
                from: 'document',
                output: 'output.md',
                'output-type': 'single',
                'front-matter': {
                    variables: {
                        name: 'Test Document'
                    }
                }
            }]
        });
    });
});

describe('SelfProvidedDirectoryTemplateLoader', () => {
    const templateDir = '/mock/templates';
    const files = ['doc1.md', 'doc2.hbs', 'doc3.md', 'readme.txt'];
    const fileContents: Record<string, string> = {
        'doc1.md': `---
name: Sample Document
widget-options:
    sample-widget:
        enabled: false
---
# Markdown template`,
        'doc2.hbs': '{{data}} handlebars template',
        'doc3.md': `---
widget-options:
    sample-widget:
        enabled: false
---
# Markdown template`,
        'readme.txt': ''
    };

    beforeEach(() => {
        vi.resetAllMocks();

        (fs.readdirSync as Mock).mockReturnValue(files);
        (fs.readFileSync as Mock).mockImplementation(function (filePath: string) {
            const fileName = path.basename(filePath);
            return fileContents[fileName] || '';
        });
        (fs.existsSync as Mock).mockReturnValue(true);
        // Files should return isDirectory: false to prevent infinite recursion
        (fs.statSync as Mock).mockReturnValue({ isDirectory: () => false });
    });

    it('should load all .md and .hbs files and build config entries', () => {
        const loader = new SelfProvidedDirectoryTemplateLoader(templateDir);

        expect(loader.getTemplateFiles()).toEqual({
            'doc1.md': `---
name: Sample Document
widget-options:
    sample-widget:
        enabled: false
---
# Markdown template`,
            'doc2.hbs': '{{data}} handlebars template',
            'doc3.md': `---
widget-options:
    sample-widget:
        enabled: false
---
# Markdown template`,
            'readme.txt': ''
        });

        expect(loader.getConfig()).toEqual({
            name: 'Self Provided Template Directory',
            templates: [
                {
                    template: 'doc1.md',
                    from: 'document',
                    output: 'doc1.md',
                    'output-type': 'single',
                    'front-matter': {
                        variables: {
                            name: 'Sample Document'
                        },
                        widgetOptions: {
                            'sample-widget': {
                                enabled: false
                            }
                        }
                    }
                },
                {
                    template: 'doc2.hbs',
                    from: 'document',
                    output: 'doc2.hbs',
                    'output-type': 'single'
                },
                {
                    template: 'doc3.md',
                    from: 'document',
                    output: 'doc3.md',
                    'output-type': 'single',
                    'front-matter': {
                        widgetOptions: {
                            'sample-widget': {
                                enabled: false
                            }
                        }
                    }
                },
                {
                    template: 'readme.txt',
                    from: 'document',
                    output: 'readme.txt',
                    'output-type': 'single'
                }
            ]
        });
    });
});
