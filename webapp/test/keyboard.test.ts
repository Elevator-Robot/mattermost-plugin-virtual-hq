import {test} from 'node:test';
import assert from 'node:assert/strict';
import {keyboardTargets} from '../src/world';
import type {Snapshot} from '../src/types';

test('E targets every clickable environment category, including colleagues and self',()=>{
    const s={
        self_id:'me',players:[{user_id:'me',floor:'hq',x:5.5,y:5.5},{user_id:'colleague',floor:'hq',x:6.5,y:5.5},
            {user_id:'other-floor',floor:'upstairs',x:5.5,y:5.5},{user_id:'far',floor:'hq',x:50,y:50}],
        layout:{rooms:[{id:'office',floor:'hq',x:1,y:1,w:8,h:8,door:'right'}],
            desks:[{id:9,floor:'hq',x:4,y:3,seat:{x:5.5,y:5.5}}],
            objects:[{id:'coffee',kind:'coffee',label:'Coffee',floor:'hq',x:7,y:3,w:2,h:1},
                {id:'decoration',kind:'plant',label:'',floor:'hq',x:5,y:5,w:1,h:1}]},
    } as Snapshot;
    const targets=keyboardTargets(s),ids=targets.map(t=>t.id);
    for(const id of ['me','colleague','office','desk-9','chair-9','coffee']) assert.ok(ids.includes(id),id);
    for(const id of ['far','other-floor','decoration']) assert.ok(!ids.includes(id),id);
    assert.equal(ids.at(-1),'me');
    assert.deepEqual(targets,keyboardTargets(s));
});
