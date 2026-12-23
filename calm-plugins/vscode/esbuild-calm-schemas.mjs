import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * `calm-schemas.ts` gets the bundled meta-schemas with Vite's `import.meta.glob`, which esbuild
 * does not have. This inlines the same files into the extension host.
 */
export const inlineCalmSchemas = {
  name: 'inline-calm-schemas',
  setup(build) {
    build.onLoad({ filter: /[\\/]core[\\/]calm-schemas\.ts$/ }, async (args) => {
      const source = await fs.promises.readFile(args.path, 'utf-8');
      const glob = /import\.meta\.glob<[^(]*>\('([^']+)\/calm-schema-\*\/schema\/\*\.json',[^)]*\)/;
      const match = glob.exec(source);
      if (!match) throw new Error(`No schema glob in ${args.path}`);

      const modules = path.resolve(path.dirname(args.path), match[1]);
      const files = fs.readdirSync(modules)
        .filter((name) => name.startsWith('calm-schema-'))
        .flatMap((name) => fs.readdirSync(path.join(modules, name, 'schema'))
          .filter((file) => file.endsWith('.json'))
          .map((file) => path.join(modules, name, 'schema', file)));
      const entries = files.map((file) => `${JSON.stringify(file.split(path.sep).join('/'))}: require(${JSON.stringify(file)})`);
      return { contents: source.replace(glob, () => `{${entries.join(',')}}`), loader: 'ts' };
    });
  },
};
