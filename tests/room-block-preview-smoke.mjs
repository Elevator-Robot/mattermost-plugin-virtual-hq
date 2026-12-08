// Real browser + Go authority. Never accepts a production URL or credentials.
import {chromium,expect} from '@playwright/test';
import {mkdirSync,writeFileSync} from 'node:fs';
const origin=new URL(process.env.PREVIEW_ORIGIN||'http://127.0.0.1:18764');
if(origin.protocol!=='http:'||!['127.0.0.1','localhost'].includes(origin.hostname))throw new Error('Local preview only.');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
const result={synthetic_only:true,checks:[],errors:[]};
try{
    const page=await browser.newPage({viewport:{width:1660,height:1140}});
    page.on('pageerror',e=>result.errors.push(e.message));
    const snapshot=async()=>{const r=await page.request.get(new URL('/preview/state',origin).href);expect(r.status()).toBe(200);return r.json();};
    await page.goto(origin.href);
    await expect(page.locator('.erhq-canvas canvas')).toBeVisible({timeout:30000});
    let data=await snapshot();
    const assignments={...data.layout.building.assignments},originalIDs=data.layout.desks.map(d=>d.id);
    const originalTiles=new Set(data.layout.building.tiles.map(t=>t.id));
    const path=`/plugins/com.elevatorrobot.virtual-hq/api/office/${data.team_id}/building`;
    const post=async(body,status=200)=>{
        const r=await page.request.post(new URL(path,origin).href,{data:body,headers:{'X-Requested-With':'XMLHttpRequest'}});
        expect(r.status(),await r.text()).toBe(status);return r.json();
    };
    await page.getByRole('button',{name:'Office menu',exact:true}).click();
    await page.getByRole('menuitem',{name:'Building mode',exact:true}).click();
    const grid=page.getByRole('group',{name:'Room block grid',exact:true});
    const catalog=page.getByRole('button',{name:'Shared office 4 workstations',exact:true});
    await catalog.click();await page.getByLabel('Desks in office',{exact:true}).fill('2');
    await grid.scrollIntoViewIfNeeded();
    async function screen(x,y){
        return grid.evaluate((node,{x,y})=>{
            const p=node.createSVGPoint();p.x=x;p.y=y;const q=p.matrixTransform(node.getScreenCTM());return {x:q.x,y:q.y};
        },{x,y});
    }
    const drop=await screen(23,16),box=await grid.boundingBox();
    await catalog.dragTo(grid,{targetPosition:{x:drop.x-box.x,y:drop.y-box.y}});
    await expect.poll(async()=>(await snapshot()).layout.building.tiles.length).toBe(data.layout.building.tiles.length+1);
    data=await snapshot();
    let tile=data.layout.building.tiles.find(t=>!originalTiles.has(t.id)&&t.manual&&!t.protected&&t.type==='shared');
    expect(tile.desk_ids.length).toBe(2);expect(tile.grid).toBe(true);expect(tile.y).toBe(16);
    const id=tile.id;
    result.checks.push('native catalog drag-and-drop saves a content-sized two-desk office');
    const select=async()=>{
        const room=page.getByRole('button',{name:`Room block: Shared office (${id})`,exact:true});
        await room.click();
    };
    await select();await page.getByRole('button',{name:'Rotate room ↻ R',exact:true}).click();
    await page.getByRole('button',{name:'Apply room changes',exact:true}).click();
    await expect.poll(async()=>(await snapshot()).layout.building.tiles.find(t=>t.id===id).rotation).toBe(90);
    data=await snapshot();tile=data.layout.building.tiles.find(t=>t.id===id);
    expect(tile.width).toBe(7);expect(tile.height).toBe(10);
    result.checks.push('quarter-turn rotation changes the actual room footprint and survives server validation');
    await expect(page.getByRole('button',{name:'Extend hallway',exact:true})).toHaveCount(0);
    await select();await page.getByLabel('Room width',{exact:true}).fill('10');
    await page.getByLabel('Room length',{exact:true}).fill('11');
    await page.getByRole('button',{name:'Apply room changes',exact:true}).click();
    await expect.poll(async()=>(await snapshot()).layout.building.tiles.find(t=>t.id===id).height).toBe(11);
    data=await snapshot();
    expect(data.layout.building.floors[0].hall_end).toBe(26);
    await grid.scrollIntoViewIfNeeded();
    const start=await screen(23,21),target=await screen(9,29);
    await page.mouse.move(start.x,start.y);await page.mouse.down();
    await page.mouse.move(target.x,target.y,{steps:16});await page.mouse.up();
    await expect.poll(async()=>(await snapshot()).layout.building.tiles.find(t=>t.id===id).side).toBe('left');
    data=await snapshot();tile=data.layout.building.tiles.find(t=>t.id===id);
    expect(tile.y).toBe(24);expect(tile.width).toBe(10);
    expect(data.layout.building.assignments).toEqual(assignments);
    result.checks.push('resizing and whole-room pointer dragging persist without changing workstation ownership');
    const revision=data.layout.building.revision;
    await post({revision,kind:'transform',id,side:'left',y:7,desk_count:2,width:10,height:11,rotation:90},400);
    await post({revision:revision-1,kind:'transform',id,side:'right',y:24,desk_count:2,width:10,height:11,rotation:90},409);
    expect((await snapshot()).layout.building.revision).toBe(revision);
    result.checks.push('server rejects overlapping and stale edits without partial changes');
    page.once('dialog',dialog=>dialog.accept());
    await page.getByRole('button',{name:'Pack rooms without gaps',exact:true}).click();
    await expect.poll(async()=>(await snapshot()).layout.building.revision).toBe(revision+1);
    data=await snapshot();
    for(const side of ['left','right']){
        const rooms=data.layout.building.tiles.filter(t=>t.side===side&&t.floor==='hq').sort((a,b)=>a.y-b.y);
        for(let i=1;i<rooms.length;i++)expect(rooms[i].y).toBe(rooms[i-1].y+rooms[i-1].height-1);
    }
    expect(data.layout.building.floors[0].hall_end).toBe(Math.max(...data.layout.rooms.filter(r=>r.floor==='hq').map(r=>r.y+r.h-1)));
    expect(data.layout.building.assignments).toEqual(assignments);
    expect(originalIDs.every(id=>data.layout.desks.some(d=>d.id===id))).toBe(true);
    const saved=data.layout.building;
    await page.getByRole('button',{name:'Restart office',exact:true}).click();
    await expect.poll(async()=>(await snapshot()).layout.building).toEqual(saved);
    result.checks.push('packing removes fixed-bay gaps, keeps desk IDs, and persists across an authority restart');
    mkdirSync('dist',{recursive:true});
    await expect(grid.locator('.erhq-room-block')).toHaveCount(saved.tiles.filter(t=>t.floor==='hq').length);
    await grid.scrollIntoViewIfNeeded();
    const frames=()=>page.evaluate(()=>new Promise(resolve=>{let n=0;function frame(){if(++n===4)resolve();else requestAnimationFrame(frame);}requestAnimationFrame(frame);}));
    await frames();await page.screenshot({path:'dist/room-block-editor.png'});
    await page.getByRole('button',{name:'Exit building mode',exact:true}).click();
    await page.getByRole('button',{name:'Fit office map',exact:true}).click();
    await expect(page.locator('.erhq-canvas canvas')).toBeVisible();
    await frames();
    await page.screenshot({path:'dist/room-block-packed-office.png'});
    data=await snapshot();
    await post({revision:data.layout.building.revision,kind:'remove',id});
    expect(result.errors).toEqual([]);
    writeFileSync('dist/room-block-preview-smoke.json',JSON.stringify(result,null,2)+'\n');
    console.log(JSON.stringify(result,null,2));
}finally{await browser.close();}
