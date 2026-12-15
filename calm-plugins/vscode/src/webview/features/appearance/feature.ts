import type { CanvasFeatureDefinition } from '../types';
import { AppearancePropertiesSurface } from './AppearancePropertiesSurface';

export const appearanceFeature: CanvasFeatureDefinition = {
    id: 'appearance',
    surfaces: { properties: AppearancePropertiesSurface },
};
