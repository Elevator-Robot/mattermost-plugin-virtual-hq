import {test} from 'node:test';
import assert from 'node:assert/strict';
import {seatedPresentation} from '../src/seating';
import type {Layout,Player} from '../src/types';

test('seated offsets align with actual chairs without changing simulation coordinates',()=>{
    const layout={desks:[{id:7,floor:'hq',seat:{x:4.5,y:5.5}}],objects:[
        {id:'meeting-chair',floor:'hq',kind:'chair',seat:{x:10.5,y:9.5}},
        {id:'sofa',floor:'hq',kind:'sofa',seat:{x:15.5,y:9.5}},
    ]} as Layout;
    const p={user_id:'me',floor:'hq',x:4.5,y:5.5,direction:3,posture:'sitting'} as Player;
    const before={...p};
    assert.deepEqual(seatedPresentation(layout,p),{x:0,y:14,chair:'chair-7',front:true});
    assert.deepEqual(p,before);
    assert.equal(seatedPresentation(layout,{...p,posture:'standing'}).y,4);
    assert.equal(seatedPresentation(layout,{...p,posture:'standing'}).front,false);
    assert.equal(seatedPresentation(layout,{...p,direction:0}).front,false);
    assert.equal(seatedPresentation(layout,{...p,floor:'elsewhere'}).chair,undefined);
    assert.equal(seatedPresentation(layout,{...p,x:10.5,y:9.5}).chair,'meeting-chair');
    assert.deepEqual(seatedPresentation(layout,{...p,x:15.5,y:9.5,direction:0}),{x:0,y:8,chair:undefined,front:false});
});
