import { Spectral, Document } from '@stoplight/spectral-core';
import { Json } from '@stoplight/spectral-parsers';
import rules from './rules-architecture';
describe('architecture rules', () => {
    it('containers-must-not-be-actors-in-architecture flags actor containers', async () => {
        const doc = { nodes: [{ 'unique-id':'u','node-type':'actor' },{ 'unique-id':'s','node-type':'system' },{ 'unique-id':'t','node-type':'system' }],
            relationships: [
                { 'unique-id':'r1','relationship-type':{ 'composed-of':{ container:'u',nodes:['s'] } } },
                { 'unique-id':'r2','relationship-type':{ 'deployed-in':{ container:'u',nodes:['t'] } } },
                { 'unique-id':'r3','relationship-type':{ 'composed-of':{ container:'s',nodes:['t'] } } }] };
        const sp = new Spectral(); sp.setRuleset(rules);
        const res = (await sp.run(new Document(JSON.stringify(doc), Json))).filter(r=>r.code==='containers-must-not-be-actors-in-architecture');
        expect(res.map(r=>r.path.join('/'))).toEqual(['relationships/0/relationship-type/composed-of/container','relationships/1/relationship-type/deployed-in/container']);
    });

    it('containers-must-not-be-actors-in-architecture does not throw when nodes holds a null entry', async () => {
        const doc = {
            nodes: [null, { 'unique-id': 's', 'node-type': 'system' }],
            relationships: [{ 'unique-id': 'r', 'relationship-type': { 'composed-of': { container: 's', nodes: ['s'] } } }],
        };
        const sp = new Spectral();
        sp.setRuleset(rules);
        const res = await sp.run(new Document(JSON.stringify(doc), Json));
        expect(res.filter(r => r.code === 'containers-must-not-be-actors-in-architecture')).toEqual([]);
    });
});
