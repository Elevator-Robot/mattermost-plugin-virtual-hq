import {test,expect} from '@playwright/test';
import {mkdirSync,readFileSync} from 'node:fs';
import {starterLayout} from '../scripts/starter-layout.mjs';
const id='com.elevatorrobot.virtual-hq';
async function officeMenu(page,label) {
    await page.getByRole('button',{name:'Office menu',exact:true}).click();
    await page.getByRole('menu',{name:'Office menu',exact:true}).getByRole('menuitem',{name:label,exact:true}).click();
}
async function composer(page) {
    await page.locator('.erhq-canvas').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('Disappears in 6s')).toBeFocused();
}
async function overview(page) {
    await page.getByRole('button',{name:'Fit office map'}).click();
    // Apply the camera before computing pixel hit targets.
    await page.evaluate(()=>new Promise(resolve=>{
        let frames=0;
        const next=()=>++frames===4 ? resolve() : requestAnimationFrame(next);
        requestAnimationFrame(next);
    }));
}
async function modularPoint(page,data,x,y){
    const b=await page.locator('.erhq-canvas canvas').boundingBox(),rooms=data.layout.rooms.filter(r=>r.floor==='hq');
    const left=Math.min(13,...rooms.map(r=>r.x)),right=Math.max(19,...rooms.map(r=>r.x+r.w));
    const height=data.layout.building.floors[0].hall_end+1,zoom=Math.min(b.width/((right-left)*32),b.height/(height*32));
    return {x:b.x+(x-left)*32*zoom,y:b.y+y*32*zoom};
}
async function arriveAtClickedTarget(page,data,calls,previousWalks=0) {
    await expect.poll(()=>calls.filter(c=>c.body?.kind==='walk').length).toBeGreaterThan(previousWalks);
    const goal=calls.findLast(c=>c.body?.kind==='walk').body;
    Object.assign(data.players[0],{x:goal.x,y:goal.y,posture:'standing'});
    data.sequence++;
    await page.evaluate(({id,data})=>window.ws[`custom_${id}_state`]({data}),{id,data});
}
async function clickSelf(page,data,touch=false) {
    await page.getByRole('button',{name:'Center on my character',exact:true}).click();
    await page.evaluate(()=>new Promise(resolve=>{let n=0;function frame(){if(++n===4)resolve();else requestAnimationFrame(frame);}requestAnimationFrame(frame);}));
    const box=await page.locator('.erhq-canvas canvas').boundingBox(),p=data.players[0],l=data.layout;
    const zoom=Math.max(2.4,box.width/(l.width*32),box.height/(l.height*32));
    const screen=(value,size,extent)=>Math.max(size-(extent-value)*32*zoom,Math.min(size/2,value*32*zoom));
    const x=box.x+screen(p.x,box.width,l.width),y=box.y+screen(p.y,box.height,l.height)-20*zoom;
    if(touch) await page.touchscreen.tap(x,y); else await page.mouse.click(x,y);
}
function snapshot(modular=false) {
    const layout=modular?JSON.parse(readFileSync('tests/fixtures/modular-office.json','utf8')).layout:starterLayout(4);
    return {team_id:'team',self_id:'alice',admin:true,sequence:1,server_time:Date.now(),inactivity_seconds:300,
        features:{speech:true,reactions:true,calls:true},accessories:[0,1,2,3],channels:{},layout,
        players:['alice','bob','charlie','dana'].map((name,i)=>({user_id:name,name:name[0].toUpperCase()+name.slice(1),username:name,desk_id:i+1,
            floor:'hq',x:layout.desks[i].seat.x,y:layout.desks[i].seat.y,direction:3,posture:'sitting',viewing:i===0,status:['online','away','dnd','offline'][i],
            avatar:{skin:i,hair:i,hair_color:i,shirt:i,style:0,accessory:0}}))};
}
async function setup(page, {denyFirstJoin=false,modular=false,admin=true}={}) {
    const data=snapshot(modular),calls=[];
    data.admin=admin;
    let settings={version:1,enabled:true,eligible_team_ids:['team'],inactivity_seconds:300,features:data.features,accessories:data.accessories,room_channels:{}};
    await page.route(`**/plugins/${id}/api/**`,async route=>{
        const req=route.request(),path=new URL(req.url()).pathname,body=req.postDataJSON();
        calls.push({path,method:req.method(),body,headers:req.headers()});
        let result={ok:true};
        if(path.endsWith('/api/admin')) {
            if(req.method()==='POST') settings={...body,version:body.version+1};
            result={settings,teams:[{id:'team',name:'Elevator Robot'}],master_enabled:true};
        } else if(path.endsWith('/room-channels')) {
            const choices=[
                {id:'town-square',name:'town-square',display_name:'Town Square',type:'O'},
                {id:'team-lounge',name:'team-lounge',display_name:'Team Lounge',type:'O'},
                {id:'planning',name:'planning',display_name:'Project Planning',type:'P'},
            ];
            if(req.method()==='GET'){
                const room=new URL(req.url()).searchParams.get('room'),channel=data.channels[room];
                result={version:settings.version,room_id:room,linked:!!channel,channel:choices.find(c=>c.id===channel?.id)||null,choices};
            }else{
                if(body.version!==settings.version){await route.fulfill({status:409,json:{error:'Room links changed; reload before saving'}});return;}
                const choice=choices.find(c=>c.id===body.channel_id);
                if(choice)data.channels[body.room_id]={id:choice.id,name:choice.display_name,slug:choice.name};
                else delete data.channels[body.room_id];
                settings.version++;result=data;
            }
        } else if(path.endsWith('/interiors')) {
            if(body.revision!==data.layout.version){await route.fulfill({status:409,json:{error:'Office changed; reload before furnishing'}});return;}
            if(body.kind==='surface'){
                const surface=data.layout.surfaces[body.room_id];
                if(body.floor_material)surface.floor=body.floor_material;
                if(body.wall_material)surface.wall=body.wall_material;
            }
            data.layout.building.revision++;data.layout.version=data.layout.building.revision;result=data;
        } else if(path.endsWith('/building')) {
            const catalog=JSON.parse(readFileSync('tests/fixtures/modular-office.json','utf8')).catalog;
            if(req.method()==='GET') result={catalog,state:data.layout.building};
            else {
                const state=data.layout.building;
                if(body.kind==='attach') {
                    const def=catalog[body.type],id=`module-${state.next_tile++}`,x=body.side==='left'?0:18,y=7+body.bay*(catalog.hallway.height-1);
                    state.tiles.push({id,type:body.type,floor:body.floor,bay:body.bay,side:body.side,name:def.name,manual:true,protected:false,x,y,desk_ids:[],rotation:0,mirrored:body.mirrored});
                    data.layout.rooms.push({id,name:def.name,floor:body.floor,x,y,w:def.width,h:def.height,door:body.side==='left'?'right':'left',style:def.style});
                }
                state.revision++;data.layout.version=state.revision;result=data;
            }
        } else if(path.endsWith('/avatar')) {data.players[0].avatar=body;result=body;}
        else if(path.endsWith('/join') || path.endsWith('/office/team')) {
            if(denyFirstJoin && path.endsWith('/join')) {denyFirstJoin=false;await route.fulfill({status:403,json:{error:'Office disabled'}});return;}
            result=data;
        }
        else if(path.endsWith('/action') && body.kind==='speech') {
            await page.evaluate(({id,text})=>window.ws[`custom_${id}_social`]({data:{team_id:'team',user_id:'alice',text,kind:'speech',expires_at:Date.now()+6000}}),{id,text:body.text});
        }
        await route.fulfill({json:result});
    });
    await page.route('**/api/v4/channels/direct',route=>route.fulfill({json:{id:'dm'}}));
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto('/');
    await page.getByRole('button',{name:'Virtual HQ',exact:true}).click();
    await expect(page.locator('.erhq-loading')).toBeHidden({timeout:30000});
    await expect(page.locator('.erhq-canvas canvas')).toBeVisible();
    await expect(page.locator('.erhq-loading')).toBeHidden({timeout:30000});
    return {data,calls,errors};
}
test('real Phaser office renders, moves, customizes and cleans up',async({page})=>{
    const {data,calls,errors}=await setup(page);
    await expect(page.getByRole('dialog',{name:'Virtual office',exact:true})).toBeVisible();
    await expect(page.locator('.erhq-header,.erhq-live')).toHaveCount(0);
    await expect(page.locator('.erhq')).not.toContainText('Connected to our little world');
    await expect(page.locator('.erhq')).not.toContainText('Your desk is a home base, not an attendance record.');
    await expect(page.getByRole('dialog',{name:'Office tools'})).toHaveCount(0);
    await expect(page.getByRole('complementary',{name:'Current room chat'})).toBeVisible();
    await expect(page.locator('.erhq-panel-body svg')).toHaveCount(0);
    await expect(page.getByRole('button',{name:'Center on me',exact:true})).toHaveCount(0);
    await clickSelf(page,data);
    await expect(page.getByRole('menu',{name:'Actions for Alice'})).toBeVisible();
    await expect(page.getByRole('menuitem',{name:'Stand up',exact:true})).toBeVisible();
    await expect(page.getByRole('menuitem',{name:'Send direct message',exact:true})).toHaveCount(0);
    await page.getByRole('button',{name:'Center on my character'}).click();
    await page.locator('.erhq-canvas').focus();
    await page.keyboard.down('ArrowDown');
    await expect.poll(()=>calls.filter(c=>c.path.endsWith('/input') && c.body.dy===1).length).toBeGreaterThan(0);
    await page.keyboard.up('ArrowDown');
    await officeMenu(page,'Customize character');
    await page.getByRole('combobox',{name:'Hair',exact:true}).selectOption('2');
    await page.getByLabel('Skin tone 6',{exact:true}).click();
    await page.getByRole('button',{name:'Save character'}).click();
    await expect.poll(()=>calls.findLast(c=>c.path.endsWith('/avatar'))?.body.skin).toBe(5);
    expect(calls.find(c=>c.path.endsWith('/avatar')).headers['x-requested-with']).toBe('XMLHttpRequest');
    await page.getByRole('button',{name:'Return to Desk',exact:false}).click();
    await expect.poll(()=>calls.filter(c=>c.body?.kind==='return').length).toBeGreaterThan(0);
    await page.getByRole('button',{name:'Fit office map'}).click();
    mkdirSync('dist',{recursive:true});
    await page.screenshot({path:'dist/office-desktop.png'});
    await page.getByRole('button',{name:'Exit office'}).click();
    await expect(page.locator('.erhq')).toHaveCount(0);
    await expect.poll(()=>calls.filter(c=>c.body?.kind==='leave').length).toBeGreaterThan(0);
    await expect(page.locator('#ordinary')).not.toHaveAttribute('inert');
    expect(errors).toEqual([]);
});
test('multiplayer events, temporary bubbles, people and direct messages',async({page})=>{
    const {data,calls,errors}=await setup(page);
    await page.evaluate(({id,data})=>{
        data.players[1].x=14.5;data.players[1].y=10.5;data.sequence++;
        window.ws[`custom_${id}_state`]({data});
    },{id,data});
    await composer(page);
    await page.getByLabel('Disappears in 6s').fill('Hello from the workshop');
    await page.getByRole('button',{name:'Send temporary message'}).click();
    await expect(page.getByRole('status').filter({hasText:'Alice: Hello from the workshop'})).toBeVisible();
    await officeMenu(page,'People');
    await page.getByRole('button',{name:/Bob.*away/}).click();
    await page.getByRole('menuitem',{name:'Send direct message'}).click();
    await expect.poll(()=>page.evaluate(()=>window.lastNavigation)).toBe('/elevator-robot/messages/@bob');
    expect(calls.some(c=>c.body?.kind==='speech')).toBe(true);
    expect(errors).toEqual([]);
});
test('rounded message and emoji bubbles render with a character-directed tail',async({page})=>{
    await page.addInitScript(()=>{
        window.bubbleText=[];
        const original=CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText=function(text,...args) {window.bubbleText.push(String(text));return original.call(this,text,...args);};
    });
    const {data,errors}=await setup(page);
    for(const [kind,text] of [['speech','Hello from the office!'],['reaction','👋']]) {
        await page.evaluate(({id,user,kind,text})=>window.ws[`custom_${id}_social`]({data:{
            team_id:'team',user_id:user,kind,text,expires_at:Date.now()+6000,
        }}),{id,user:data.self_id,kind,text});
        await expect(page.getByRole('status').filter({hasText:`Alice: ${text}`})).toBeVisible();
        await expect.poll(()=>page.evaluate(text=>window.bubbleText.includes(text),text)).toBe(true);
        await page.evaluate(()=>new Promise(resolve=>{let n=0;function frame(){if(++n===4)resolve();else requestAnimationFrame(frame);}requestAnimationFrame(frame);}));
        await page.screenshot({path:`dist/office-bubble-${kind}.png`});
    }
    expect(errors).toEqual([]);
});
test('administrator configuration and keyboard-safe host navigation',async({page})=>{
    const {calls,errors}=await setup(page);
    await officeMenu(page,'Settings');
    await page.getByRole('button',{name:'Administration',exact:true}).click();
    await page.getByLabel('Return after inactivity (minutes)').fill('8');
    await page.getByRole('button',{name:'Save office settings'}).click();
    await expect.poll(()=>calls.findLast(c=>c.path.endsWith('/api/admin') && c.method==='POST')?.body.inactivity_seconds).toBe(480);
    await page.evaluate(()=>window.hostNavigate());
    await expect(page.locator('.erhq')).toHaveCount(0);
    expect(errors).toEqual([]);
});
test('office menu opens tools separately while current room chat stays visible',async({page})=>{
    await setup(page,{modular:true});
    const toolbar=page.getByRole('navigation',{name:'Office controls'});
    await expect(page.getByRole('dialog',{name:'Office tools'})).toHaveCount(0);
    for(const name of ['Customize Character','Online Users','Office Map','Building mode']) {
        await expect(toolbar.getByRole('button',{name,exact:false})).toHaveCount(0);
    }
    await toolbar.getByRole('button',{name:'Office menu',exact:true}).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem',{name:'Customize character',exact:true})).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem',{name:'People',exact:true})).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog',{name:'Virtual office'})).toBeVisible();
    await expect(page.getByRole('menu',{name:'Office menu',exact:true})).toHaveCount(0);
    await officeMenu(page,'People');
    await expect(page.getByRole('dialog',{name:'Office tools'})).toBeVisible();
    await expect(page.getByRole('complementary',{name:'Current room chat'})).toBeVisible();
    await page.getByRole('button',{name:'Close panel',exact:true}).click();
    await expect(page.getByRole('dialog',{name:'Office tools'})).toHaveCount(0);
    await composer(page);
    await expect(page.getByRole('dialog',{name:'Office tools'})).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByLabel('Disappears in 6s')).toHaveCount(0);
    await page.screenshot({path:'dist/office-unobstructed.png'});
});
test('chair backrests occlude seated users and walkers behind them, but not walkers in front',async({page})=>{
    await page.emulateMedia({reducedMotion:'reduce'});
    const frames=JSON.parse(readFileSync('assets/office.json','utf8')).frames;
    await page.addInitScript(({front,seat,empty})=>{
        let selfSource;
        window.seatDraws=[];
        const draw=CanvasRenderingContext2D.prototype.drawImage;
        CanvasRenderingContext2D.prototype.drawImage=function(image,...args) {
            if(this.canvas instanceof HTMLCanvasElement && this.canvas.closest('.erhq-canvas')) {
                const m=this.getTransform(),base={x:m.e,y:m.f,zoom:Math.hypot(m.a,m.b)};
                if(image instanceof HTMLCanvasElement && image.width===768 && image.height===48) {
                    selfSource ||= image;
                    if(image===selfSource)window.seatDraws.push({...base,kind:'self',frame:args[0]/32});
                } else if(args[0]===front.x && args[1]===front.y) {
                    window.seatDraws.push({...base,kind:'front'});
                } else if(args[0]===seat.x && args[1]===seat.y) {
                    window.seatDraws.push({...base,kind:'seat'});
                } else if(args[0]===empty.x && args[1]===empty.y) {
                    window.seatDraws.push({...base,kind:'empty'});
                }
                if(window.seatDraws.length>5000)window.seatDraws.splice(0,3000);
            }
            return draw.call(this,image,...args);
        };
    },{front:frames.chair_front.frame,seat:frames.chair_north_base.frame,empty:frames.chair_north.frame});
    const {data,errors}=await setup(page);
    const seatY=data.players[0].y;
    const rendered=()=>page.evaluate(deltaY=>{
        const self=window.seatDraws.findLast(d=>d.kind==='self');
        if(!self)return null;
        const atChair=d=>Math.abs(d.x-self.x+16*self.zoom)<2 &&
            Math.abs(d.y-self.y-(deltaY*32+(self.frame%6===5?2:12))*self.zoom)<2;
        const front=window.seatDraws.findLast(d=>d.kind==='front' && atChair(d));
        const seat=window.seatDraws.findLast(d=>d.kind==='seat' && atChair(d));
        const empty=window.seatDraws.findLast(d=>d.kind==='empty' && atChair(d));
        return {self,front:!!front,empty:!!empty,frontBeforeUser:!!front &&
            window.seatDraws.lastIndexOf(front)<window.seatDraws.lastIndexOf(self),ordered:!!front && !!seat &&
            window.seatDraws.lastIndexOf(seat)<window.seatDraws.lastIndexOf(self) &&
            window.seatDraws.lastIndexOf(front)>window.seatDraws.lastIndexOf(self)};
    },seatY-data.players[0].y);
    await expect.poll(async()=>(await rendered())?.self.frame).toBe(23);
    await expect.poll(async()=>(await rendered())?.front).toBe(true);
    await expect.poll(async()=>(await rendered())?.ordered).toBe(true);
    await expect.poll(async()=>(await rendered())?.empty).toBe(false);
    // Actual pixel evidence: the backrest must cover the upper torso, not just
    // draw later while missing the character and leaving them perched above it.
    const upperBack=await page.locator('.erhq-canvas canvas').evaluate(canvas=>{
        const self=window.seatDraws.findLast(d=>d.kind==='self');
        const x=Math.round(self.x+0.5*self.zoom),y=Math.round(self.y-26.5*self.zoom);
        return [...canvas.getContext('2d').getImageData(x,y,1,1).data].slice(0,3).join(',');
    });
    const chairPalette=['36,60,67','54,89,91','86,126,121','113,149,138','37,71,74','136,165,154'];
    expect(chairPalette).toContain(upperBack);
    await page.screenshot({path:'dist/office-seated.png'});
    data.players[0].posture='standing';data.sequence++;
    await page.evaluate(({id,data})=>{
        window.seatDraws=[];
        window.ws[`custom_${id}_state`]({data});
    },{id,data});
    await expect.poll(()=>page.evaluate(()=>window.seatDraws.findLast(d=>d.kind==='self')?.frame)).toBe(18);
    await expect.poll(async()=>(await rendered())?.front).toBe(true);
    await expect.poll(async()=>(await rendered())?.ordered).toBe(true);
    await expect.poll(async()=>(await rendered())?.empty).toBe(false);
    const coveredLeg=await page.locator('.erhq-canvas canvas').evaluate(canvas=>{
        const self=window.seatDraws.findLast(d=>d.kind==='self');
        return [...canvas.getContext('2d').getImageData(
            Math.round(self.x-2.5*self.zoom),Math.round(self.y-12.5*self.zoom),1,1).data].slice(0,3).join(',');
    });
    expect(chairPalette).toContain(coveredLeg);
    await page.screenshot({path:'dist/office-standing.png'});
    // Step toward the camera past the chair's near-side sorting plane.
    data.players[0].y=seatY+0.75;data.sequence++;
    await page.evaluate(({id,data})=>{
        window.seatDraws=[];
        window.ws[`custom_${id}_state`]({data});
    },{id,data});
    await expect.poll(()=>page.evaluate(()=>window.seatDraws.findLast(d=>d.kind==='self')?.frame)).toBe(18);
    await expect.poll(async()=>(await rendered())?.frontBeforeUser).toBe(true);
    await page.screenshot({path:'dist/office-walking-in-front-of-chair.png'});
    expect(errors).toEqual([]);
});
test('room chat follows physical location, posts only to the current channel and clears stale drafts',async({page})=>{
    const sent=[];
    await page.route('**/api/v4/channels/*/posts?*',async route=>{
        const cid=new URL(route.request().url()).pathname.split('/')[4];
        await route.fulfill({json:{order:['greeting'],posts:{greeting:{id:'greeting',channel_id:cid,user_id:'bob',message:`Hello ${cid}`,create_at:Date.now()}}}});
    });
    await page.route('**/api/v4/posts',async route=>{
        const body=route.request().postDataJSON();sent.push(body);
        await route.fulfill({json:{id:'sent',user_id:'alice',...body,create_at:Date.now()}});
    });
    const {data,calls,errors}=await setup(page);
    data.channels.engineering={id:'engineering-chat',name:'Engineering'};
    data.channels.project={id:'project-channel',name:'Brain in Cup'};
    data.sequence++;
    const update=()=>page.evaluate(({id,data})=>window.ws[`custom_${id}_state`]({data}),{id,data});
    await update();
    const chat=page.getByRole('complementary',{name:'Current room chat'});
    await expect(chat.getByRole('heading',{name:'ENGINEERING',exact:true})).toBeVisible();
    await expect(chat).toContainText('Hello engineering-chat');
    await chat.getByLabel('Message this room').fill('Here in engineering');
    await chat.getByRole('button',{name:'Send message',exact:true}).click();
    await expect.poll(()=>sent.length).toBe(1);
    expect(sent[0]).toEqual({channel_id:'engineering-chat',message:'Here in engineering'});
    await chat.getByLabel('Message this room').fill('unsent engineering draft');
    const project=data.layout.rooms.find(r=>r.id==='project');
    Object.assign(data.players[0],{x:project.x+2,y:project.y+2,posture:'standing'});
    data.sequence++;await update();
    await expect(chat).toContainText('Hello project-channel');
    await expect(chat.getByLabel('Message this room')).toHaveValue('');
    await chat.getByLabel('Message this room').fill('eeee');
    expect(calls.filter(c=>c.body?.kind==='interact')).toEqual([]);
    Object.assign(data.players[0],{x:14.5,y:10.5});
    data.sequence++;await update();
    await expect(chat.getByRole('heading',{name:'Hallway',exact:true})).toBeVisible();
    await expect(chat.getByLabel('Message this room')).toHaveCount(0);
    await expect(chat).not.toContainText('Hello project-channel');
    await officeMenu(page,'People');
    await expect(chat).toBeVisible();
    await expect(page.getByRole('dialog',{name:'Office tools'})).toBeVisible();
    expect(errors).toEqual([]);
});
test('rooms start disconnected and admins explicitly search, link and unlink chat by name',async({page})=>{
    const reads=[],posts=[];
    await page.context().addCookies([{name:'MMCSRF',value:'test-csrf',url:'http://127.0.0.1:8462'}]);
    await page.route('**/api/v4/channels/*/posts?*',async route=>{
        reads.push(route.request().url());
        const cid=new URL(route.request().url()).pathname.split('/')[4];
        await route.fulfill({json:{order:['hello'],posts:{hello:{id:'hello',channel_id:cid,user_id:'bob',message:'Explicitly linked chat',create_at:Date.now()}}}});
    });
    await page.route('**/api/v4/posts',async route=>{posts.push(route.request().postDataJSON());await route.fulfill({json:{}});});
    const {data,calls,errors}=await setup(page,{modular:true});
    const chat=page.getByRole('complementary',{name:'Current room chat'});
    await expect(chat).toContainText('Rooms start disconnected');
    expect(reads).toEqual([]);
    expect(data.channels).toEqual({});
    await chat.getByRole('button',{name:'Link chat channel',exact:true}).click();
    await expect(chat.getByText('No channel linked',{exact:true})).toBeVisible();
    await expect(chat.getByRole('button',{name:'Save channel link',exact:true})).toBeDisabled();
    await chat.getByLabel('Find a chat channel',{exact:true}).fill('lounge');
    await expect(chat.getByRole('radio')).toHaveCount(1);
    await chat.getByRole('radio',{name:/Team Lounge/}).check();
    await chat.getByRole('button',{name:'Save channel link',exact:true}).click();
    await expect(chat).toContainText('Explicitly linked chat');
    const command=calls.findLast(c=>c.path.endsWith('/room-channels')&&c.method==='POST');
    expect(command.body).toMatchObject({room_id:'engineering',channel_id:'team-lounge'});
    expect(command.headers['x-csrf-token']).toBe('test-csrf');
    expect(posts).toEqual([]);
    await chat.getByLabel('Message this room').fill('unsent draft');
    await chat.getByRole('button',{name:'Change chat channel',exact:true}).click();
    await chat.getByRole('button',{name:'Unlink chat channel',exact:true}).click();
    await expect(chat.getByLabel('Message this room')).toHaveCount(0);
    await expect(chat).not.toContainText('Explicitly linked chat');
    expect(calls.findLast(c=>c.path.endsWith('/room-channels')&&c.method==='POST').body.channel_id).toBe('');
    expect(posts).toEqual([]);
    await officeMenu(page,'Room chat links');
    await expect(page.getByRole('heading',{name:'Room chat links',exact:true})).toBeVisible();
    await expect(page.getByLabel('Room to link',{exact:true})).toBeVisible();
    await expect(page.getByPlaceholder('Channel ID (optional)')).toHaveCount(0);
    expect(errors).toEqual([]);
});
test('channel linking is not offered to non-admins',async({page})=>{
    const {calls}=await setup(page,{admin:false});
    await expect(page.getByRole('button',{name:'Link chat channel',exact:true})).toHaveCount(0);
    await page.getByRole('button',{name:'Office menu',exact:true}).click();
    await expect(page.getByRole('menuitem',{name:'Room chat links',exact:true})).toHaveCount(0);
    expect(calls.filter(c=>c.path.endsWith('/room-channels'))).toEqual([]);
});
test('in-world furnishing selects complete desks, cancels previews and never walks while editing',async({page})=>{
    const {data,calls,errors}=await setup(page,{modular:true});
    await page.getByRole('button',{name:/Furnish office/}).click();
    const studio=page.getByRole('region',{name:'In-world furnishing studio'});
    await expect(studio).toBeVisible();
    await expect(page.getByRole('dialog',{name:'Office tools',exact:true})).toHaveCount(0);
    await studio.locator('summary').click();
    const desk=data.layout.furniture.find(g=>g.desk_id);
    await studio.getByRole('button',{name:`Select ${desk.label} (${desk.id})`,exact:true}).click();
    await page.keyboard.press('ArrowRight');
    await expect(studio.getByRole('button',{name:'Place furniture',exact:true})).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(studio.getByRole('button',{name:'Place furniture',exact:true})).toHaveCount(0);
    const before=calls.filter(c=>c.body?.kind==='walk').length;
    await page.keyboard.press('w');
    await expect(studio).toBeVisible();
    expect(calls.filter(c=>c.body?.kind==='walk').length).toBe(before);
    expect(calls.filter(c=>c.path.endsWith('/interiors'))).toEqual([]);
    await studio.getByRole('button',{name:'Done furnishing',exact:true}).click();
    await expect(studio).toHaveCount(0);
    expect(errors).toEqual([]);
});
test('visual material swatches preview then save only the selected room with CSRF protection',async({page})=>{
    await page.context().addCookies([{name:'MMCSRF',value:'design-csrf',url:'http://127.0.0.1:8462'}]);
    const {data,calls,errors}=await setup(page,{modular:true});
    await page.getByRole('button',{name:/Furnish office/}).click();await overview(page);
    const studio=page.getByRole('region',{name:'In-world furnishing studio'}),room=data.layout.rooms.find(r=>r.id==='conference');
    await studio.getByRole('button',{name:'▧ Floors',exact:true}).click();
    await studio.getByRole('button',{name:'Ivory tile',exact:true}).click();
    const p=await modularPoint(page,data,room.x+2,room.y+2);await page.mouse.click(p.x,p.y);
    await expect(studio.getByRole('button',{name:'Apply finish',exact:true})).toBeEnabled();
    expect(calls.filter(c=>c.path.endsWith('/interiors'))).toEqual([]);
    await studio.getByRole('button',{name:'Cancel preview',exact:true}).click();
    await expect(studio.getByRole('button',{name:'Apply finish',exact:true})).toHaveCount(0);
    await page.mouse.click(p.x,p.y);
    await studio.getByRole('button',{name:'Apply finish',exact:true}).click();
    await expect.poll(()=>data.layout.surfaces[room.id].floor).toBe('tile');
    const command=calls.findLast(c=>c.path.endsWith('/interiors'));
    expect(command.body).toMatchObject({kind:'surface',room_id:room.id,floor_material:'tile'});
    expect(command.headers['x-csrf-token']).toBe('design-csrf');
    expect(Object.entries(data.layout.surfaces).filter(([id])=>id!==room.id).every(([,s])=>s.floor==='oak')).toBe(true);
    expect(errors).toEqual([]);
});
test('furnishing is unavailable to non-admins and stale design writes are not replayed',async({page})=>{
    const {data}=await setup(page,{modular:true,admin:false});
    await expect(page.getByRole('button',{name:/Furnish office/})).toHaveCount(0);
    await officeMenu(page,'Settings');
    await expect(page.getByRole('button',{name:'Administration',exact:true})).toHaveCount(0);
    data.admin=true;data.sequence++;
    await page.evaluate(({id,data})=>window.ws[`custom_${id}_state`]({data}),{id,data});
    await page.getByRole('button',{name:/Furnish office/}).click();await overview(page);
    let writes=0;
    await page.route(`**/plugins/${id}/api/office/team/interiors`,async route=>{
        writes++;await route.fulfill({status:409,json:{error:'Office changed; reload before furnishing'}});
    });
    const studio=page.getByRole('region',{name:'In-world furnishing studio'}),room=data.layout.rooms.find(r=>r.id==='conference');
    await studio.getByRole('button',{name:'▤ Walls',exact:true}).click();
    await studio.getByRole('button',{name:'Terracotta brick',exact:true}).click();
    const p=await modularPoint(page,data,room.x+2,room.y+2);await page.mouse.click(p.x,p.y);
    await studio.getByRole('button',{name:'Apply finish',exact:true}).click();
    await expect(studio.getByRole('alert')).toContainText('Office changed');
    await expect(studio.getByRole('button',{name:'Apply finish',exact:true})).toHaveCount(0);
    expect(writes).toBe(1);
    expect(data.layout.surfaces[room.id].wall).toBe('sage');
});
test.describe('touch furnishing studio',()=>{
    test.use({viewport:{width:430,height:932},hasTouch:true,isMobile:true});
    test('visual finishes can be tapped on the real room without overflowing the game',async({page})=>{
        const {data,errors}=await setup(page,{modular:true});
        await page.getByRole('button',{name:/Furnish office/}).tap();await overview(page);
        const studio=page.getByRole('region',{name:'In-world furnishing studio'});
        await studio.getByRole('button',{name:'▧ Floors',exact:true}).tap();
        await studio.getByRole('button',{name:'Sage stone',exact:true}).tap();
        const r=data.layout.rooms.find(r=>r.id==='reception'),p=await modularPoint(page,data,r.x+3,r.y+3);
        await page.touchscreen.tap(p.x,p.y);
        await page.screenshot({path:'dist/furnishing-touch-preview.png'});
        await expect(studio.getByRole('button',{name:'Apply finish',exact:true})).toBeVisible();
        await studio.getByRole('button',{name:'Apply finish',exact:true}).tap();
        await expect.poll(()=>data.layout.surfaces[r.id].floor).toBe('slate');
        const bounds=await studio.boundingBox(),world=await page.locator('.erhq-world').boundingBox();
        expect(bounds.x).toBeGreaterThanOrEqual(world.x);expect(bounds.x+bounds.width).toBeLessThanOrEqual(world.x+world.width+1);
        await expect(page.getByRole('group',{name:'Touch movement controls'})).toHaveCount(0);
        await page.screenshot({path:'dist/furnishing-touch.png'});
        expect(errors).toEqual([]);
    });
});
test('a stale channel link is not retried or overwritten automatically',async({page})=>{
    await setup(page);
    let reads=0,writes=0;
    await page.route(`**/plugins/${id}/api/office/team/room-channels*`,async route=>{
        if(route.request().method()==='POST'){
            writes++;await route.fulfill({status:409,json:{error:'Room links changed; reload before saving'}});
        }else{
            reads++;
            const choice={id:'team-lounge',name:'team-lounge',display_name:'Team Lounge',type:'O'};
            await route.fulfill({json:{version:reads,room_id:'engineering',linked:reads>1,channel:reads>1?choice:null,choices:[choice]}});
        }
    });
    const chat=page.getByRole('complementary',{name:'Current room chat'});
    await chat.getByRole('button',{name:'Link chat channel',exact:true}).click();
    await chat.getByRole('radio',{name:/Team Lounge/}).check();
    await chat.getByRole('button',{name:'Save channel link',exact:true}).click();
    await expect(chat.getByRole('alert')).toContainText('Room links changed');
    expect(writes).toBe(1);
    await chat.getByRole('button',{name:'Reload channel choices',exact:true}).click();
    await expect(chat).toContainText('Connected to #team-lounge');
    await expect(chat.getByRole('button',{name:'Save channel link',exact:true})).toBeDisabled();
    expect(writes).toBe(1);
    expect(reads).toBe(2);
});
test('E cycles nearby mouse targets, opens colleague actions, and never steals typing',async({page})=>{
    const {data,errors}=await setup(page);
    Object.assign(data.players[1],{x:data.players[0].x+1,y:data.players[0].y,floor:data.players[0].floor});
    data.sequence++;
    await page.evaluate(({id,data})=>window.ws[`custom_${id}_state`]({data}),{id,data});
    await page.locator('.erhq-canvas').focus();
    let found=false;
    for(let i=0;i<12;i++) {
        await page.keyboard.press('e');
        await expect(page.getByRole('menu')).toBeVisible();
        if(await page.getByRole('menu',{name:'Actions for Bob',exact:true}).count()) {found=true;break;}
    }
    expect(found).toBe(true);
    await expect(page.getByRole('menuitem',{name:'Send direct message',exact:true})).toBeVisible();
    await page.keyboard.press('Escape');
    await composer(page);
    await page.keyboard.type('eeee meet me here');
    await expect(page.getByLabel('Disappears in 6s')).toHaveValue('eeee meet me here');
    await expect(page.getByRole('menu')).toHaveCount(0);
    expect(errors).toEqual([]);
});
test('modular building renders and administrator blueprint previews placement and revisions',async({page})=>{
    const {data,calls,errors}=await setup(page,{modular:true});
    await officeMenu(page,'Building mode');
    await expect(page.getByRole('heading',{name:'A little room to grow'})).toBeVisible();
    await page.getByRole('button',{name:'Empty room Shared space'}).click();
    await page.getByText('Connection shortcuts · keyboard placement',{exact:true}).click();
    await page.getByRole('button',{name:'left connection 1: Meeting room'}).click();
    await expect(page.getByRole('button',{name:'Apply room changes',exact:true})).toBeVisible();
    await expect(page.getByRole('button',{name:'Remove room',exact:true})).toBeDisabled();
    await page.getByRole('button',{name:'right connection 2: empty'}).click();
    await expect(page.getByText('Valid placement · connected and within capacity.',{exact:true})).toBeVisible();
    const revision=data.layout.building.revision;
    await page.getByRole('button',{name:'Place room',exact:true}).click();
    await expect.poll(()=>calls.findLast(c=>c.path.endsWith('/building') && c.method==='POST')?.body)
        .toMatchObject({kind:'place',type:'empty',y:16,side:'right',revision});
    await expect(page.getByRole('status').filter({hasText:'Building saved and synchronized.'})).toBeVisible();
    await page.getByRole('button',{name:'Fit office map',exact:true}).click();
    await page.evaluate(()=>new Promise(resolve=>{let n=0;function frame(){if(++n===4)resolve();else requestAnimationFrame(frame);}requestAnimationFrame(frame);}));
    await page.screenshot({path:'dist/office-modular-building.png'});
    await page.getByLabel('Blueprint floor').selectOption(data.layout.building.floors[1].id);
    await expect(page.getByRole('button',{name:'left connection 1: Meeting room'})).toBeVisible();
    await page.getByRole('button',{name:'Exit building mode',exact:true}).click();
    await expect(page.getByRole('dialog',{name:'Office tools'})).toHaveCount(0);
    expect(errors).toEqual([]);
});
test('visual placement spots preview automatic spine growth without an extension action',async({page})=>{
    const {data,calls,errors}=await setup(page,{modular:true});
    await officeMenu(page,'Building mode');
    await expect(page.getByRole('button',{name:'Extend hallway',exact:true})).toHaveCount(0);
    await page.getByRole('button',{name:'Private office 1 workstations',exact:true}).click();
    await expect(page.locator('.erhq-room-thumbnail')).toHaveCount(6);
    const end=data.layout.building.floors[0].hall_end;
    await page.getByRole('button',{name:`Preview Private office on left at row ${end}`,exact:true}).click();
    await expect(page.locator('.erhq-spine-preview')).toBeVisible();
    await expect(page.locator('.erhq-room-ghost')).toHaveAttribute('data-valid','true');
    expect(calls.filter(c=>c.path.endsWith('/building')&&c.method==='POST')).toEqual([]);
    await page.getByRole('button',{name:'Place room',exact:true}).click();
    await expect.poll(()=>calls.findLast(c=>c.path.endsWith('/building')&&c.method==='POST')?.body)
        .toMatchObject({kind:'place',type:'individual',side:'left',y:end});
    expect(errors).toEqual([]);
});
test('room blocks preview desk sizing, rotation, invalid resizing and keyboard cancellation',async({page})=>{
    const {calls,errors}=await setup(page,{modular:true});
    await officeMenu(page,'Building mode');
    await page.getByRole('button',{name:'Shared office 4 workstations',exact:true}).click();
    await page.getByText('Connection shortcuts · keyboard placement',{exact:true}).click();
    await page.getByRole('button',{name:'right connection 2: empty',exact:true}).click();
    await page.getByLabel('Desks in office',{exact:true}).fill('2');
    await expect(page.getByLabel('Room width',{exact:true})).toHaveValue('10');
    await expect(page.getByLabel('Room length',{exact:true})).toHaveValue('7');
    const grid=page.getByRole('group',{name:'Room block grid',exact:true});
    await grid.focus();await page.keyboard.press('r');
    await expect(page.getByLabel('Room width',{exact:true})).toHaveValue('7');
    await expect(page.getByLabel('Room length',{exact:true})).toHaveValue('10');
    await page.getByLabel('Room length',{exact:true}).fill('7');
    await expect(page.locator('.erhq-room-ghost')).toHaveAttribute('data-valid','false');
    await expect(page.getByRole('button',{name:'Place room',exact:true})).toBeDisabled();
    await page.getByRole('button',{name:'Fit to contents',exact:true}).click();
    await expect(page.locator('.erhq-room-ghost')).toHaveAttribute('data-valid','true');
    await grid.focus();await page.keyboard.press('Escape');
    await expect(page.locator('.erhq-room-ghost')).toHaveCount(0);
    expect(calls.filter(c=>c.path.endsWith('/building')&&c.method==='POST')).toHaveLength(0);
    expect(errors).toEqual([]);
});
test('whole room pointer dragging and corner resizing save only valid snapped footprints',async({page})=>{
    const {calls,errors}=await setup(page,{modular:true});
    await officeMenu(page,'Building mode');
    const grid=page.getByRole('group',{name:'Room block grid',exact:true});
    await grid.scrollIntoViewIfNeeded();
    async function screen(x,y) {
        return grid.evaluate((node,{x,y})=>{
            const p=node.createSVGPoint();p.x=x;p.y=y;
            const q=p.matrixTransform(node.getScreenCTM());return {x:q.x,y:q.y};
        },{x,y});
    }
    const start=await screen(8,19),blocked=await screen(23,12);
    await page.mouse.move(start.x,start.y);await page.mouse.down();
    await page.mouse.move(blocked.x,blocked.y,{steps:12});await page.mouse.up();
    await expect(page.locator('.erhq-room-ghost')).toHaveAttribute('data-valid','false');
    expect(calls.filter(c=>c.path.endsWith('/building')&&c.method==='POST')).toHaveLength(0);
    await grid.focus();await page.keyboard.press('Escape');
    const target=await screen(23,19);
    await page.mouse.move(start.x,start.y);await page.mouse.down();
    await page.mouse.move(target.x,target.y,{steps:12});await page.mouse.up();
    await expect.poll(()=>calls.findLast(c=>c.path.endsWith('/building')&&c.method==='POST')?.body)
        .toMatchObject({kind:'transform',id:'module-3',side:'right',y:14,desk_count:4});
    // The transport mock deliberately retains the original geometry; resize the
    // selected original block and inspect the independently submitted rectangle.
    await page.getByRole('button',{name:'Room block: Shared office (module-3)',exact:true}).click();
    const handle=page.getByRole('button',{name:'Resize selected room',exact:true});
    await handle.scrollIntoViewIfNeeded();
    const corner=await handle.boundingBox(),end=await screen(3,25);
    await page.mouse.move(corner.x+corner.width/2,corner.y+corner.height/2);await page.mouse.down();
    await page.mouse.move(end.x,end.y,{steps:12});await page.mouse.up();
    await expect.poll(()=>calls.findLast(c=>c.path.endsWith('/building')&&c.method==='POST')?.body)
        .toMatchObject({kind:'transform',width:11,height:11,desk_count:4});
    expect(errors).toEqual([]);
});
test.describe('touch room editor',()=>{
test.use({hasTouch:true});
test('placement controls and grid stay inside the tools window',async({page})=>{
    await page.setViewportSize({width:430,height:932});
    const {errors}=await setup(page,{modular:true});
    await officeMenu(page,'Building mode');
    await page.getByRole('button',{name:'Shared office 4 workstations',exact:true}).click();
    await page.getByLabel('Desks in office',{exact:true}).fill('1');
    const grid=page.getByRole('group',{name:'Room block grid',exact:true});
    await grid.scrollIntoViewIfNeeded();
    const target=await grid.evaluate(node=>{
        const p=node.createSVGPoint();p.x=23;p.y=16;
        const q=p.matrixTransform(node.getScreenCTM());return {x:q.x,y:q.y};
    });
    await page.touchscreen.tap(target.x,target.y);
    await expect(page.locator('.erhq-room-ghost')).toHaveAttribute('data-valid','true');
    await expect(page.getByRole('button',{name:'Place room',exact:true})).toBeEnabled();
    expect(await page.locator('.erhq-tools').evaluate(n=>n.scrollWidth<=n.clientWidth)).toBe(true);
    await page.screenshot({path:'dist/room-block-touch.png'});
    expect(errors).toEqual([]);
});
});
test('modular exterior stays closed and has no dark drop-offs when fitting, panning or resizing',async({page})=>{
    const {errors}=await setup(page,{modular:true});
    async function noPits() {
        await page.evaluate(()=>new Promise(resolve=>{let n=0;function frame(){if(++n===4)resolve();else requestAnimationFrame(frame);}requestAnimationFrame(frame);}));
        const count=await page.locator('.erhq-canvas canvas').evaluate(canvas=>{
            const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
            let count=0;
            for(let i=0;i<pixels.length;i+=4)if(pixels[i]===23 && pixels[i+1]===47 && pixels[i+2]===51)count++;
            return count;
        });
        expect(count).toBe(0);
    }
    for(const viewport of [{width:1600,height:1100},{width:2100,height:850},{width:430,height:932}]) {
        await page.setViewportSize(viewport);
        await page.getByRole('button',{name:'Fit office map',exact:true}).click();
        await noPits();
        await page.getByRole('button',{name:'Center on my character',exact:true}).click();
        const box=await page.locator('.erhq-canvas canvas').boundingBox();
        for(const offset of [-2000,2000]) {
            await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
            await page.mouse.down({button:'middle'});
            await page.mouse.move(box.x+box.width/2+offset,box.y+box.height/2,{steps:3});
            await page.mouse.up({button:'middle'});
            await noPits();
        }
    }
    await page.setViewportSize({width:1600,height:1100});
    await page.getByRole('button',{name:'Center on my character',exact:true}).click();
    await noPits();
    await page.screenshot({path:'dist/office-closed-exterior.png'});
    expect(errors).toEqual([]);
});
test('WoW-style character, self-target, map, social and chat shortcuts work without stealing typing',async({page})=>{
    const {calls,errors}=await setup(page);
    await page.locator('.erhq-canvas').focus();
    await page.keyboard.press('c');
    await expect(page.getByRole('menu',{name:'Actions for Alice'})).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('menuitem',{name:'Customize character'})).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button',{name:'Save character'})).toBeVisible();
    await expect.poll(()=>page.locator('.erhq-panel-body').evaluate(node=>node.contains(document.activeElement))).toBe(true);
    await page.locator('.erhq-canvas').focus();
    await page.keyboard.press('F1');
    await expect(page.getByRole('menu',{name:'Actions for Alice'})).toBeVisible();
    await page.keyboard.press('c');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(page.locator('.erhq-canvas')).toBeFocused();
    await page.keyboard.press('m');
    await expect(page.getByRole('heading',{name:'Around the workshop'})).toBeVisible();
    await page.keyboard.press('m');
    await expect(page.getByRole('dialog',{name:'Office tools'})).toHaveCount(0);
    await page.keyboard.press('o');
    await expect(page.getByText('3 online · 1 viewing the office')).toBeVisible();
    await page.keyboard.press('o');
    await page.keyboard.press('Enter');
    const message=page.getByLabel('Disappears in 6s');
    await expect(message).toBeFocused();
    await page.keyboard.type('c m o are just letters');
    await expect(message).toHaveValue('c m o are just letters');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect.poll(()=>calls.some(c=>c.body?.kind==='speech' && c.body.text==='c m o are just letters')).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.locator('.erhq-canvas')).toBeFocused();
    await page.keyboard.down('ArrowDown');
    await expect.poll(()=>calls.some(c=>c.path.endsWith('/input') && c.body.dy===1)).toBe(true);
    await page.keyboard.up('ArrowDown');
    expect(errors).toEqual([]);
});
test('responsive touch view and reconnect handler',async({page})=>{
    await page.setViewportSize({width:430,height:932});
    const {calls,errors}=await setup(page);
    await page.evaluate(()=>window.reconnect());
    await expect.poll(()=>calls.filter(c=>c.path.endsWith('/join')).length).toBe(2);
    expect(await page.locator('.erhq').evaluate(e=>e.scrollWidth<=innerWidth)).toBe(true);
    await page.screenshot({path:'dist/office-mobile.png'});
    await officeMenu(page,'Help and controls');
    await expect(page.getByText('Touch',{exact:true})).toBeVisible();
    await expect(page.getByRole('button',{name:'Close panel',exact:true})).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog',{name:'Office tools',exact:true})).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('.erhq')).toHaveCount(0);
    expect(errors).toEqual([]);
});
test('disabled office remains administrable and can be re-entered',async({page})=>{
    const data=snapshot();
    let denied=true;
    await page.route(`**/plugins/${id}/api/**`,async route=>{
        const path=new URL(route.request().url()).pathname;
        if(path.endsWith('/api/admin')) {
            await route.fulfill({json:{settings:{version:1,enabled:true,eligible_team_ids:['team'],inactivity_seconds:300,features:data.features,accessories:data.accessories,room_channels:{}},teams:[{id:'team',name:'Elevator Robot'}],master_enabled:true}});
        } else if(path.endsWith('/join') && denied) {
            denied=false;await route.fulfill({status:403,json:{error:'Office disabled'}});
        } else await route.fulfill({json:data});
    });
    await page.goto('/');await page.getByRole('button',{name:'Virtual HQ',exact:true}).click();
    await expect(page.getByRole('alert')).toContainText('Office disabled');
    await officeMenu(page,'Settings');
    await page.getByRole('button',{name:'Administration',exact:true}).click();
    await expect(page.getByLabel('Return after inactivity (minutes)')).toHaveValue('5');
    await page.getByRole('button',{name:'Re-enter office'}).click();
    await expect(page.locator('.erhq-loading')).toBeHidden({timeout:30000});
    await expect(page.locator('.erhq-canvas canvas')).toBeVisible();
});
test('pixel furniture hit targets, coffee, seating and actual elevator animation',async({page})=>{
    await page.setViewportSize({width:1400,height:1200});
    const {data,calls,errors}=await setup(page);
    await overview(page);
    const box=await page.locator('.erhq-canvas canvas').boundingBox();
    const zoom=Math.max(box.width/(data.layout.width*32),box.height/(data.layout.height*32));
    const point=(x,y)=>({x:box.x+box.width/2+(x-data.layout.width/2)*32*zoom,y:box.y+box.height/2+(y-data.layout.height/2)*32*zoom});
    async function move(x,y) {
        data.players[0].x=x;data.players[0].y=y;data.players[0].posture='standing';data.sequence++;
        await page.evaluate(({id,data})=>window.ws[`custom_${id}_state`]({data}),{id,data});
    }
    await move(13.5,5.5);
    const elevator=point(13.5,1.5);await page.mouse.click(elevator.x,elevator.y);
    const floorButton=page.getByRole('menuitem',{name:'01 · Headquarters · you are here'});
    await expect(floorButton).toHaveCount(0);
    await arriveAtClickedTarget(page,data,calls);
    await expect(floorButton).toBeEnabled();
    const topLeft=point(12.1,0.8),bottomRight=point(14.8,2.4);
    const clip={x:topLeft.x,y:topLeft.y,width:bottomRight.x-topLeft.x,height:bottomRight.y-topLeft.y};
    const before=await page.screenshot({clip});
    await floorButton.click();
    await expect.poll(async()=>!(await page.screenshot({clip})).equals(before)).toBe(true);
    expect(calls.some(c=>c.body?.kind==='floor' && c.body.target==='hq')).toBe(true);
    await move(24.5,5.5);
    await overview(page);
    const previousWalks=calls.filter(c=>c.body?.kind==='walk').length;
    const coffee=point(24,2.25);await page.mouse.click(coffee.x,coffee.y);
    await arriveAtClickedTarget(page,data,calls,previousWalks);
    await page.getByRole('menuitem',{name:'Brew a pixel coffee ☕'}).click();
    expect(calls.some(c=>c.body?.kind==='coffee')).toBe(true);
    await move(21.5,7.5);
    await overview(page);
    const sofa=point(20.5,6.25);await page.mouse.click(sofa.x,sofa.y);
    await page.getByRole('menuitem',{name:'Take a seat',exact:true}).click();
    expect(calls.some(c=>c.body?.kind==='sit' && c.body.target==='sofa')).toBe(true);
    expect(errors).toEqual([]);
});

