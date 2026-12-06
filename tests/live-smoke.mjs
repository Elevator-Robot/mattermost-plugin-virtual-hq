// Explicitly authorized authentication arrives only over stdin. Never log it.
import {chromium,expect} from '@playwright/test';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
let input='';for await(const chunk of process.stdin) input+=chunk;
let auth;
try {auth=JSON.parse(input);} catch {throw new Error('Invalid authentication JSON; contents omitted.');}
const {url,token,csrf,userID,teamName,channelName,dmUsername,inactivityMinutes=5}=auth;
if(![teamName,channelName].every(v=>typeof v==='string' && /^[a-z0-9_-]+$/.test(v))) throw new Error('Explicit teamName and channelName are required.');
if(dmUsername && !/^[a-z0-9._-]+$/.test(dmUsername)) throw new Error('Invalid DM target username.');
const id='com.elevatorrobot.virtual-hq';
const expectedVersion=JSON.parse(readFileSync('plugin.json','utf8')).version;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:['--no-sandbox']});
const result={server:'Mattermost',browser:'Chromium',checks:[],plugin_errors:[]};
try {
    const context=await browser.newContext({viewport:{width:1660,height:1140}});
    await context.addCookies([
        {name:'MMAUTHTOKEN',value:token,url,httpOnly:true,secure:true,sameSite:'Lax'},
        {name:'MMUSERID',value:userID,url,secure:true,sameSite:'Lax'},
        ...(csrf?[{name:'MMCSRF',value:csrf,url,secure:true,sameSite:'Lax'}]:[]),
    ]);
    await context.route(`${url}/**`,route=>{
        const path=new URL(route.request().url()).pathname;
        return route.continue({headers:{...route.request().headers(),...((path.startsWith('/api/') || path.startsWith('/plugins/'))?{Authorization:`Bearer ${token}`}:{})}});
    });
    const page=await context.newPage();
    await page.addInitScript(()=>{
        const labels=new WeakSet();
        const fill=CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText=function(text,...args) {
            if(String(text)==='You') labels.add(this.canvas);
            return fill.call(this,text,...args);
        };
        const draw=CanvasRenderingContext2D.prototype.drawImage;
        CanvasRenderingContext2D.prototype.drawImage=function(image,...args) {
            if(this.canvas instanceof HTMLCanvasElement && this.canvas.closest('.erhq-canvas')) {
                const m=this.getTransform();
                if(image instanceof HTMLCanvasElement && image.width===768 && image.height===48) {
                    window.officeActorZoom=Math.hypot(m.a,m.b);
                }
                if(labels.has(image)) window.officeSelfLabel={
                    x:m.e,y:m.f,w:this.canvas.width,h:this.canvas.height,
                    frame:(window.officeSelfLabel?.frame || 0)+1,
                };
            }
            return draw.call(this,image,...args);
        };
    });
    const ws=[];
    page.on('websocket',socket=>socket.on('framereceived',frame=>{
        try {const m=JSON.parse(String(frame.payload));if(m.event?.startsWith(`custom_${id}_`)) ws.push({event:m.event,data:m.data});}catch{}
    }));
    page.on('pageerror',e=>{if(e.stack?.includes(id) || e.message.includes('Phaser')) result.plugin_errors.push(e.message);});
    const responses=[],assets=[];
    page.on('response',r=>{
        if(r.url().includes(`/plugins/${id}/api/`)) responses.push({path:new URL(r.url()).pathname,status:r.status()});
        if(r.url().includes(`/plugins/${id}/game-assets/`)) assets.push({path:new URL(r.url()).pathname,status:r.status()});
    });
    await page.goto(`${url}/${teamName}/channels/${channelName}`);
    await page.getByText('View in Browser',{exact:true}).click({timeout:10000}).catch(()=>{});
    const icon=page.getByRole('button',{name:/Virtual HQ|Enter Elevator Robot headquarters/}).first();
    const img=page.getByRole('img',{name:/Virtual HQ/});
    const link=page.getByRole('link',{name:/Virtual HQ/});
    // Mattermost 11.7 moves legacy header icons into an app-bar div whose
    // nested role=button has no accessible name for decorative SVGs.
    const appBar=page.locator(`[id="app-bar-icon-${id}"]`);
    await icon.or(img).or(link).or(appBar).first().click({timeout:30000});
    const office=page.locator('.erhq');
    await expect(office).toBeVisible({timeout:30000});
    await expect(page.locator('.erhq-loading')).toBeHidden({timeout:30000});
    await expect(page.locator('.erhq-canvas canvas')).toBeVisible();
    await expect(page.getByRole('dialog',{name:'Virtual office',exact:true})).toBeVisible();
    await expect(office.locator('.erhq-header,.erhq-live')).toHaveCount(0);
    expect(await page.evaluate(()=>window.ElevatorRobotHQ?.version)).toBe(expectedVersion);
    await expect.poll(()=>page.evaluate(()=>window.officeActorZoom)).toBeCloseTo(2.4);
    result.plugin_version=expectedVersion;
    result.checks.push('live registered entry point, authenticated join, engine and all local art loaded');
    await office.getByRole('button',{name:'Fit office map'}).click();
    await expect.poll(()=>page.locator('.erhq-canvas canvas').evaluate(canvas=>{
        const ctx=canvas.getContext('2d');
        return [[8,8],[canvas.width-24,8],[8,canvas.height-24],[canvas.width-24,canvas.height-24]].every(([x,y])=>{
            const {data}=ctx.getImageData(x,y,16,16);
            for(let i=0;i<data.length;i+=4) {
                if(data[i+3]!==255) return false;
            }
            return true;
        });
    })).toBe(true);
    result.checks.push('office rendering covers all four live viewport corners without transparent gaps');
    await office.getByRole('button',{name:'Center on my character'}).click();
    await office.screenshot({path:'dist/live-office.png'});
    await page.locator('.erhq-canvas').focus();
    await page.keyboard.down('ArrowRight');
    await expect.poll(()=>ws.filter(e=>e.event===`custom_${id}_state` && (e.data.positions || e.data.players)?.some(p=>p.user_id===userID && p.posture!=='sitting')).length,{timeout:10000}).toBeGreaterThan(0);
    const frame=await page.evaluate(()=>window.officeSelfLabel?.frame || 0);
    await expect.poll(()=>page.evaluate(()=>window.officeSelfLabel?.frame || 0)).toBeGreaterThan(frame+5);
    await expect.poll(()=>page.evaluate(()=>{
        const p=window.officeSelfLabel;
        // Bounds take priority over exact centering near the perimeter.
        return !!p && p.x>=0 && p.x<=p.w && p.y>=-4 && p.y<=p.h;
    })).toBe(true);
    await page.keyboard.up('ArrowRight');
    result.checks.push('real Mattermost WebSocket movement event and directional input');
    result.checks.push('header-free office, 2.4x default zoom, and player-follow during movement');
    await office.getByRole('button',{name:/Customize Character/}).click();
    await expect(office.getByRole('combobox',{name:'Hair',exact:true})).toBeVisible();
    await office.getByRole('button',{name:'Save character'}).click();
    await expect(office.getByRole('status').filter({hasText:'Character saved'})).toBeVisible();
    result.checks.push('character preferences saved through live API');
    await office.getByRole('button',{name:/Return to Desk/}).click();
    await office.getByRole('button',{name:'Settings',exact:true}).click();
    await office.getByRole('button',{name:'Administration',exact:true}).click();
    await expect(office.getByLabel('Return after inactivity (minutes)')).toHaveValue(String(inactivityMinutes));
    result.checks.push('live protected administration renders existing configuration');
    await office.getByRole('button',{name:'Back to welcome'}).click();
    await office.getByRole('button',{name:/Online Users/}).click();
    await expect(office.locator('.erhq-panel-body')).not.toContainText(/desk \d/i);
    const target=dmUsername ? office.locator('.erhq-person').filter({hasText:dmUsername}).first() : null;
    if(target && await target.count()) {
        await target.click();
        await office.getByRole('menuitem',{name:'Send direct message'}).click();
        await expect(office).toHaveCount(0);
        await expect.poll(()=>new URL(page.url()).pathname).toBe(`/${teamName}/messages/@${dmUsername}`);
        result.checks.push('native Mattermost direct conversation opens without posting a message');
    } else {
        await office.getByRole('button',{name:'Exit office'}).click();
        result.checks.push('explicit office exit');
    }
    await expect.poll(()=>responses.filter(r=>r.path.endsWith('/action') && r.status===200).length).toBeGreaterThan(0);
    expect(result.plugin_errors).toEqual([]);
    expect(responses.filter(r=>r.status>=400)).toEqual([]);
    expect(assets.filter(r=>r.status>=400)).toEqual([]);
    expect(assets.some(r=>r.path.endsWith('/office.png'))).toBe(true);
    expect(assets.some(r=>r.path.endsWith('/characters.png'))).toBe(true);
    result.checks.push('no office API errors or plugin JavaScript exceptions');
    result.websocket_events=ws.length;
    result.api_requests=responses.length;
    result.local_assets=assets;
    writeFileSync('dist/live-smoke.json',JSON.stringify(result,null,2)+'\n');
    console.log(JSON.stringify(result,null,2));
    await context.close();
} finally {await browser.close();}
