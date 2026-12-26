import { readFile, readdir } from 'node:fs/promises';
import { architectureInput, compareIds } from './inputs.js';
import { readAssessment } from './threat-model.js';

export const fixtures = new URL('../fixtures/', import.meta.url);

export async function readJson(file: URL): Promise<unknown> {
    return JSON.parse(await readFile(file, 'utf8'));
}

export async function loadAssessmentFixture(name: string) {
    const decoratorFile = new URL(`threat-model/${name}`, fixtures);
    const decorator = await readJson(decoratorFile) as { target: [string] };
    const architectureFile = new URL(decorator.target[0], decoratorFile);
    const architecture = architectureInput(await readJson(architectureFile));
    return { architecture, assessment: readAssessment(architecture, decorator, decoratorFile, architectureFile) };
}

export async function assessmentFixtureNames(): Promise<string[]> {
    const files = await readdir(new URL('threat-model/', fixtures));
    return files.filter(file => file.endsWith('.decorator.json')).sort(compareIds);
}
