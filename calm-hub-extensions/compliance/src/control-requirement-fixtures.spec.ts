import { readdirSync, readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import { expect, it } from 'vitest';

const directory = new URL('../fixtures/controls-req-framework/', import.meta.url);
const metaSchema = JSON.parse(readFileSync(
    new URL(import.meta.resolve('@finos/calm-schema/schema/control-requirement.json')),
    'utf8',
));
const ajv = new Ajv2020();
const validate = ajv.compile(metaSchema);

it.each(readdirSync(directory).filter(file => file.endsWith('.requirement.json')))(
    '%s conforms to the CALM control requirement meta schema',
    file => {
        const requirement = JSON.parse(readFileSync(new URL(file, directory), 'utf8'));
        expect(validate(requirement), ajv.errorsText(validate.errors)).toBe(true);
        expect(requirement.name).toBe(requirement.title);
    },
);
