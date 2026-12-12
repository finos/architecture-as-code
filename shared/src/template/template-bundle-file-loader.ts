import fs from 'fs';
import path from 'path';
import { IndexFile, TemplateEntry } from './types.js';
import { initLogger, Logger } from '../logger.js';
import { parseFrontMatterFromContent, replaceVariables } from './front-matter.js';
import { WidgetsOptions } from '@finos/calm-widgets';
import { getErrorMessage } from '../error-utils.js';


export interface ITemplateBundleLoader {
    getConfig(): IndexFile;
    getTemplateFiles(): Record<string, string>;
}

export class SelfProvidedTemplateLoader implements ITemplateBundleLoader {
    private readonly config: IndexFile;
    private readonly templateFiles: Record<string, string>;

    constructor(templatePath: string, outputPath: string) {
        const templateName = path.basename(templatePath);
        const templateDir = path.dirname(templatePath);

        const isDir = !path.extname(outputPath) || outputPath.endsWith('/') || outputPath.endsWith('\\') || (
            fs.existsSync(outputPath) && fs.statSync(outputPath).isDirectory()
        );

        const outputFile = isDir
            ? 'output.md'
            : path.basename(outputPath);

        let templateContent = fs.readFileSync(templatePath, 'utf8');
        const parsed = parseFrontMatterFromContent(templateContent, templateDir);

        const frontMatterVariables: Record<string, string> = {};
        const widgetOptions: WidgetsOptions = {};
        if (parsed && Object.keys(parsed.frontMatter).length > 0) {
            templateContent = replaceVariables(templateContent, parsed.frontMatter);
            for (const [key, value] of Object.entries(parsed.frontMatter)) {
                if (typeof value === 'string') {
                    frontMatterVariables[key] = value;
                }
                if (key === 'widget-options' && typeof value === 'object' && value !== null) {
                    Object.assign(widgetOptions, value);
                }
            }
        }

        this.templateFiles = {
            [templateName]: templateContent
        };

        this.config = {
            name: 'Self Provided Template',
            templates: [{
                template: templateName,
                from: 'document',
                output: outputFile,
                'output-type': 'single'
            }]
        };

        if (Object.keys(frontMatterVariables).length > 0 || Object.keys(widgetOptions).length > 0) {
            this.config.templates[0]['front-matter'] = {
                ...(Object.keys(frontMatterVariables).length > 0 ? { variables: frontMatterVariables } : {}),
                ...(Object.keys(widgetOptions).length > 0 ? { widgetOptions: widgetOptions } : {})
            };
        }
    }

    getConfig(): IndexFile {
        return this.config;
    }

    getTemplateFiles(): Record<string, string> {
        return this.templateFiles;
    }
}

export class SelfProvidedDirectoryTemplateLoader implements ITemplateBundleLoader {
    private readonly config: IndexFile;
    private readonly templateFiles: Record<string, string> = {};

    constructor(templateDir: string) {

        const entries: TemplateEntry[] = [];

        const loadFilesRecursively = (dir: string, relativePath: string = '') => {
            const items = fs.readdirSync(dir);
            for (const item of items) {
                const fullPath = path.join(dir, item);
                const relPath = relativePath ? path.join(relativePath, item) : item;

                if (fs.statSync(fullPath).isDirectory()) {
                    loadFilesRecursively(fullPath, relPath);
                } else {
                    let templateContent = fs.readFileSync(fullPath, 'utf8');
                    const templateFileDir = path.dirname(fullPath);
                    const parsed = parseFrontMatterFromContent(templateContent, templateFileDir);

                    const frontMatterVariables: Record<string, string> = {};
                    const widgetOptions: WidgetsOptions = {};
                    if (parsed && Object.keys(parsed.frontMatter).length > 0) {
                        templateContent = replaceVariables(templateContent, parsed.frontMatter);
                        for (const [key, value] of Object.entries(parsed.frontMatter)) {
                            if (typeof value === 'string') {
                                frontMatterVariables[key] = value;
                            }
                            if (key === 'widget-options' && typeof value === 'object' && value !== null) {
                                Object.assign(widgetOptions, value);
                            }
                        }
                    }

                    this.templateFiles[relPath] = templateContent;

                    const entry: TemplateEntry = {
                        template: relPath,
                        from: 'document',
                        output: relPath,
                        'output-type': 'single'
                    };

                    if (Object.keys(frontMatterVariables).length > 0 || Object.keys(widgetOptions).length > 0) {
                        entry['front-matter'] = {
                            ...(Object.keys(frontMatterVariables).length > 0 ? { variables: frontMatterVariables } : {}),
                            ...(Object.keys(widgetOptions).length > 0 ? { widgetOptions: widgetOptions } : {})
                        };
                    }

                    entries.push(entry);
                }
            }
        };

        loadFilesRecursively(templateDir);

        this.config = {
            name: 'Self Provided Template Directory',
            templates: entries
        };
    }

