import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canWalk,colliders,direction,walls,wallTiles,floorBounds,gridWall,approachPoint,interactionTarget,targetDistance,playerStepClear} from '../src/world';
import type {Layout,Snapshot,Selection,Player} from '../src/types';
const layout=JSON.parse(readFileSync('server/default-office.json','utf8')) as Layout;
test('modular client walls, doorways, furniture and void exactly match Go collision projection',()=>{
    const fixture=JSON.parse(readFileSync('tests/fixtures/modular-office.json','utf8')) as {layout:Layout;collision:Record<string,string[]>};
    for(const [floor,rows] of Object.entries(fixture.collision)) {
        const blocks=colliders(fixture.layout,floor);
        rows.forEach((row,y)=>[...row].forEach((cell,x)=>assert.equal(canWalk(fixture.layout,blocks,x+0.5,y+0.5),cell==='1',`${floor} ${x},${y}`)));
    }
});
test('modular rendering outlines actual blocks, not fake empty bay rectangles',()=>{
    const fixture=JSON.parse(readFileSync('tests/fixtures/modular-office.json','utf8')) as {layout:Layout};
    const l=fixture.layout,bounds=floorBounds(l,'hq');
    const cells=new Set(wallTiles(l,'hq',bounds).map(t=>`${t.x},${t.y}`));
    assert.equal(cells.has(`${bounds.x},1`),false);
    for(let x=13;x<=18;x++)assert.ok(cells.has(`${x},${bounds.height-1}`));
    for(const room of l.rooms.filter(r=>r.floor==='hq')){
        assert.ok(cells.has(`${room.x},${room.y}`));
    }
});
test('player collision matches server swept circles and permits passing or overlap recovery',()=>{
    const self={user_id:'self',floor:'hq',x:10.5,y:10.5} as Player;
    const other={user_id:'other',floor:'hq',x:12.5,y:10.5,status:'offline',posture:'sitting'} as Player;
    const players=[self,other],clear=(x:number,y:number,nx:number,ny:number)=>playerStepClear(players,self,{x,y},{x:nx,y:ny});
    assert.equal(clear(11.5,10.5,12,10.5),false);
    assert.equal(clear(10.5,10.5,14.5,10.5),false);
    assert.equal(clear(11.5,9.5,13.5,11.5),false);
    assert.equal(clear(10.5,11.5,14.5,11.5),true);
    assert.equal(clear(12.4,10.5,11.8,10.5),true);
    assert.equal(clear(12.2,10.5,12.4,10.5),false);
    assert.equal(clear(12.2,10.5,13,10.5),false);
    other.floor='upstairs';
    assert.equal(clear(10.5,10.5,14.5,10.5),true);
});
test('interaction destinations are reachable adjacent tiles, not solid target centers',()=>{
    const state={layout,self_id:'me',players:[{user_id:'me',floor:'hq',x:14.5,y:10.5},{user_id:'other',floor:'hq',x:21.5,y:7.5}]} as Snapshot;
    for(const selection of [
        ...layout.objects.filter(o=>o.label || o.seat).map(o=>({kind:'object',id:o.id})),
        ...layout.rooms.map(r=>({kind:'room',id:r.id})),
        {kind:'player',id:'other'},
    ] as Selection[]) {
        const point=approachPoint(state,selection),target=interactionTarget(state,selection)!;
        assert.ok(point,`no approach for ${selection.id}`);
        assert.equal(canWalk(layout,colliders(layout,'hq'),point.x,point.y),true);
        assert.ok(targetDistance(point,target)<=1.1);
    }
    assert.deepEqual(approachPoint(state,{kind:'player',id:'me'}),{x:14.5,y:10.5});
    assert.equal(approachPoint(state,{kind:'object',id:'missing'}),undefined);
    state.players[1].floor='elsewhere';
    assert.equal(approachPoint(state,{kind:'player',id:'other'}),undefined);
    state.layout={...layout,objects:[...layout.objects,{id:'sealed',kind:'wall',label:'',floor:'hq',x:1,y:1,w:26,h:22,solid:true}]};
    assert.equal(approachPoint(state,{kind:'player',id:'other'}),undefined);
    assert.equal(approachPoint(state,{kind:'object',id:'coffee'}),undefined);
});
test('client collision geometry matches server room doors and furniture',()=>{
    const blocks=colliders(layout,'hq');
    assert.equal(canWalk(layout,blocks,14.5,10.5),true);
    assert.equal(canWalk(layout,blocks,6.5,9.5),true); // boardroom entrance
    assert.equal(canWalk(layout,blocks,3.5,9.5),false); // boardroom wall
    assert.equal(canWalk(layout,blocks,6.5,6.5),false); // conference table
    assert.equal(canWalk(layout,blocks,21.5,7.5),true); // sofa seat, not back
    assert.equal(canWalk(layout,blocks,21.5,6.5),false);
    assert.equal(canWalk(layout,blocks,NaN,4),false);
    assert.equal(walls(layout,'unknown').length,4);
});
test('directions use the same animation ordering as the server',()=>{
    assert.deepEqual([direction(0,1),direction(-1,0),direction(1,0),direction(0,-1)],[0,1,2,3]);
});
test('only rooms and the central hallway are walkable, with no exterior ring or side alleys',()=>{
    const blocks=colliders(layout,'hq');
    for(let y=0;y<layout.height;y++) for(let x=0;x<layout.width;x++) {
        const px=x+0.5,py=y+0.5;
        if(x===0 || y===0 || x===layout.width-1 || y===layout.height-1) {
            assert.equal(canWalk(layout,blocks,px,py),false,`open perimeter at ${x},${y}`);
        }
        if(!canWalk(layout,blocks,px,py)) continue;
        const room=layout.rooms.some(r=>px>=r.x+1 && px<r.x+r.w-1 && py>=r.y && py<r.y+r.h);
        assert.ok(room || (y>=10 && y<12),`unwanted passage at ${x},${y}`);
    }
    for(let x=1;x<layout.width-1;x++) for(const y of [10.5,11.5]) {
        assert.equal(canWalk(layout,blocks,x+0.5,y),true,`central hallway blocked at ${x},${y}`);
    }
});
test('wall tiles join by topology, have matching artwork and keep doorways clear',()=>{
    const tiles=wallTiles(layout,'hq'),cells=new Map(tiles.map(t=>[`${t.x},${t.y}`,t]));
    const atlas=JSON.parse(readFileSync('assets/office.json','utf8'));
    assert.equal(cells.size,tiles.length);
    assert.ok(tiles.some(t=>t.mask===5)); // vertical continuation
    assert.ok(tiles.some(t=>t.mask===10)); // horizontal continuation
    assert.ok(tiles.some(t=>t.mask===6)); // top-left corner, open interior
    for (const t of tiles) {
        assert.ok(atlas.frames[`wall_${t.mask}`],`missing connected wall frame ${t.mask}`);
        assert.equal(!!(t.mask&1),cells.has(`${t.x},${t.y-1}`));
        assert.equal(!!(t.mask&2),cells.has(`${t.x+1},${t.y}`));
        assert.equal(!!(t.mask&4),cells.has(`${t.x},${t.y+1}`));
        assert.equal(!!(t.mask&8),cells.has(`${t.x-1},${t.y}`));
    }
    for (const r of layout.rooms) for (let dx=-1;dx<=1;dx++) {
        const x=r.x+Math.floor(r.w/2)+dx,y=r.door==='top'?r.y:r.y+r.h-1;
        assert.equal(cells.has(`${x},${y}`),false,`blocked door for ${r.id}`);
    }
});
test('shared walls and explicit wall objects are drawn once with connected junctions',()=>{
    const wall={id:'crossbar',kind:'wall',floor:'hq',label:'',solid:true,x:4,y:4,w:5,h:1};
    const cross={...layout,rooms:[],objects:[wall,{...wall,id:'stem',x:6,y:2,w:1,h:5},wall]};
    const tiles=wallTiles(cross,'hq');
    assert.equal(tiles.find(t=>t.x===6 && t.y===4)?.mask,15);
    assert.equal(tiles.filter(t=>t.x===6 && t.y===4).length,1);
    assert.equal(gridWall({...wall,x:4.5}),false);
    assert.equal(gridWall(wall),true);
});
test('wall topology exactly covers the collision footprint',()=>{
    const cells=new Set(wallTiles(layout,'hq').map(t=>`${t.x},${t.y}`));
    for (const r of walls(layout,'hq')) for(let y=r.y;y<r.y+r.h;y++) for(let x=r.x;x<r.x+r.w;x++) {
        assert.ok(cells.has(`${x},${y}`));
    }
    for(const key of cells) {
        const [x,y]=key.split(',').map(Number);
        assert.equal(canWalk(layout,colliders(layout,'hq'),x+0.5,y+0.5),false);
    }
});