test('walking to a clicked target defers its panel and manual movement cancels it',async({page})=>{
    await page.setViewportSize({width:1400,height:1200});
    const {data,calls,errors}=await setup(page);
    await overview(page);
    const box=await page.locator('.erhq-canvas canvas').boundingBox();
    const zoom=Math.max(box.width/(data.layout.width*32),box.height/(data.layout.height*32));
    const point=(x,y)=>({x:box.x+box.width/2+(x-data.layout.width/2)*32*zoom,y:box.y+box.height/2+(y-data.layout.height/2)*32*zoom});
    const elevator=point(13.5,1.5);
    await page.mouse.click(elevator.x,elevator.y);
    await expect.poll(()=>calls.some(c=>c.body?.kind==='walk')).toBe(true);
    const floorButton=page.getByRole('menuitem',{name:'01 · Headquarters · you are here'});
    await expect(floorButton).toHaveCount(0);
    await page.locator('.erhq-canvas').focus();
    await page.keyboard.press('ArrowDown');
    await arriveAtClickedTarget(page,data,calls);
    await overview(page); // Let several actual renderer frames process the arrival.
    await expect(floorButton).toHaveCount(0);
    // Clicking again while already beside the target needs no extra walk.
    await page.mouse.click(elevator.x,elevator.y);
    await expect(floorButton).toBeVisible();
    expect(calls.filter(c=>c.body?.kind==='walk')).toHaveLength(1);
    expect(errors).toEqual([]);
});

