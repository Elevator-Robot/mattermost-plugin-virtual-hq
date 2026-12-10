import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {newFurniture,placementReason,relocateGroup,interiorCatalog,wallMaterial} from '../src/furnishing-model';
import type {Layout} from '../src/types';
const initial=JSON.parse(readFileSync('tests/fixtures/modular-office.json','utf8')).layout as Layout;
test('moving a workstation carries every part and chair without mutating the saved group',()=>{
    const desk=initial.furniture!.find(g=>g.kind==='desk')!;
    const original=structuredClone(desk),moved=relocateGroup(initial,desk,{x:desk.x+1.3,y:desk.y+.1});
    assert.equal(moved.x,desk.x+1);assert.equal(moved.y,desk.y);
    assert.equal(moved.parts.length,2);
    assert.equal(moved.parts[0].kind,'desk');assert.equal(moved.parts[1].kind,'chair');
    assert.equal(moved.parts[1].x,desk.parts[1].x+1);
    assert.deepEqual(desk,original);
});
test('furniture previews reserve the full group, walls, fixed architecture and doorway',()=>{
    const l=structuredClone(initial),r=l.rooms.find(r=>r.id==='engineering')!;
    const desk=l.furniture!.find(g=>g.kind==='desk')!;
    const plant=newFurniture('plant','hq')!;
    const over=relocateGroup(l,plant,{x:desk.x,y:desk.y});
    assert.match(placementReason(l,over)!,/overlap/);
    assert.match(placementReason(l,{...over,x:r.x})!,/inside/);
    assert.match(placementReason(l,{...over,room_id:r.id,x:r.x+r.w-2,y:r.y+Math.floor(r.h/2)})!,/doorway/);
    assert.match(placementReason(l,{...over,floor:'missing'})!,/inside/);
    assert.equal(newFurniture('elevator','hq'),undefined);
});
test('decorations snap to half tiles, and materials use only locally bundled choices',()=>{
    const plant=newFurniture('plant','hq')!,moved=relocateGroup(initial,plant,{x:10.3,y:16.6});
    assert.equal(moved.x,10.5);assert.equal(moved.y,16.5);
    assert.equal(interiorCatalog.floors.length,4);assert.equal(interiorCatalog.walls.length,4);
    assert.equal(wallMaterial(initial,'hq',10,0),'sage');
});