    getConfig(): IndexFile {
        return this.config;
    }

    getTemplateFiles(): Record<string, string> {
        return this.templateFiles;
    }
}

export class TemplateBundleFileLoader implements ITemplateBundleLoader {
    private readonly templateBundlePath: string;
    private readonly config: IndexFile;
    private readonly templateFiles: Record<string, string>;
    private static _logger: Logger | undefined;

    private static get logger(): Logger {
        if (!this._logger) {
            this._logger = initLogger(process.env.DEBUG === 'true', TemplateBundleFileLoader.name);
        }
        return this._logger;
    }

    constructor(templateBundlePath: string) {
        this.templateBundlePath = templateBundlePath;
        this.config = this.loadConfig();
        this.templateFiles = this.loadTemplateFiles();
    }

    private loadConfig(): IndexFile {
        const logger = TemplateBundleFileLoader.logger;
        const indexFilePath = path.join(this.templateBundlePath, 'index.json');

        if (!fs.existsSync(indexFilePath)) {
            logger.error(`❌ index.json not found: ${indexFilePath}`);
            throw new Error(`index.json not found in template bundle: ${indexFilePath}`);
        }

        try {
            logger.info(`📥 Loading index.json from ${indexFilePath}`);
            const rawConfig = JSON.parse(fs.readFileSync(indexFilePath, 'utf8'));

            if (!rawConfig.name || !Array.isArray(rawConfig.templates)) {
                logger.error('❌ Invalid index.json format: Missing required fields');
                throw new Error('Invalid index.json format: Missing required fields');
            }

            logger.info(`✅ Successfully loaded template bundle: ${rawConfig.name}`);
            return rawConfig as IndexFile;
        } catch (error) {
            const message = getErrorMessage(error);
            logger.error(`❌ Error reading index.json: ${message}`);
            throw new Error(`Failed to parse index.json: ${message}`, { cause: error });
        }
    }

    private loadTemplateFiles(): Record<string, string> {
        const logger = TemplateBundleFileLoader.logger;
        const templates: Record<string, string> = {};
        const templateDir = this.templateBundlePath;

        logger.info(`📂 Loading template files from: ${templateDir}`);

        // Keys use '/' on every platform so they match the paths written in index.json.
        const loadFilesRecursively = (dir: string, relativePath: string = '') => {
            for (const item of fs.readdirSync(dir)) {
                const filePath = path.join(dir, item);
                const relPath = relativePath ? `${relativePath}/${item}` : item;

                if (fs.statSync(filePath).isDirectory()) {
                    // Skip dependency and VCS folders; other dot-folders (e.g. .github) may hold templates.
                    if (item !== 'node_modules' && item !== '.git') {
                        loadFilesRecursively(filePath, relPath);
                    }
                } else if (item.includes('.')) {
                    templates[relPath] = fs.readFileSync(filePath, 'utf8');
                    logger.debug(`✅ Loaded template file: ${relPath}`);
                }
            }
        };

        loadFilesRecursively(templateDir);

        logger.info(`🎯 Total Templates Loaded: ${Object.keys(templates).length}`);
        return templates;
    }

    public getConfig(): IndexFile {
        return this.config;
    }

    public getTemplateFiles(): Record<string, string> {
        return this.templateFiles;
    }

}