test('all map target types show hover previews without walking or opening panels',async({page})=>{
    await page.setViewportSize({width:1400,height:1200});
    const {data,calls,errors}=await setup(page);
    await overview(page);
    const box=await page.locator('.erhq-canvas canvas').boundingBox();
    const zoom=Math.max(box.width/(data.layout.width*32),box.height/(data.layout.height*32));
    const point=(x,y)=>({x:box.x+box.width/2+(x-data.layout.width/2)*32*zoom,y:box.y+box.height/2+(y-data.layout.height/2)*32*zoom});
    const desk=data.layout.desks[0],self=data.players[0];
    const targets=[
        {x:13.5,y:1.5,label:'Elevator · choose a floor'},
        {x:24,y:2.25,label:'Coffee · freshly brewed pixels'},
        {x:6.5,y:9.5,label:'THE BOARDROOM'},
        {x:desk.x+0.3,y:desk.y+1.2,label:'Desk · Alice'},
        {x:self.x,y:self.y-0.65,label:'Alice'},
    ];
    const before=calls.filter(c=>c.path.endsWith('/action')).length;
    for(const target of targets) {
        const p=point(target.x,target.y);
        await page.mouse.move(p.x,p.y);
        await expect(page.getByRole('tooltip')).toHaveText(target.label);
        if(target===targets[0]) await page.screenshot({path:'dist/office-hover-preview.png'});
        const tooltip=await page.getByRole('tooltip').boundingBox();
        expect(tooltip.x).toBeGreaterThanOrEqual(box.x);
        expect(tooltip.x+tooltip.width).toBeLessThanOrEqual(box.x+box.width+1);
        expect(tooltip.y+tooltip.height).toBeLessThanOrEqual(box.y+box.height+1);
        await expect(page.getByRole('dialog',{name:'Office tools'})).toHaveCount(0);
    }
    expect(calls.filter(c=>c.path.endsWith('/action'))).toHaveLength(before);
    await page.mouse.move(box.x+2,box.y+2);
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    await page.getByRole('button',{name:'Exit office'}).click();
    await expect(page.locator('.erhq-target-preview')).toHaveCount(0);
    expect(errors).toEqual([]);
});

