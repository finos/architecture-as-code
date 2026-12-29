import { asContext } from '../spectral-test-helpers';
import { interfaceIdExistsOnNode } from './interface-id-exists-on-node';

describe('interfaceIdExistsOnNode', () => {
    it('should return an empty array when there is no input', () => {
        const input = null;
        const context = {
            document: {
                data: {}
            }
        };

        const result = interfaceIdExistsOnNode(input, null, asContext(context));
        expect(result).toEqual([]);
    });

    it('should return an empty array when input has no interfaces', () => {
        const input = {};
        const context = {
            document: {
                data: {}
            }
        };

        const result = interfaceIdExistsOnNode(input, null, asContext(context));
        expect(result).toEqual([]);
    });

    it('should return a message when input is a connect relationship missing a node', () => {
        const input = { interfaces: ['intf1'] };
        const context = {
            document: {
                data: {}
            },
            path: ['/relationships/0/connects/destination']
        };

        const result = interfaceIdExistsOnNode(input, null, asContext(context));
        expect(result.length).toBe(1);
        expect(result[0].message).toBe('Invalid connects relationship - no node defined.');
        expect(result[0].path).toEqual(['/relationships/0/connects/destination']);
    });

    it('should return an empty array when the node and interface exists', () => {
        const input = { node: 'node1', interfaces: ['intf1'] };
        const context = {
            document: {
                data: {
                    nodes: [
                        {
                            'unique-id': 'node1',
                            'interfaces': [
                                { 'unique-id': 'intf1' } // will match this interface
                            ]
                        }
                    ]
                }
            }
        };

        const result = interfaceIdExistsOnNode(input, null, asContext(context));
        expect(result).toEqual([]);
    });

    it('should return a message when the target node has no interfaces', () => {
        const input = { node: 'node1', interfaces: ['intf2'] };
        const context = {
            document: {
                data: {
                    nodes: [{ 'unique-id': 'node1' }]
                }
            },
            path: ['/relationships/0/connects/destination']
        };

        const result = interfaceIdExistsOnNode(input, null, asContext(context));
        expect(result.length).toBe(1);
        expect(result[0].message).toBe(`Node with unique-id ${input.node} has no interfaces defined, expected interfaces [${input.interfaces}].`);
    });

    it('should return a message when the interface does not exist', () => {
        const input = { node: 'node1', interfaces: ['intf2'] };
        const context = {
            document: {
                data: {
                    nodes: [
                        {
                            'unique-id': 'node1',
                            'interfaces': [
                                { 'unique-id': 'intf1' }
                            ]
                        }
                    ]
                }
            },
            path: ['/relationships/0/connects/destination']
        };

        const result = interfaceIdExistsOnNode(input, null, asContext(context));
        expect(result.length).toBe(1);
        expect(result[0].message).toBe(`Referenced interface with ID '${input.interfaces[0]}' was not defined on the node with ID '${input.node}'.`);
        expect(result[0].path).toEqual(['/relationships/0/connects/destination']);
    });

    it.each(['bob\'s-service', 'a\' || @[\'unique-id\'] == \'other'])('should check the node with the ID %s', (nodeId) => {
        const context = {
            document: {
                data: {
                    nodes: [
                        { 'unique-id': nodeId, 'interfaces': [{ 'unique-id': 'intf1' }] },
                        { 'unique-id': 'other', 'interfaces': [{ 'unique-id': 'intf2' }] }
                    ]
                }
            },
            path: ['/relationships/0/connects/destination']
        };

        expect(interfaceIdExistsOnNode({ node: nodeId, interfaces: ['intf1'] }, null, asContext(context))).toEqual([]);
        expect(interfaceIdExistsOnNode({ node: nodeId, interfaces: ['intf2'] }, null, asContext(context))).toHaveLength(1);
    });

    it('should return an empty array when a singular interface exists', () => {
        const input = { node: 'node1', interface: 'intf1' };
        const context = {
            document: {
                data: {
                    nodes: [
                        {
                            'unique-id': 'node1',
                            'interfaces': [
                                { 'unique-id': 'intf1' }
                            ]
                        }
                    ]
                }
            }
        };

        const result = interfaceIdExistsOnNode(input, null, asContext(context));
        expect(result).toEqual([]);
    });

    it('should return a message when a singular interface does not exist', () => {
        const input = { node: 'node1', interface: 'intf2' };
        const context = {
            document: {
                data: {
                    nodes: [
                        {
                            'unique-id': 'node1',
                            'interfaces': [
                                { 'unique-id': 'intf1' }
                            ]
                        }
                    ]
                }
            },
            path: ['/relationships/0/connects/destination']
        };

        const result = interfaceIdExistsOnNode(input, null, asContext(context));
        expect(result.length).toBe(1);
        expect(result[0].message).toBe(`Referenced interface with ID '${input.interface}' was not defined on the node with ID '${input.node}'.`);
        expect(result[0].path).toEqual(['/relationships/0/connects/destination']);
    });

    it('should report a missing interface once when both singular and plural forms reference it', () => {
        const input = { node: 'node1', interface: 'intf2', interfaces: ['intf2'] };
        const context = {
            document: {
                data: {
                    nodes: [
                        {
                            'unique-id': 'node1',
                            'interfaces': [
                                { 'unique-id': 'intf1' }
                            ]
                        }
                    ]
                }
            },
            path: ['/relationships/0/connects/destination']
        };

        const result = interfaceIdExistsOnNode(input, null, asContext(context));
        expect(result.length).toBe(1);
        expect(result[0].message).toBe(`Referenced interface with ID 'intf2' was not defined on the node with ID '${input.node}'.`);
    });

    it('should return a message when one interface does not exist', () => {
        const input = { node: 'node1', interfaces: ['intf1', 'intf2'] };
        const context = {
            document: {
                data: {
                    nodes: [
                        {
                            'unique-id': 'node1',
                            'interfaces': [
                                { 'unique-id': 'intf1' }
                            ]
                        }
                    ]
                }
            },
            path: ['/relationships/0/connects/destination']
        };

        const result = interfaceIdExistsOnNode(input, null, asContext(context));
        expect(result.length).toBe(1);
        expect(result[0].message).toBe(`Referenced interface with ID '${input.interfaces[1]}' was not defined on the node with ID '${input.node}'.`);
        expect(result[0].path).toEqual(['/relationships/0/connects/destination']);
    });
});