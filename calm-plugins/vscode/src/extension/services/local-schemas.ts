import * as fs from 'fs';
import * as path from 'path';
import type { LocalSchema } from '../../core/local-schema';
import { isRealPathInside } from './path-resolver';

/**
 * Every JSON schema with an `$id` in the folders of `calm.schemas.additionalFolders`. A relative
 * folder is relative to each workspace folder and must stay within it. Where two files have one
 * `$id`, the later one wins.
 */
export async function loadLocalSchemas(
    folders: string[],
    workspaceRoots: string[],
    log: (message: string) => void,
): Promise<LocalSchema[]> {
    const schemas = new Map<string, LocalSchema>();
    const dirs = new Set(folders.flatMap((folder) => path.isAbsolute(folder)
        ? [path.normalize(folder)]
        : workspaceRoots.flatMap((root) => {
            const dir = path.resolve(root, folder);
            // The read logs a missing folder
            if (!fs.existsSync(dir) || isRealPathInside(dir, root)) return [dir];
            log(`Skipping schema folder outside workspace: '${folder}'`);
            return [];
        })));

    async function read(dir: string): Promise<void> {
        const entries = await fs.promises.readdir(dir, { withFileTypes: true });
        for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
            const file = path.join(dir, entry.name);
            if (entry.isDirectory() && entry.name !== 'node_modules' && !entry.name.startsWith('.')) {
                await read(file);
            } else if (entry.isFile() && entry.name.endsWith('.json')) {
                try {
                    const schema = JSON.parse(await fs.promises.readFile(file, 'utf-8')) as LocalSchema | null;
                    if (typeof schema?.$id === 'string') schemas.set(schema.$id, schema);
                } catch (err) {
                    log(`Cannot read schema '${file}': ${String(err)}`);
                }
            }
        }
    }

    for (const dir of dirs) {
        await read(dir).catch((err) => log(`Cannot read schema folder '${dir}': ${String(err)}`));
    }
    return [...schemas.values()];
}
