// Prints the version of the next release of the package in the current directory, or nothing. With --notes, prints
// the release notes instead. The log goes to stderr: it holds commit messages, which can contain any text, so a
// workflow must not read a version from it.
//
// This uses the engine of semantic-release. The semantic-release package itself depends on @semantic-release/npm,
// which brings npm into the tree, and an override cannot fix the packages that npm bundles.
import semanticRelease, { getLogger, resolveConfig, resolveEnvCi } from '@semantic-release/core';

const context = { cwd: process.cwd(), env: process.env, stdout: process.stderr, stderr: process.stderr };
context.envCi = resolveEnvCi(context);
context.logger = getLogger(context);

const { options, plugins } = await resolveConfig(context, { dryRun: true }, { buildPlugins: true });
context.options = options;

const result = await semanticRelease({ context, plugins }).catch(() => {
    // semantic-release has logged the error. Node would log it again, with its secrets.
    process.exitCode = 1;
});
if (result) {
    const { version, notes } = result.nextRelease;
    console.log(process.argv.includes('--notes') ? notes.trim() : version);
}
