import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canWalk,colliders,direction,walls} from '../src/world';
import type {Layout} from '../src/types';
const layout=JSON.parse(readFileSync('server/default-office.json','utf8')) as Layout;
test('client collision geometry matches server room doors and furniture',()=>{
    const blocks=colliders(layout,'hq');
    assert.equal(canWalk(layout,blocks,26.5,14.5),true);
    assert.equal(canWalk(layout,blocks,9.5,12.5),true); // boardroom entrance
    assert.equal(canWalk(layout,blocks,4.5,12.5),false); // boardroom wall
    assert.equal(canWalk(layout,blocks,7.5,7.5),false); // conference table
    assert.equal(canWalk(layout,blocks,38.5,7.5),true); // sofa seat, not back
    assert.equal(canWalk(layout,blocks,38.5,6.5),false);
    assert.equal(canWalk(layout,blocks,NaN,4),false);
    assert.equal(walls(layout,'unknown').length,4);
});
test('directions use the same animation ordering as the server',()=>{
    assert.deepEqual([direction(0,1),direction(-1,0),direction(1,0),direction(0,-1)],[0,1,2,3]);
});
