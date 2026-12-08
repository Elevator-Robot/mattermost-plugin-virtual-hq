import {test} from 'node:test';
import assert from 'node:assert/strict';
import {footOverlaps,furnitureFootprint,sweptFootOverlaps} from '../src/collision';
import type {OfficeObject} from '../src/types';

const object=(kind:string,w:number,h:number,block_h?:number)=>({kind,x:10,y:10,w,h,block_h,solid:true} as OfficeObject);
test('furniture collision follows visible cabinets and pots rather than empty placement padding',()=>{
    const coffee=furnitureFootprint(object('coffee',2,2));
    assert.equal(footOverlaps(coffee,11,10.5),false);
    assert.equal(footOverlaps(coffee,11,11.65),true);
    const plant=furnitureFootprint(object('plant',1,2));
    assert.equal(footOverlaps(plant,10.5,10.5),false);
    assert.equal(footOverlaps(plant,10.5,11.6),true);
    const sofa=furnitureFootprint(object('sofa',5,1.5,0.65));
    assert.equal(footOverlaps(sofa,12.5,11.5),false);
    assert.equal(footOverlaps(sofa,12.5,11),true);
});
test('round feet clear corners, while architecture and solid furniture stay blocked',()=>{
    const r={x:10,y:10,w:2,h:1};
    assert.equal(footOverlaps(r,9.84,9.84),false);
    assert.equal(footOverlaps(r,9.86,9.86),true);
    assert.equal(footOverlaps(r,11,10.5),true);
    assert.deepEqual(furnitureFootprint(object('void',4,5)),object('void',4,5));
});
test('routes cannot cross shallow furniture between otherwise walkable endpoints',()=>{
    const r={x:10,y:10.9,w:2,h:0.1};
    assert.equal(footOverlaps(r,11,10.5),false);
    assert.equal(footOverlaps(r,11,11.5),false);
    assert.equal(sweptFootOverlaps(r,{x:11,y:10.5},{x:11,y:11.5}),true);
    assert.equal(sweptFootOverlaps(r,{x:9.5,y:10.5},{x:9.5,y:11.5}),false);
});
