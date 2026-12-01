import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { formatStampTime, stampParts, wasUpdated } from './stampText.js';
import { WriteStampsText } from './WriteStampsText.js';

const CREATED = '2026-11-30T10:15:30.123Z';
const UPDATED = '2026-12-01T09:00:00.000Z';

describe('WriteStampsText', () => {
    it('says who created and updated the version, and when', () => {
        render(<WriteStampsText stamps={{ creationDateTime: CREATED, createdBy: 'alice', updateDateTime: UPDATED, updatedBy: 'bob' }} />);

        expect(screen.getByTestId('write-stamps')).toHaveTextContent(
            `Created ${formatStampTime(CREATED)} by alice · Updated ${formatStampTime(UPDATED)} by bob`
        );
    });

    it('marks each time up with the stored UTC time as its value and tooltip', () => {
        render(<WriteStampsText stamps={{ creationDateTime: CREATED, createdBy: 'alice', updateDateTime: UPDATED, updatedBy: 'bob' }} />);

        const times = screen.getAllByRole('time');
        expect(times.map((time) => time.getAttribute('datetime'))).toEqual([CREATED, UPDATED]);
        expect(times.map((time) => time.getAttribute('title'))).toEqual([CREATED, UPDATED]);
    });

    it('names the time zone of a time', () => {
        const expected = new Date(CREATED).toLocaleString(undefined, { timeZoneName: 'short' }).split(' ').pop();

        expect(formatStampTime(CREATED).endsWith(` ${expected}`)).toBe(true);
    });

    it('shows only the latest change when asked: the update when there is one', () => {
        render(<WriteStampsText latestOnly stamps={{ createdBy: 'alice', updatedBy: 'bob' }} />);

        expect(screen.getByTestId('write-stamps')).toHaveTextContent(/^Updated by bob$/);
    });

    it('shows only the latest change when asked: the creation when there is no update', () => {
        render(<WriteStampsText latestOnly stamps={{ creationDateTime: CREATED, createdBy: 'alice' }} />);

        expect(screen.getByTestId('write-stamps')).toHaveTextContent(`Created ${formatStampTime(CREATED)} by alice`);
        expect(screen.getByTestId('write-stamps')).not.toHaveTextContent('Updated');
    });

    it('shows only the creation when the update is the same', () => {
        render(<WriteStampsText stamps={{ creationDateTime: CREATED, createdBy: 'alice', updateDateTime: CREATED, updatedBy: 'alice' }} />);

        expect(screen.getByTestId('write-stamps')).toHaveTextContent(/^Created .* by alice$/);
        expect(screen.getAllByRole('time')).toHaveLength(1);
    });

    it('shows only the creation when the update fields are missing', () => {
        render(<WriteStampsText stamps={{ creationDateTime: CREATED, createdBy: 'alice' }} />);

        expect(screen.getByTestId('write-stamps')).toHaveTextContent(/^Created .* by alice$/);
    });

    it('renders nothing with no stamps', () => {
        const { container } = render(<WriteStampsText stamps={{}} />);
        render(<WriteStampsText />);

        expect(container).toBeEmptyDOMElement();
        expect(screen.queryByTestId('write-stamps')).not.toBeInTheDocument();
    });

    it('shows the update when only its writer differs', () => {
        expect(wasUpdated({ creationDateTime: CREATED, createdBy: 'alice', updateDateTime: CREATED, updatedBy: 'bob' })).toBe(true);
        expect(wasUpdated({ creationDateTime: CREATED, createdBy: 'alice', updateDateTime: CREATED, updatedBy: 'alice' })).toBe(false);
        expect(wasUpdated({ createdBy: 'alice' })).toBe(false);
    });

    it('keeps a stored value that is not a time', () => {
        expect(formatStampTime('yesterday')).toBe('yesterday');
        expect(stampParts({ creationDateTime: 'yesterday' })).toEqual([{ label: 'Created', dateTime: 'yesterday', by: undefined }]);
        expect(stampParts({})).toEqual([]);
    });
});
