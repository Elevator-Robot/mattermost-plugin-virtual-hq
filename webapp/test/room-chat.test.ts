import {test} from 'node:test';
import assert from 'node:assert/strict';
import {currentRoom} from '../src/room-chat';
import type {Snapshot} from '../src/types';

test('room chat follows position, floor and doorway boundaries rather than selected objects',()=>{
    const data={self_id:'me',players:[{user_id:'me',floor:'hq',x:3,y:4}],layout:{rooms:[
        {id:'office',floor:'hq',x:1,y:1,w:6,h:6},
        {id:'upstairs',floor:'floor-2',x:1,y:1,w:6,h:6},
    ]}} as Snapshot;
    assert.equal(currentRoom(data)?.id,'office');
    data.players[0].x=7;
    assert.equal(currentRoom(data),undefined);
    data.players[0].x=3;data.players[0].floor='floor-2';
    assert.equal(currentRoom(data)?.id,'upstairs');
    data.players=[];
    assert.equal(currentRoom(data),undefined);
});