for(const mobile of [false,true]) test.describe(`context wheel ${mobile?'touch':'desktop'}`,()=>{
    test.use({viewport:mobile?{width:430,height:932}:{width:1400,height:1200},hasTouch:mobile});
    test('context actions and emoji submenu stay in bounds and dismiss cleanly',async({page})=>{
        const {data,calls,errors}=await setup(page);
        await expect(page.locator('.erhq-reactions')).toHaveCount(0);
        const openSelf=()=>clickSelf(page,data,mobile);
        await openSelf();
        const wheel=page.getByRole('menu',{name:'Actions for Alice'});
        await expect(wheel).toBeVisible();
        const before=calls.filter(c=>c.path.endsWith('/action')).length;
        async function withinMap() {
            const map=await page.locator('.erhq-canvas').boundingBox(),box=await page.getByRole('menu').boundingBox();
            expect(box.x).toBeGreaterThanOrEqual(map.x);
            expect(box.y).toBeGreaterThanOrEqual(map.y);
            expect(box.x+box.width).toBeLessThanOrEqual(map.x+map.width+1);
            expect(box.y+box.height).toBeLessThanOrEqual(map.y+map.height+1);
        }
        await withinMap();
        await page.screenshot({path:`dist/office-wheel-${mobile?'mobile':'desktop'}.png`});
        await page.getByRole('menuitem',{name:'Emojis',exact:true}).click();
        await expect(page.getByRole('menu',{name:'Actions for Emojis'})).toBeVisible();
        expect(calls.filter(c=>c.path.endsWith('/action'))).toHaveLength(before);
        await page.screenshot({path:`dist/office-wheel-emojis-${mobile?'mobile':'desktop'}.png`});
        await page.getByRole('menuitem',{name:'Back to actions'}).click();
        await expect(wheel).toBeVisible();
        await page.getByRole('menuitem',{name:'Emojis',exact:true}).click();
        await page.getByRole('menuitem',{name:'React ❤️',exact:true}).click();
        await expect(page.getByRole('menu')).toHaveCount(0);
        await expect.poll(()=>calls.filter(c=>c.body?.kind==='reaction' && c.body.text==='❤️').length).toBe(1);
        await expect(page.locator('.erhq-canvas')).toBeFocused();
        // Complete a reaction using only the keyboard, then resume movement
        // without clicking or manually focusing the map.
        await openSelf();
        await page.getByRole('menuitem',{name:'Emojis',exact:true}).focus();
        await page.keyboard.press('Enter');
        await expect(page.getByRole('menu',{name:'Actions for Emojis'})).toBeVisible();
        await page.keyboard.press('End');
        await expect(page.getByRole('menuitem',{name:'React ❤️',exact:true})).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(page.getByRole('menu')).toHaveCount(0);
        await expect(page.locator('.erhq-canvas')).toBeFocused();
        const inputs=calls.filter(c=>c.path.endsWith('/input') && c.body.dy===-1).length;
        await page.keyboard.down('w');
        await expect.poll(()=>calls.filter(c=>c.path.endsWith('/input') && c.body.dy===-1).length).toBeGreaterThan(inputs);
        await page.keyboard.up('w');
        await openSelf();
        await page.getByRole('menuitem',{name:'Wave 👋'}).focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('.erhq-canvas')).toBeFocused();
        await openSelf();
        await page.keyboard.press('ArrowRight');
        await expect(page.getByRole('menuitem',{name:'Customize character',exact:true})).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(page.getByRole('menu')).toHaveCount(0);
        await expect(page.locator('.erhq')).toBeVisible();
        await openSelf();
        await page.getByRole('button',{name:'Center on my character',exact:true}).click();
        await expect(page.getByRole('menu')).toHaveCount(0);
        // A real map click near the player's feet opens at that point, clamped
        // away from the bottom edge rather than covering the sidebar or footer.
        await page.getByRole('button',{name:'Center on my character',exact:true}).click();
        const box=await page.locator('.erhq-canvas canvas').boundingBox();
        await clickSelf(page,data);
        await expect(page.getByRole('menu')).toBeVisible();
        await withinMap();
        await page.setViewportSize(mobile?{width:390,height:844}:{width:1200,height:900});
        await withinMap();
        expect(errors).toEqual([]);
    });
});

