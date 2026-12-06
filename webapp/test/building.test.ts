import {test} from 'node:test';
import assert from 'node:assert/strict';
import {placement} from '../src/building-model';
import type {BuildingState} from '../src/types';

test('building previews reject overlaps, missing hallway connections and excess capacity',()=>{
    const state={config:{floor_capacity:4},floors:[{id:'hq',bays:2}],tiles:[{floor:'hq',bay:0,side:'left',desk_ids:[1,2]}]} as BuildingState;
    const catalog={office:{capacity:2},open:{capacity:6}};
    assert.equal(placement(state,catalog,'hq',1,'left','office'),undefined);
    assert.match(placement(state,catalog,'hq',0,'left','office')!,/already/);
    assert.match(placement(state,catalog,'hq',2,'left','office')!,/Extend/);
    assert.match(placement(state,catalog,'hq',1,'right','open')!,/exceed/);
});
