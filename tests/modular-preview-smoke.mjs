// Explicitly local: exercise the real Go preview, not Playwright route mocks.
import {chromium, expect} from '@playwright/test';
import {existsSync, mkdirSync, writeFileSync} from 'node:fs';
const origin = new URL(process.env.PREVIEW_ORIGIN || 'http://127.0.0.1:8463');
if (origin.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(origin.hostname)) throw new Error('Local preview only.');
const id = 'com.elevatorrobot.virtual-hq';
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),args:['--no-sandbox']});
const result = {synthetic_only:true,checks:[],errors:[]};
try {
    const page = await browser.newPage({viewport:{width:1660,height:1140}});
    let clientID;
    page.on('request', request => {
        if(new URL(request.url()).pathname.endsWith('/join')) clientID=request.postDataJSON()?.client_id;
    });
    page.on('pageerror', e => result.errors.push(e.message));
    page.on('response', response => {if(response.status()>=400) result.errors.push(`${response.status()} ${new URL(response.url()).pathname}`);});
    const snapshot = async () => {
        const response = await page.request.get(new URL('/preview/state', origin).href);
        if(response.status()!==200) throw new Error(`/preview/state: ${response.status()} ${await response.text()}`);
        return response.json();
    };
    const post = async (path, body) => {
        const response = await page.request.post(new URL(path, origin).href,{data:body,headers:{'X-Requested-With':'XMLHttpRequest'}});
        if(response.status()!==200) throw new Error(`${path}: ${response.status()} ${await response.text()}`);
        return response.json();
    };
    await page.goto(origin.href);
    try {await expect(page.locator('.erhq-canvas canvas')).toBeVisible({timeout:30000});}
    catch(error) {console.error(JSON.stringify(result,null,2));throw error;}
    await expect(page.getByLabel('Demo employees',{exact:true})).toBeVisible();
    await expect(page.locator('.erhq-header,.erhq-live')).toHaveCount(0);
    let data=await snapshot();
    expect(data.admin).toBe(true);
    expect(data.layout.building).toBeTruthy();
    result.checks.push('actual plugin renderer, administrator role, modular Go backend and preview controls');
    const chat=page.getByRole('complementary',{name:'Current room chat'});
    await expect(chat).toBeVisible();
    expect(Object.keys(data.channels)).toHaveLength(0);
    const firstSelf=data.players.find(p=>p.user_id===data.self_id);
    const linkedRoom=data.layout.rooms.find(r=>r.floor===firstSelf.floor&&firstSelf.x>=r.x&&firstSelf.x<r.x+r.w&&firstSelf.y>=r.y&&firstSelf.y<r.y+r.h);
    await chat.getByRole('button',{name:'Link chat channel',exact:true}).click();
    await chat.getByRole('radio',{name:/Town Square/}).check();
    await chat.getByRole('button',{name:'Save channel link',exact:true}).click();
    await expect(chat).toContainText('synthetic room chat');
    await chat.getByLabel('Message this room').fill('Local synthetic room-chat check.');
    await chat.getByRole('button',{name:'Send message',exact:true}).click();
    await expect(chat).toContainText('Local synthetic room-chat check.');
    result.checks.push('synthetic current-room transcript and explicit channel-message composer');
    const coffee=data.layout.objects.find(o=>o.kind==='coffee' && o.floor===data.players.find(p=>p.user_id===data.self_id).floor);
    expect(coffee).toBeTruthy();
    const clearFloor={x:coffee.x+coffee.w/2,y:coffee.y+0.5};
    await post(`/plugins/${id}/api/office/${data.team_id}/action`,{client_id:clientID,kind:'walk',...clearFloor});
    await expect.poll(async()=>{
        const next=await snapshot(),self=next.players.find(p=>p.user_id===next.self_id);
        return Math.hypot(self.x-clearFloor.x,self.y-clearFloor.y);
    },{timeout:20000}).toBeLessThan(0.05);
    result.checks.push('authoritative walking across formerly invisible coffee-counter collision padding');
    await page.getByLabel('Demo employees',{exact:true}).selectOption('50');
    await expect.poll(async ()=>(await snapshot()).players.length).toBe(50);
    expect((await snapshot()).layout.floors.length).toBeGreaterThan(1);
    result.checks.push('real membership reconciliation grows rooms, hallway and multiple floors for 50 employees');
    await page.getByLabel('Demo employees',{exact:true}).selectOption('4');
    await expect.poll(async ()=>(await snapshot()).players.length).toBe(4);
    await expect.poll(async ()=>(await snapshot()).layout.floors.length).toBe(1);
    result.checks.push('real offboarding reclaims empty generated space');
    data=await snapshot();
    const previousTiles = new Set(data.layout.building.tiles.map(t=>t.id));
    await page.getByRole('button',{name:'Office menu',exact:true}).click();
    await page.getByRole('menuitem',{name:'Building mode',exact:true}).click();
    await page.getByRole('button',{name:'Empty room Shared space'}).click();
    await page.getByText('Connection shortcuts · keyboard placement',{exact:true}).click();
    const empty=page.getByRole('button',{name:/Preview Empty room on (left|right) at row/});
    await empty.first().click();
    await page.getByRole('button',{name:'Place room',exact:true}).click();
    await expect(page.getByRole('status').filter({hasText:'Building saved and synchronized.'})).toBeVisible();
    data=await snapshot();
    const room=data.layout.building.tiles.find(t=>!previousTiles.has(t.id));
    expect(room?.type).toBe('empty');expect(room?.manual).toBe(true);
    const revision=data.layout.version;
    await page.getByRole('button',{name:'Restart office',exact:true}).click();
    await expect(page.getByRole('button',{name:'Restart office',exact:true})).toBeEnabled();
    await expect.poll(async ()=>(await snapshot()).players.find(p=>p.user_id===data.self_id)?.viewing).toBe(true);
    data=await snapshot();
    expect(data.layout.version).toBe(revision);
    expect(data.layout.building.tiles.some(t=>t.id===room.id)).toBe(true);
    result.checks.push('real building placement and revision/room preservation across an in-memory authority restart');
    await page.getByRole('button',{name:'Fit office map',exact:true}).click();
    mkdirSync('dist',{recursive:true});
    await page.screenshot({path:'dist/preview-modular-live.png'});
    // Remove only the empty manual room this smoke created.
    await post(`/plugins/${id}/api/office/${data.team_id}/building`,{revision:data.layout.building.revision,kind:'remove',id:room.id});
    await page.getByRole('button',{name:'Exit building mode',exact:true}).click();
    data=await snapshot();
    const self=data.players.find(p=>p.user_id===data.self_id);
    const colleague=data.players.find(p=>p.user_id!==data.self_id && p.floor===self.floor);
    expect(clientID).toBeTruthy();
    const goal={x:colleague.x+0.9,y:colleague.y};
    await post(`/plugins/${id}/api/office/${data.team_id}/action`,{client_id:clientID,kind:'walk',...goal});
    await expect.poll(async ()=>{
        const next=await snapshot(),p=next.players.find(p=>p.user_id===next.self_id);
        return Math.hypot(p.x-goal.x,p.y-goal.y);
    },{timeout:20000}).toBeLessThan(0.05);
    await page.locator('.erhq-canvas').focus();
    let selected=false;
    for(let i=0;i<20;i++) {
        await page.keyboard.press('e');
        await expect(page.getByRole('menu')).toBeVisible();
        if(await page.getByRole('menu',{name:`Actions for ${colleague.name}`,exact:true}).count()) {selected=true;break;}
    }
    expect(selected).toBe(true);
    result.checks.push('real authoritative walking and E-key colleague interaction');
    await page.keyboard.press('Escape');
    await page.getByRole('button',{name:'Return to Desk',exact:false}).click();
    await expect.poll(async ()=>{
        const next=await snapshot();return next.players.find(p=>p.user_id===next.self_id)?.posture;
    },{timeout:20000}).toBe('sitting');
    await expect(chat).toBeVisible();
    await page.screenshot({path:'dist/preview-room-chat.png'});
    const linkPath=`/plugins/${id}/api/office/${data.team_id}/room-channels`;
    const detailsResponse=await page.request.get(new URL(`${linkPath}?room=${encodeURIComponent(linkedRoom.id)}`,origin).href);
    expect(detailsResponse.status()).toBe(200);
    const details=await detailsResponse.json();
    await post(linkPath,{version:details.version,room_id:linkedRoom.id,channel_id:''});
    await expect(chat.getByLabel('Message this room')).toHaveCount(0);
    expect(Object.keys((await snapshot()).channels)).toHaveLength(0);
    result.checks.push('explicit room linking and unlinking preserve messages and return the preview to disconnected rooms');
    await page.getByRole('button',{name:'Exit office',exact:true}).click();
    expect(result.errors).toEqual([]);
    writeFileSync('dist/preview-modular-live.json',JSON.stringify(result,null,2)+'\n');
    console.log(JSON.stringify(result,null,2));
} finally {await browser.close();}
