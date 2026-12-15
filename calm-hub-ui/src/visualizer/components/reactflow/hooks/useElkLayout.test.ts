import { describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import type { ELK } from 'elkjs/lib/elk-api.js';
import type { CalmArchitectureSchema } from '@finos/calm-models/types';
import { parseCALMData } from '../utils/calmTransformer.js';
import { ElkLayoutTimeout, layoutWithElk } from '../utils/elkLayout.js';
import { resetElk } from '../../../../utils/elk.js';
import { useElkLayout } from './useElkLayout.js';

const stuck = {} as ELK;
vi.mock('../../../../utils/elk.js', () => ({ sharedElk: () => Promise.resolve(stuck), resetElk: vi.fn() }));
vi.mock('../utils/elkLayout.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../utils/elkLayout.js')>()),
    layoutWithElk: vi.fn(),
}));

const parsed = parseCALMData({
    nodes: [{ 'unique-id': 'a', name: 'A', description: 'A', 'node-type': 'service' }],
    relationships: [],
} as unknown as CalmArchitectureSchema);

describe('useElkLayout', () => {
    it('stops the stuck ELK worker after a timeout, and keeps the basic layout', async () => {
        vi.mocked(layoutWithElk).mockRejectedValueOnce(new ElkLayoutTimeout(stuck));
        const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
        const { result } = renderHook(() => useElkLayout(parsed, false, 1, [], { current: false }));
        await waitFor(() => expect(result.current.ready).toBe(true));
        expect(resetElk).toHaveBeenCalledWith(stuck);
        expect(result.current.geometry?.nodes).toBeUndefined();
        quiet.mockRestore();
    });
});