test('textured flooring fills the viewport and desks have no public numbers',async({page})=>{
    await page.setViewportSize({width:1400,height:1200});
    await page.addInitScript(()=>{
        window.officeText=[];
        window.officeTextStyles=[];
        const original=CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText=function(text,...args) {
            window.officeText.push(String(text));
            window.officeTextStyles.push({text:String(text),color:String(this.fillStyle),background:this.getImageData(0,0,1,1).data[3]});
            return original.call(this,text,...args);
        };
    });
    const {data,calls,errors}=await setup(page);
    await overview(page);
    expect(data.layout.desks).toHaveLength(4);
    expect(data.layout.width*data.layout.height).toBeLessThan(52*40*0.35);
    async function flooring() {
        return page.locator('.erhq-canvas canvas').evaluate(canvas=>{
            const ctx=canvas.getContext('2d');
            return [[8,8],[canvas.width-24,8],[8,canvas.height-24],[canvas.width-24,canvas.height-24]].map(([x,y])=>{
                const {data}=ctx.getImageData(x,y,16,16);
                let opaque=true;
                for(let i=0;i<data.length;i+=4) {
                    opaque &&= data[i+3]===255;
                }
                return opaque;
            }).every(Boolean);
        });
    }
    await expect.poll(flooring).toBe(true);
    const canvas=await page.locator('.erhq-canvas canvas').boundingBox();
    const zoom=Math.max(canvas.width/(data.layout.width*32),canvas.height/(data.layout.height*32));
    const flooringColor=await page.locator('.erhq-canvas canvas').evaluate((c,{zoom,width,height})=>{
        const x=Math.round(c.width/2+(3.5-width/2)*32*zoom);
        const y=Math.round(c.height/2+(4.5-height/2)*32*zoom);
        return Array.from(c.getContext('2d').getImageData(x,y,1,1).data);
    },{zoom,width:data.layout.width,height:data.layout.height});
    expect(flooringColor[0]).toBeGreaterThan(flooringColor[1]);
    expect(flooringColor[1]).toBeGreaterThan(flooringColor[2]);
    await expect(page.locator('.erhq-scene-caption')).toHaveCount(0);
    for(const room of data.layout.rooms){
        const labels=await page.evaluate(name=>window.officeTextStyles.filter(t=>t.text===name),room.name);
        expect(labels.length).toBeGreaterThan(0);
        expect(labels.every(t=>t.color==='#273f3a'&&t.background===0)).toBe(true);
    }
    const side=data.layout.rooms.find(r=>r.id==='reception');
    const wallColors=await page.locator('.erhq-canvas canvas').evaluate((c,{zoom,width,height,x,y})=>{
        const ctx=c.getContext('2d');
        return [0.25,0.75,1.25,1.75].map(offset=>{
            const px=Math.round(c.width/2+(x-width/2)*32*zoom);
            const py=Math.round(c.height/2+(y+offset-height/2)*32*zoom);
            return Array.from(ctx.getImageData(px,py,1,1).data).join(',');
        });
    },{zoom,width:data.layout.width,height:data.layout.height,x:side.x+side.w-0.5,y:side.y+2});
    expect(new Set(wallColors).size).toBe(1);
    const desk=data.layout.desks[0];
    await page.mouse.click(canvas.x+canvas.width/2+(desk.x+0.4-data.layout.width/2)*32*zoom,
        canvas.y+canvas.height/2+(desk.y+1-data.layout.height/2)*32*zoom);
    await expect(page.getByRole('menu',{name:'Actions for Desk · Alice',exact:true})).toBeVisible();
    await expect(page.locator('.erhq')).not.toContainText(/desk \d/i);
    expect(await page.evaluate(()=>window.officeText.filter(t=>/^\d+$/.test(t)))).toEqual([]);
    const characterLabels=await page.evaluate(()=>window.officeText);
    expect(characterLabels).toContain('You');
    expect(characterLabels).toContain('Bob');
    expect(characterLabels).not.toContain('Alice · you');
    await expect(page.locator('.erhq')).not.toContainText(/cozy/i);
    await officeMenu(page,'People');
    await expect(page.locator('.erhq-panel-body')).not.toContainText(/desk \d/i);
    await page.getByRole('button',{name:/Bob.*away/}).click();
    await expect(page.locator('.erhq-panel-body')).not.toContainText(/desk \d/i);
    await page.getByRole('button',{name:'Close panel',exact:true}).click();
    mkdirSync('dist',{recursive:true});
    await page.screenshot({path:'dist/office-atmosphere.png'});
    await page.getByRole('button',{name:'Zoom out',exact:true}).click();
    await page.getByRole('button',{name:'Zoom out',exact:true}).click();
    await expect.poll(flooring).toBe(true);
    await page.setViewportSize({width:1280,height:900});
    await expect.poll(flooring).toBe(true);
    expect(errors).toEqual([]);
});

