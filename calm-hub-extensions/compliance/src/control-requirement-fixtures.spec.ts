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

const schemas = readdirSync(directory).filter(file => file.endsWith('.requirement.json'))
    .map(file => new URL(file, directory));
schemas.push(new URL('../fixtures/follow-up/rate-limiting.requirement.json', import.meta.url));

it.each(schemas.map(url => [url.pathname.split('/').at(-1), url] as const))(
    '%s conforms to the CALM control requirement meta schema',
    (_file, url) => {
        const requirement = JSON.parse(readFileSync(url, 'utf8'));
        expect(validate(requirement), ajv.errorsText(validate.errors)).toBe(true);
        expect(requirement.name).toBe(requirement.title);
    },
);
