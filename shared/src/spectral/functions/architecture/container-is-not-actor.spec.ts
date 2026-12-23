import { asContext } from '../spectral-test-helpers';
import { containerIsNotActor } from './container-is-not-actor';

const document = {
    data: {
        nodes: [
            { 'unique-id': 'user', 'node-type': 'actor' },
            { 'unique-id': 'system', 'node-type': 'system' },
        ],
    },
};

describe('containerIsNotActor', () => {
    it('returns no results when there is no input', () => {
        expect(containerIsNotActor(undefined, null, asContext({ document }))).toEqual([]);
    });

    it('returns no results when the container is not an actor', () => {
        expect(containerIsNotActor('system', null, asContext({ document }))).toEqual([]);
    });

    it('returns no results when the container is not a known node', () => {
        expect(containerIsNotActor('missing', null, asContext({ document }))).toEqual([]);
    });

    it('ignores entries in nodes that are not objects', () => {
        const withNull = { data: { nodes: [null, 'text', { 'unique-id': 'user', 'node-type': 'actor' }] } };
        expect(containerIsNotActor('user', null, asContext({ document: withNull, path: [] }))).toHaveLength(1);
        expect(containerIsNotActor('system', null, asContext({ document: withNull, path: [] }))).toEqual([]);
    });

    it('returns no results when nodes is missing or not an array', () => {
        expect(containerIsNotActor('user', null, asContext({ document: { data: {} } }))).toEqual([]);
        expect(containerIsNotActor('user', null, asContext({ document: { data: { nodes: 'x' } } }))).toEqual([]);
    });

    it('returns a message when the container is an actor', () => {
        const path = ['relationships', 0, 'relationship-type', 'composed-of', 'container'];
        const result = containerIsNotActor('user', null, asContext({ document, path }));
        expect(result).toEqual([{
            message: '\'user\' is an actor and cannot be the container of a composed-of or deployed-in relationship.',
            path,
        }]);
    });
});
