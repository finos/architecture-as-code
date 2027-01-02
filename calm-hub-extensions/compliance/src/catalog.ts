import { createHash } from 'node:crypto';
import { load } from 'js-yaml';

export const catalogSource = Object.freeze({
    release: 'core/core/v2026.11',
    commit: '56a388a18a6f2fdf13d933a0f9eddb16c8c9ccac',
    url: 'https://github.com/finos/common-cloud-controls/blob/56a388a18a6f2fdf13d933a0f9eddb16c8c9ccac/catalogs/core/core/controls.yaml',
});

export function verifyCatalogSource(yaml: string): void {
    const digest = createHash('sha256').update(yaml.replaceAll('\r\n', '\n')).digest('hex');
    if (digest !== 'bc91fefa0e19248e991073932b70fe401178319675080352156c85727dfba5a3') {
        throw new Error(`Expected the Core controls.yaml from ${catalogSource.commit}.`);
    }
}

interface CatalogControl {
    id: string;
    title: string;
    'assessment-requirements': { id: string; text: string; applicability: string[] }[];
}

export function readCatalog(yaml: string) {
    const catalog = load(yaml) as { controls?: CatalogControl[] };
    if (!Array.isArray(catalog?.controls) || !catalog.controls.every(control => /^CCC\.Core\.CN\d+$/.test(control.id))) {
        throw new Error(`Expected CCC Core catalog ${catalogSource.release}.`);
    }
    return catalog.controls.filter(control => control['assessment-requirements']?.length).map(control => ({
        id: control.id,
        name: control.title,
        requirements: control['assessment-requirements'].map(requirement => ({
            id: requirement.id,
            text: requirement.text.trim(),
            tlp: requirement.applicability,
        })),
    }));
}
