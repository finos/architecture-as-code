import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { addLlmsDirective } from './add-llms-directive.mjs';

const DIRECTIVE = '> For the complete documentation index, see [llms.txt](https://docs.example.org/llms.txt).\n\n';

let build;

beforeEach(() => {
    build = mkdtempSync(join(tmpdir(), 'add-llms-directive-'));
});

afterEach(() => {
    rmSync(build, { recursive: true, force: true });
});

function write(path, content) {
    mkdirSync(dirname(join(build, path)), { recursive: true });
    writeFileSync(join(build, path), content);
}

function read(path) {
    return readFileSync(join(build, path), 'utf8');
}

describe('addLlmsDirective', () => {
    it('adds the directive to each copy that llms.txt links, and to no other .md file', () => {
        write(
            'llms.txt',
            '# Docs\n\n- [Intro](https://docs.example.org/intro.md): Start.\n- [Nodes](https://docs.example.org/core/nodes.md)\n',
        );
        write('intro.md', '# Intro\n\nBody.\n');
        write('core/nodes.md', '# Nodes\n');
        write('static/template.md', '# Template\n');

        addLlmsDirective(build);

        assert.equal(read('intro.md'), `${DIRECTIVE}# Intro\n\nBody.\n`);
        assert.equal(read('core/nodes.md'), `${DIRECTIVE}# Nodes\n`);
        assert.equal(read('static/template.md'), '# Template\n');
    });

    it('does not add the directive twice when it runs again', () => {
        write('llms.txt', '- [Intro](https://docs.example.org/intro.md)\n');
        write('intro.md', '# Intro\n');

        addLlmsDirective(build);
        const changed = addLlmsDirective(build);

        assert.deepEqual(changed, []);
        assert.equal(read('intro.md'), `${DIRECTIVE}# Intro\n`);
    });

    it('ignores links in descriptions and reads destinations with parentheses', () => {
        write(
            'llms.txt',
            '- [Guide](https://docs.example.org/guide_(intro).md): See [README](https://github.com/x/y/README.md) and [up](https://docs.example.org/..%2foutside.md).\n',
        );
        write('guide_(intro).md', '# Guide\n');
        writeFileSync(join(build, '..', 'outside.md'), '# Outside\n');

        try {
            addLlmsDirective(build);
            assert.equal(read('guide_(intro).md'), `${DIRECTIVE}# Guide\n`);
            assert.equal(readFileSync(join(build, '..', 'outside.md'), 'utf8'), '# Outside\n');
        } finally {
            rmSync(join(build, '..', 'outside.md'), { force: true });
        }
    });

    it('fails when an entry points outside the build directory', () => {
        write('llms.txt', '- [Up](https://docs.example.org/..%2foutside.md)\n');
        writeFileSync(join(build, '..', 'outside.md'), '# Outside\n');

        try {
            assert.throws(() => addLlmsDirective(build), /points outside/);
            assert.equal(readFileSync(join(build, '..', 'outside.md'), 'utf8'), '# Outside\n');
        } finally {
            rmSync(join(build, '..', 'outside.md'), { force: true });
        }
    });

    it('resolves copies and the index under a base URL', () => {
        write('llms.txt', '- [Intro](https://docs.example.org/calm/intro.md)\n');
        write('intro.md', '# Intro\n');

        addLlmsDirective(build, '/calm/');

        assert.equal(
            read('intro.md'),
            '> For the complete documentation index, see [llms.txt](https://docs.example.org/calm/llms.txt).\n\n# Intro\n',
        );
    });

    it('fails when llms.txt links a copy that does not exist', () => {
        write('llms.txt', '- [Gone](https://docs.example.org/gone.md)\n');

        assert.throws(() => addLlmsDirective(build), /gone\.md/);
    });
});
