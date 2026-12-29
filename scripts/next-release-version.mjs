// Prints the version that semantic-release would release from the current directory, or nothing. The log goes to
// stderr: it holds commit messages, which can contain any text, so a workflow must not read a version from it.
import semanticRelease from 'semantic-release';

const result = await semanticRelease({ dryRun: true }, { stdout: process.stderr, stderr: process.stderr }).catch(() => {
    // semantic-release has logged the error. Node would log it again, with its secrets.
    process.exitCode = 1;
});
if (result) {
    console.log(result.nextRelease.version);
}
