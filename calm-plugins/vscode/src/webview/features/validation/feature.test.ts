import { describe, expect, it, vi } from 'vitest';
import { validationFeature } from './feature';
import type { CanvasFeatureRuntime } from '../types';

const request = vi.hoisted(() => vi.fn());
vi.mock('../../stores/sync-bridge', () => ({ requestValidation: request }));

describe('Validate action', () => {
    it('asks the extension host to validate', () => {
        validationFeature.toolbarActions![0].execute!({} as CanvasFeatureRuntime);

        expect(request).toHaveBeenCalledOnce();
    });
});
