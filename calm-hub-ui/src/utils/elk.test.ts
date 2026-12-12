import { describe, expect, it, vi } from 'vitest';
import { resetElk, sharedElk } from './elk.js';

describe('resetElk', () => {
    it('starts a new ELK after a reset, and a late reset of the old one leaves the new one running', async () => {
        const stuck = await sharedElk();
        const stopStuck = vi.spyOn(stuck, 'terminateWorker').mockImplementation(() => undefined);
        resetElk(stuck);
        expect(stopStuck).toHaveBeenCalled();

        const replacement = await sharedElk();
        expect(replacement).not.toBe(stuck);
        const stopReplacement = vi.spyOn(replacement, 'terminateWorker').mockImplementation(() => undefined);

        // A second layout that was running on the stuck ELK times out later.
        resetElk(stuck);
        expect(stopReplacement).not.toHaveBeenCalled();
        expect(await sharedElk()).toBe(replacement);
    });
});
