import {test,expect} from '@playwright/test';
import {readFileSync,mkdirSync} from 'node:fs';
const id='com.elevatorrobot.virtual-hq';
async function overview(page) {
    await page.getByRole('button',{name:'Fit office map'}).click();
    // Apply the camera before computing pixel hit targets.
    await page.evaluate(()=>new Promise(resolve=>{
        let frames=0;
        const next=()=>++frames===4 ? resolve() : requestAnimationFrame(next);
        requestAnimationFrame(next);
    }));
}
function snapshot() {
    const layout=JSON.parse(readFileSync('server/default-office.json','utf8'));
    layout.desks=Array.from({length:8},(_,i)=>({id:i+1,floor:'hq',x:[4,10,16,22][i%4],y:i<4?20:28,seat:{x:[4,10,16,22][i%4]+1.5,y:(i<4?20:28)+2.5}}));
    return {team_id:'team',self_id:'alice',admin:true,sequence:1,server_time:Date.now(),inactivity_seconds:300,
        features:{speech:true,reactions:true,calls:true},accessories:[0,1,2,3],channels:{project:{id:'project-channel',name:'Brain in Cup'}},layout,
        players:['alice','bob','charlie','dana'].map((name,i)=>({user_id:name,name:name[0].toUpperCase()+name.slice(1),username:name,desk_id:i+1,
            floor:'hq',x:layout.desks[i].seat.x,y:layout.desks[i].seat.y,direction:3,posture:'sitting',viewing:i===0,status:['online','away','dnd','offline'][i],
            avatar:{skin:i,hair:i,hair_color:i,shirt:i,style:0,accessory:0}}))};
}
async function setup(page, {denyFirstJoin=false}={}) {
    const data=snapshot(),calls=[];
    let settings={version:1,enabled:true,eligible_team_ids:['team'],inactivity_seconds:300,features:data.features,accessories:data.accessories,room_channels:{}};
    await page.route(`**/plugins/${id}/api/**`,async route=>{
        const req=route.request(),path=new URL(req.url()).pathname,body=req.postDataJSON();
        calls.push({path,method:req.method(),body,headers:req.headers()});
        let result={ok:true};
        if(path.endsWith('/api/admin')) {
            if(req.method()==='POST') settings={...body,version:body.version+1};
            result={settings,teams:[{id:'team',name:'Elevator Robot'}],master_enabled:true};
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
    return {data,calls,errors};
}
test('real Phaser office renders, moves, customizes and cleans up',async({page})=>{
    const {calls,errors}=await setup(page);
    await expect(page.getByRole('heading',{name:/^The Office/})).toBeVisible();
    await page.getByRole('button',{name:'Center on my character'}).click();
    await page.locator('.erhq-canvas').focus();
    await page.keyboard.down('ArrowDown');
    await expect.poll(()=>calls.filter(c=>c.path.endsWith('/input') && c.body.dy===1).length).toBeGreaterThan(0);
    await page.keyboard.up('ArrowDown');
    await page.getByRole('button',{name:/Customize Character/}).click();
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
        data.players[1].x=27.5;data.players[1].y=14.5;data.sequence++;
        window.ws[`custom_${id}_state`]({data});
    },{id,data});
    await page.getByLabel('Office bubble · disappears in 6s').fill('Hello from the workshop');
    await page.getByRole('button',{name:'Send temporary office bubble'}).click();
    await expect(page.getByRole('status').filter({hasText:'Alice: Hello from the workshop'})).toBeVisible();
    await page.getByRole('button',{name:/Online Users/}).click();
    await page.getByRole('button',{name:/Bob.*away/}).click();
    await page.getByRole('button',{name:'Send direct message'}).click();
    await expect.poll(()=>page.evaluate(()=>window.lastNavigation)).toBe('/elevator-robot/messages/@bob');
    expect(calls.some(c=>c.body?.kind==='speech')).toBe(true);
    expect(errors).toEqual([]);
});
test('administrator configuration and keyboard-safe host navigation',async({page})=>{
    const {calls,errors}=await setup(page);
    await page.getByRole('button',{name:'Settings',exact:true}).click();
    await page.getByRole('button',{name:'Administration',exact:true}).click();
    await page.getByLabel('Return after inactivity (minutes)').fill('8');
    await page.getByRole('button',{name:'Save office settings'}).click();
    await expect.poll(()=>calls.findLast(c=>c.path.endsWith('/api/admin') && c.method==='POST')?.body.inactivity_seconds).toBe(480);
    await page.evaluate(()=>window.hostNavigate());
    await expect(page.locator('.erhq')).toHaveCount(0);
    expect(errors).toEqual([]);
});
test('responsive touch view and reconnect handler',async({page})=>{
    await page.setViewportSize({width:430,height:932});
    const {calls,errors}=await setup(page);
    await page.evaluate(()=>window.reconnect());
    await expect.poll(()=>calls.filter(c=>c.path.endsWith('/join')).length).toBe(2);
    expect(await page.locator('.erhq').evaluate(e=>e.scrollWidth<=innerWidth)).toBe(true);
    await page.screenshot({path:'dist/office-mobile.png'});
    await page.getByRole('button',{name:'Help and Controls'}).click();
    await expect(page.getByText('Touch',{exact:true})).toBeVisible();
    await page.keyboard.press('Escape');await page.keyboard.press('Escape');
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
    await page.getByRole('button',{name:'Settings',exact:true}).click();
    await page.getByRole('button',{name:'Administration',exact:true}).click();
    await expect(page.getByLabel('Return after inactivity (minutes)')).toHaveValue('5');
    await page.getByRole('button',{name:'Re-enter office'}).click();
    await expect(page.locator('.erhq-loading')).toBeHidden({timeout:30000});
    await expect(page.locator('.erhq-canvas canvas')).toBeVisible();
});
test('pixel furniture hit targets, coffee, seating and actual elevator animation',async({page})=>{
    const {data,calls,errors}=await setup(page);
    await overview(page);
    const box=await page.locator('.erhq-canvas canvas').boundingBox();
    const zoom=Math.min(box.width/(data.layout.width*32+48),box.height/(data.layout.height*32+48));
    const point=(x,y)=>({x:box.x+box.width/2+(x-data.layout.width/2)*32*zoom,y:box.y+box.height/2+(y-data.layout.height/2)*32*zoom});
    async function move(x,y) {
        data.players[0].x=x;data.players[0].y=y;data.players[0].posture='standing';data.sequence++;
        await page.evaluate(({id,data})=>window.ws[`custom_${id}_state`]({data}),{id,data});
    }
    await move(27.5,5.5);
    const elevator=point(27,3.25);await page.mouse.click(elevator.x,elevator.y);
    const floorButton=page.getByRole('button',{name:'01 · Headquarters · you are here'});
    await expect(floorButton).toBeEnabled();
    const topLeft=point(25.1,2.8),bottomRight=point(28.5,4.7);
    const clip={x:topLeft.x,y:topLeft.y,width:bottomRight.x-topLeft.x,height:bottomRight.y-topLeft.y};
    const before=await page.screenshot({clip});
    await floorButton.click();
    await expect.poll(async()=>!(await page.screenshot({clip})).equals(before)).toBe(true);
    expect(calls.some(c=>c.body?.kind==='floor' && c.body.target==='hq')).toBe(true);
    await move(46.5,5.5);
    const coffee=point(46,3.5);await page.mouse.click(coffee.x,coffee.y);
    await page.getByRole('button',{name:'Brew a pixel coffee ☕'}).click();
    expect(calls.some(c=>c.body?.kind==='coffee')).toBe(true);
    await move(38.5,8.5);
    const sofa=point(37,6.4);await page.mouse.click(sofa.x,sofa.y);
    await page.getByRole('button',{name:'Take a seat',exact:true}).click();
    expect(calls.some(c=>c.body?.kind==='sit' && c.body.target==='sofa')).toBe(true);
    expect(errors).toEqual([]);
});

test('textured flooring fills the viewport and desks have no public numbers',async({page})=>{
    await page.addInitScript(()=>{
        window.officeText=[];
        const original=CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText=function(text,...args) {
            window.officeText.push(String(text));
            return original.call(this,text,...args);
        };
    });
    const {data,errors}=await setup(page);
    await overview(page);
    async function flooring() {
        return page.locator('.erhq-canvas canvas').evaluate(canvas=>{
            const ctx=canvas.getContext('2d');
            return [[8,8],[canvas.width-24,8],[8,canvas.height-24],[canvas.width-24,canvas.height-24]].map(([x,y])=>{
                const {data}=ctx.getImageData(x,y,16,16),colors=new Set();
                let opaque=true,warm=true;
                for(let i=0;i<data.length;i+=4) {
                    colors.add(`${data[i]},${data[i+1]},${data[i+2]}`);
                    opaque &&= data[i+3]===255;
                    warm &&= data[i]>data[i+2];
                }
                return opaque && warm && colors.size>=3;
            }).every(Boolean);
        });
    }
    await expect.poll(flooring).toBe(true);
    const canvas=await page.locator('.erhq-canvas canvas').boundingBox();
    const zoom=Math.min(canvas.width/(data.layout.width*32+48),canvas.height/(data.layout.height*32+48));
    const desk=data.layout.desks[4];
    await page.mouse.click(canvas.x+canvas.width/2+(desk.x+1-data.layout.width/2)*32*zoom,
        canvas.y+canvas.height/2+(desk.y+1-data.layout.height/2)*32*zoom);
    await expect(page.getByRole('heading',{name:'Desk',exact:true})).toBeVisible();
    await expect(page.locator('.erhq-panel-body')).not.toContainText(/desk \d/i);
    expect(await page.evaluate(()=>window.officeText.filter(t=>/^\d+$/.test(t)))).toEqual([]);
    await expect(page.locator('.erhq')).not.toContainText(/cozy/i);
    await page.getByRole('button',{name:/Online Users/}).click();
    await expect(page.locator('.erhq-panel-body')).not.toContainText(/desk \d/i);
    await page.getByRole('button',{name:/Bob.*away/}).click();
    await expect(page.locator('.erhq-panel-body')).not.toContainText(/desk \d/i);
    await page.getByRole('button',{name:'Back to welcome'}).click();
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
                        width:this.canvas.width,height:this.canvas.height,frame:(window.selfDraw?.frame || 0)+1};
                }
            }
            return draw.call(this,image,...args);
        };
    });
    const {data,calls,errors}=await setup(page);
    const rendered=()=>page.evaluate(()=>window.selfDraw);
    const centered=()=>page.evaluate(()=>{
        const d=window.selfDraw;
        return !!d && Math.abs(d.x-d.width/2)<4 && Math.abs(d.y-d.height/2-4*d.zoom)<4;
    });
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
    await move(11.5,24.5);
    await expect.poll(centered).toBe(true);
    await page.getByRole('button',{name:'Zoom in',exact:true}).click();
    await move(15.5,24.5,true);
    await expect.poll(async()=>(await rendered()).zoom).toBeCloseTo(2.6);
    await expect.poll(centered).toBe(true);
    await page.screenshot({path:`dist/office-follow-${mobile?'mobile':'desktop'}.png`});
    await overview(page);
    const old=await rendered();
    expect(old.zoom).toBeLessThan(1);
    await move(21.5,24.5);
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
    await move(23.5,24.5);
    expect(await centered()).toBe(false);
    await page.getByRole('button',{name:'Center on my character'}).click();
    await expect.poll(centered).toBe(true);
    await page.setViewportSize(mobile ? {width:390,height:844} : {width:1280,height:900});
    await frames();
    await expect.poll(centered).toBe(true);
    expect(errors).toEqual([]);
});
