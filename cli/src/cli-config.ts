import { readFile, writeFile } from 'fs/promises';
import { initLogger, AuthPlugin, DirectUrlAuthPlugin } from '@finos/calm-shared';
import { existsSync, readFileSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import { pathToFileURL } from 'url';

export interface DirectUrlAuthConfig {
    module: string
    configPath?: string
    authenticatedHosts: string[]
}

export interface CLIConfig {
    calmHubUrl?: string
    allowedLinkTargets?: string[]
    allowedRemoteHosts?: string[]
    authPluginPath?: string
    directUrlAuthModule?: string
    directUrlAuthConfigPath?: string
    directUrlAuthAuthenticatedHosts?: string[]
}

export function getUserConfigLocation(): string {
    const homeDir = homedir();
    return join(homeDir, '.calm.json');
}

export async function saveCliConfig(config: CLIConfig): Promise<void> {
    const configFilePath = getUserConfigLocation();
    const json = JSON.stringify(config, null, 2) + '\n';
    await writeFile(configFilePath, json, 'utf8');
}

export async function loadCliConfig(): Promise<CLIConfig> {
    const logger = initLogger(false, 'calm-cli');

    const configFilePath = getUserConfigLocation();
    try {
        const config = await readFile(configFilePath, 'utf8');
        const parsed = JSON.parse(config) as CLIConfig;
        logger.debug('Parsed user config: ' + config);
        return mergeWithEnvVars(parsed);
    }
    catch (err) {
        if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
            logger.debug('No config file found at ' + configFilePath);
        } else {
            logger.error('Unexpected error loading user config: ' + String(err));
        }
        return mergeWithEnvVars({});
    }
}

/**
 * Merge the loaded config with environment variables, giving precedence to environment variables if they are set. This allows users to override config file values with environment variables, which can be useful for CI/CD or temporary overrides without modifying the config file.
 * @param config The config to merge with environment variables.
 * @returns The merged config.
 */
export function mergeWithEnvVars(config: CLIConfig): CLIConfig {
    return {
        calmHubUrl: process.env.CALM_HUB_URL || config.calmHubUrl,
        // Without the environment variable, so that init-config does not save a temporary permission.
        allowedLinkTargets: config.allowedLinkTargets,
        allowedRemoteHosts: process.env.CALM_ALLOWED_REMOTE_HOSTS ? process.env.CALM_ALLOWED_REMOTE_HOSTS.split(',') : config.allowedRemoteHosts,
        authPluginPath: process.env.CALM_AUTH_PLUGIN_PATH || config.authPluginPath,
        directUrlAuthModule: process.env.CALM_DIRECT_URL_AUTH_MODULE || config.directUrlAuthModule,
        directUrlAuthConfigPath: process.env.CALM_DIRECT_URL_AUTH_CONFIG_PATH || config.directUrlAuthConfigPath,
        directUrlAuthAuthenticatedHosts: process.env.CALM_DIRECT_URL_AUTH_AUTHENTICATED_HOSTS
            ? process.env.CALM_DIRECT_URL_AUTH_AUTHENTICATED_HOSTS.split(',').map(host => host.trim()).filter(Boolean)
            : config.directUrlAuthAuthenticatedHosts,
    };
}

/**
 * Reads the directories that a symbolic link in an output path can lead to. The CLI calls this only when it finds a link,
 * so a configuration file that is not valid does not affect other commands. It allows no link.
 */
export function readAllowedLinkTargets(): string[] {
    // An empty variable also replaces the list in the file, so that a user can allow nothing for one command.
    if (process.env.CALM_ALLOWED_LINK_TARGETS !== undefined) {
        return process.env.CALM_ALLOWED_LINK_TARGETS.split(',').map(target => target.trim()).filter(Boolean);
    }
    try {
        return getSavedLinkTargets(JSON.parse(readFileSync(getUserConfigLocation(), 'utf8')));
    } catch {
        return [];
    }
}

/** A list that is not valid counts as empty. The characters of a string would otherwise become paths, such as `/`. */
export function getSavedLinkTargets({ allowedLinkTargets }: CLIConfig): string[] {
    const isValid = Array.isArray(allowedLinkTargets) && allowedLinkTargets.every((target) => typeof target === 'string');
    return isValid ? allowedLinkTargets : [];
}

