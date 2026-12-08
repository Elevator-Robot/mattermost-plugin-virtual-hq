import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {floorBounds,wallTiles} from '../src/world';
import type {Layout} from '../src/types';

test('modular camera bounds trim unused side envelopes and follow each built floor',()=>{
    const {layout}=JSON.parse(readFileSync('tests/fixtures/modular-office.json','utf8')) as {layout:Layout};
    for(const floor of layout.building!.floors) {
        const bounds=floorBounds(layout,floor.id),rooms=layout.rooms.filter(r=>r.floor===floor.id);
        assert.equal(bounds.x,Math.min(...rooms.map(r=>r.x)));
        assert.equal(bounds.x+bounds.width,Math.max(...rooms.map(r=>r.x+r.w)));
        assert.ok(bounds.width<32);
        assert.equal(bounds.height,floor.hall_end!+1);
        assert.equal(floor.hall_end,Math.max(...rooms.map(r=>r.y+r.h-1)));
        const tiles=wallTiles(layout,floor.id,bounds);
        assert.ok(tiles.every(t=>t.x>=bounds.x && t.x<bounds.x+bounds.width && t.y>=bounds.y && t.y<bounds.y+bounds.height));
        for(let y=0;y<bounds.height;y++) {
            assert.equal(tiles.some(t=>t.x===bounds.x && t.y===y),
                rooms.some(r=>r.x===bounds.x && y>=r.y && y<r.y+r.h));
            assert.equal(tiles.some(t=>t.x===bounds.x+bounds.width-1 && t.y===y),
                rooms.some(r=>r.x+r.w===bounds.x+bounds.width && y>=r.y && y<r.y+r.h));
        }
        for(let y=7;y<bounds.height;y++)for(const x of [13,18]) {
            if(!rooms.some(r=>x>=r.x && x<r.x+r.w && y>=r.y && y<r.y+r.h)) {
                assert.ok(tiles.some(t=>t.x===x && t.y===y),'unused corridor connection needs a visible wall');
            }
        }
    }
    const legacy={...layout,building:undefined};
    assert.deepEqual(floorBounds(legacy,'hq'),{x:0,y:0,width:layout.width,height:layout.height});
});
