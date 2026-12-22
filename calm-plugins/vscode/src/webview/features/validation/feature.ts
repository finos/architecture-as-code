import type { CanvasFeatureDefinition } from '../types';
import { requestValidation } from '../../stores/sync-bridge';

/** The extension host validates the file, and the results go to the Problems panel. */
export const validationFeature: CanvasFeatureDefinition = {
    id: 'validation',
    toolbarActions: [
        {
            id: 'validate',
            label: 'Validate',
            group: 'validation',
            order: 10,
            execute: () => requestValidation(),
        },
    ],
};