for (const mobile of [false,true]) test(`player-follow camera, overview, pan and resize (${mobile?'touch/reduced motion':'desktop'})`,async({page})=>{
    if (mobile) {
        await page.setViewportSize({width:430,height:932});
        await page.emulateMedia({reducedMotion:'reduce'});
    }
    await page.addInitScript(()=>{
        let source;
        const draw=CanvasRenderingContext2D.prototype.drawImage;
        CanvasRenderingContext2D.prototype.drawImage=function(image,...args) {
            if(this.canvas instanceof HTMLCanvasElement && this.canvas.closest('.erhq-canvas') &&
                image instanceof HTMLCanvasElement && image.width===768 && image.height===48) {
                source ||= image;
                if(image===source) {
                    const m=this.getTransform();
                    window.selfDraw={x:m.e,y:m.f,zoom:Math.hypot(m.a,m.b),
                        width:this.canvas.width,height:this.canvas.height,seated:args[0]/32%6===5,frame:(window.selfDraw?.frame || 0)+1};
                }
            }
            return draw.call(this,image,...args);
        };
    });
    const {data,calls,errors}=await setup(page);
    const rendered=()=>page.evaluate(()=>window.selfDraw);
    const centered=()=>page.evaluate(({player,layout})=>{
        const d=window.selfDraw;
        if(!d) return false;
        const expected=(p,size,extent)=>Math.max(size-(extent-p)*32*d.zoom,Math.min(size/2,p*32*d.zoom));
        return Math.abs(d.x-expected(player.x,d.width,layout.width))<4 &&
            Math.abs(d.y-expected(player.y,d.height,layout.height)-(d.seated?14:4)*d.zoom)<4;
    },{player:data.players[0],layout:data.layout});
    async function frames() {
        const before=(await rendered()).frame;
        await expect.poll(async()=>(await rendered()).frame).toBeGreaterThan(before+4);
    }
    async function move(x,y,rebuild=false) {
        Object.assign(data.players[0],{x,y,posture:'standing'});
        data.sequence++;
        if(rebuild) data.layout.version++;
        await page.evaluate(({id,data})=>window.ws[`custom_${id}_state`]({data}),{id,data});
        await frames();
    }
    await expect.poll(async()=>(await rendered())?.zoom).toBeCloseTo(2.4);
    await expect.poll(centered).toBe(true);
    await page.locator('.erhq-canvas').focus();
    await page.keyboard.down('ArrowDown');
    await expect.poll(()=>calls.some(c=>c.path.endsWith('/input') && c.body.dy===1)).toBe(true);
    await frames();
    await expect.poll(centered).toBe(true);
    await page.keyboard.up('ArrowDown');
    await move(9.5,10.5);
    await expect.poll(centered).toBe(true);
    await page.getByRole('button',{name:'Zoom in',exact:true}).click();
    await move(15.5,10.5,true);
    await expect.poll(async()=>(await rendered()).zoom).toBeCloseTo(2.6);
    await expect.poll(centered).toBe(true);
    await page.screenshot({path:`dist/office-follow-${mobile?'mobile':'desktop'}.png`});
    await overview(page);
    const old=await rendered();
    expect(old.zoom).toBeLessThan(2.4);
    await move(20.5,10.5);
    await expect.poll(async()=>(await rendered()).x).toBeGreaterThan(old.x+30);
    expect((await rendered()).zoom).toBeCloseTo(old.zoom);
    await page.getByRole('button',{name:'Center on my character'}).click();
    await expect.poll(centered).toBe(true);
    const box=await page.locator('.erhq-canvas canvas').boundingBox();
    await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
    await page.mouse.down({button:'middle'});
    await page.mouse.move(box.x+box.width/2+70,box.y+box.height/2+30,{steps:4});
    await page.mouse.up({button:'middle'});
    await frames();
    expect(await centered()).toBe(false);
    await move(22.5,10.5);
    expect(await centered()).toBe(false);
    await page.getByRole('button',{name:'Center on my character'}).click();
    await expect.poll(centered).toBe(true);
    await page.setViewportSize(mobile ? {width:390,height:844} : {width:1280,height:900});
    await frames();
    await expect.poll(centered).toBe(true);
    // Recover the visible world rectangle from the actual self sprite transform.
    // Bounds, rather than exact centering, take priority near the office edges.
    async function insideOffice() {
        const d=await rendered(),p=data.players[0];
        const left=p.x*32-d.x/d.zoom,top=p.y*32+4-d.y/d.zoom;
        return left>=-2 && top>=-2 &&
            left+d.width/d.zoom<=data.layout.width*32+2 &&
            top+d.height/d.zoom<=data.layout.height*32+2;
    }
    for(const [x,y] of [[1.5,1.5],[26.5,1.5],[26.5,22.5],[1.5,22.5]]) {
        await move(x,y);
        await expect.poll(insideOffice).toBe(true);
    }
    await overview(page);
    for(let i=0;i<20;i++) await page.getByRole('button',{name:'Zoom out',exact:true}).click();
    await frames();
    let d=await rendered();
    expect(d.zoom).toBeCloseTo(Math.max(d.width/(data.layout.width*32),d.height/(data.layout.height*32)));
    await expect.poll(insideOffice).toBe(true);
    const viewport=await page.locator('.erhq-canvas canvas').boundingBox();
    await page.mouse.move(viewport.x+viewport.width/2,viewport.y+viewport.height/2);
    for(let i=0;i<20;i++) await page.mouse.wheel(0,500);
    await frames();
    await expect.poll(insideOffice).toBe(true);
    await page.mouse.down({button:'middle'});
    await page.mouse.move(viewport.x+2,viewport.y+2,{steps:5});
    await page.mouse.up({button:'middle'});
    await frames();
    await expect.poll(insideOffice).toBe(true);
    await page.setViewportSize(mobile?{width:600,height:900}:{width:1660,height:900});
    await frames();
    d=await rendered();
    expect(d.zoom).toBeGreaterThanOrEqual(Math.max(d.width/(data.layout.width*32),d.height/(data.layout.height*32))-0.001);
    await expect.poll(insideOffice).toBe(true);
    expect(errors).toEqual([]);
});
