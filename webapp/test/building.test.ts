import {test} from 'node:test';
import assert from 'node:assert/strict';
import {placement,blockPlacement,blockBounds,roomShape,type Draft} from '../src/building-model';
import type {BuildingState,RoomDefinition} from '../src/types';

test('building previews reject overlaps, missing hallway connections and excess capacity',()=>{
    const state={config:{floor_capacity:4},floors:[{id:'hq',bays:2}],tiles:[{floor:'hq',bay:0,side:'left',desk_ids:[1,2]}]} as BuildingState;
    const catalog={office:{capacity:2},open:{capacity:6}};
    assert.equal(placement(state,catalog,'hq',1,'left','office'),undefined);
    assert.match(placement(state,catalog,'hq',0,'left','office')!,/already/);
    assert.match(placement(state,catalog,'hq',2,'left','office')!,/spine limit/);
    assert.match(placement(state,catalog,'hq',1,'right','open')!,/exceed/);
});
test('room blocks size to desk count and quarter turns reflow their footprint',()=>{
    const d={width:10,height:10,capacity:4};
    const spec={desk_count:1,width:0,height:0,rotation:0};
    assert.deepEqual(roomShape(d,spec),{w:8,h:7,error:undefined});
    assert.deepEqual(roomShape(d,{...spec,desk_count:5}),{w:14,h:10,error:undefined});
    assert.deepEqual(roomShape(d,{...spec,desk_count:2,rotation:90}),{w:7,h:10,error:undefined});
    assert.match(roomShape(d,{...spec,desk_count:6,width:7,height:7}).error!,/Too small/);
});
test('block previews use real rectangles, shared walls and assignment-safe resizing',()=>{
    const state={config:{floor_capacity:32},floors:[{id:'hq',bays:6}],
        tiles:[{id:'one',type:'shared',grid:true,floor:'hq',bay:1,side:'left',x:4,y:16,width:10,height:10,desk_ids:[1,2,3,4],rotation:0}],
        assignments:{person:4}} as unknown as BuildingState;
    const catalog={shared:{width:10,height:10,capacity:4}} as unknown as Record<string,RoomDefinition>;
    const draft:Draft={type:'shared',side:'left',y:25,desk_count:2,width:0,height:0,rotation:0,mirrored:false};
    assert.equal(blockPlacement(state,catalog,'hq',draft),undefined);
    assert.match(blockPlacement(state,catalog,'hq',{...draft,y:24})!,/overlaps/);
    assert.match(blockPlacement(state,catalog,'hq',{...draft,y:60})!,/spine limit/);
    assert.equal(blockPlacement(state,catalog,'hq',{...draft,id:'one',y:16,desk_count:1}),undefined);
    state.assignments={a:1,b:2};
    assert.match(blockPlacement(state,catalog,'hq',{...draft,id:'one',y:16,desk_count:1})!,/Reassign/);
    assert.deepEqual(blockBounds(state.tiles[0],catalog),{x:4,y:16,w:10,h:10});
});