export function getDirectUrlAuthConfig(config: CLIConfig): DirectUrlAuthConfig | undefined {
    const hasDirectUrlAuthConfig = config.directUrlAuthModule !== undefined
        || config.directUrlAuthConfigPath !== undefined
        || config.directUrlAuthAuthenticatedHosts !== undefined;

    if (!hasDirectUrlAuthConfig) {
        return undefined;
    }

    return {
        module: config.directUrlAuthModule as string,
        configPath: config.directUrlAuthConfigPath,
        authenticatedHosts: config.directUrlAuthAuthenticatedHosts as string[],
    };
}

export function resolveHomeDir(path: string): string {
    if (path.startsWith('~')) {
        return join(homedir(), path.slice(1));
    }
    return path;
}

function isHost(value: string): boolean {
    if (!value || value !== value.trim() || value.includes('*')) {
        return false;
    }

    try {
        const url = new URL(`http://${value}`);
        return url.hostname.toLowerCase() === value.toLowerCase();
    } catch {
        return false;
    }
}

export function validateDirectUrlAuthConfig(config: unknown): asserts config is DirectUrlAuthConfig {
    if (!config || typeof config !== 'object') {
        throw new Error('directUrlAuth must be an object.');
    }

    const candidate = config as { module?: unknown; configPath?: unknown; authenticatedHosts?: unknown };
    if (typeof candidate.module !== 'string' || !candidate.module.trim()) {
        throw new Error('directUrlAuth.module must be a non-empty string.');
    }
    if (candidate.configPath !== undefined && (typeof candidate.configPath !== 'string' || !candidate.configPath.trim())) {
        throw new Error('directUrlAuth.configPath must be a non-empty string when specified.');
    }
    if (!Array.isArray(candidate.authenticatedHosts) || candidate.authenticatedHosts.length === 0) {
        throw new Error('directUrlAuth.authenticatedHosts must be a non-empty array of hostnames.');
    }
    if (!candidate.authenticatedHosts.every(host => typeof host === 'string' && isHost(host))) {
        throw new Error('directUrlAuth.authenticatedHosts must contain hostnames only; URLs, ports, paths, and wildcards are not supported.');
    }
}

async function loadPluginClassInstance<T>(
    filename: string,
    debug: boolean,
    logPrefix: string,
    validationMessage: string,
    constructorArgs: unknown[]
): Promise<T> {
    const logger = initLogger(debug, logPrefix);

    filename = resolveHomeDir(filename);

    if (!existsSync(filename)) {
        logger.error(`❌ ${logPrefix} file not found: ${filename}`);
        throw new Error(`❌ ${logPrefix} file not found: ${filename}`);
    }
    if (!filename.endsWith('.js')) {
        logger.error(`❌ ${logPrefix} file must have a .js extension: ${filename}`);
        throw new Error(`❌ ${logPrefix} file must have a .js extension: ${filename}`);
    }
    logger.info(`🔍 Loading ${logPrefix}: ${filename}`);

    try {
        const url = pathToFileURL(filename).href;
        const mod = await import(/* @vite-ignore */ url);
        const PluginClass = mod.default;
        if (typeof PluginClass !== 'function') {
            throw new Error(`❌ ${logPrefix} must export a default class. Did you forget to export default?`);
        }
        const instance = new PluginClass(...constructorArgs) as T;
        const candidate = instance as { getAuthHeaders?: unknown };
        if (typeof candidate.getAuthHeaders !== 'function') {
            throw new Error(validationMessage);
        }
        return instance;
    } catch (error) {
        logger.error(`❌ Error loading ${logPrefix}: ${error}`);
        throw new Error(`❌ Error loading ${logPrefix}: ${error}`, { cause: error });
    }
}

export async function loadAuthPlugin(filename: string, debug: boolean): Promise<AuthPlugin> {
    return loadPluginClassInstance<AuthPlugin>(
        filename,
        debug,
        'auth plugin',
        '❌ Auth plugin class must implement getAuthHeaders(url, requestBody): Promise<Record<string, string>>',
        []
    );
}

export async function loadDirectUrlAuthPlugin(config: DirectUrlAuthConfig, debug: boolean): Promise<DirectUrlAuthPlugin> {
    validateDirectUrlAuthConfig(config);
    return loadPluginClassInstance<DirectUrlAuthPlugin>(
        config.module,
        debug,
        'direct URL auth module',
        '❌ Direct URL auth module class must implement getAuthHeaders(url, requestBody): Promise<Record<string, string>>',
        [config.configPath ? resolveHomeDir(config.configPath) : undefined]
    );
}
