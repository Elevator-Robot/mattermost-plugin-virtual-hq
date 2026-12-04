// Repeatable screenshots of the localhost sandbox; never connect to production.
import {chromium,expect} from '@playwright/test';
import {existsSync,mkdirSync,writeFileSync} from 'node:fs';
const pass=process.argv[2] || 'current';
if(!/^[a-z0-9-]+$/.test(pass)) throw new Error('Use a simple review-pass name.');
const directory=`dist/visual-review/${pass}`;
mkdirSync(directory,{recursive:true});
const port=Number(process.env.REVIEW_PORT || 8464);
if(!Number.isInteger(port) || port<1024 || port>65535) throw new Error('Choose a local review port.');
const origin=`http://127.0.0.1:${port}`;
const office='/plugins/com.elevatorrobot.virtual-hq/api/office/team';
const browser=await chromium.launch({
    executablePath:process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),
    args:['--no-sandbox'],
});
try {
    const page=await browser.newPage({viewport:{width:1660,height:1140}});
    let client;
    const errors=[],failures=[];
    page.on('request',r=>{if(r.url().endsWith(`${office}/join`)) client=r.postDataJSON().client_id;});
    page.on('pageerror',e=>errors.push(e.message));
    page.on('response',r=>{if(r.url().includes('/plugins/') && r.status()>=400) failures.push({status:r.status(),path:new URL(r.url()).pathname});});
    await page.goto(origin);
    await expect(page.locator('.erhq-canvas canvas')).toBeVisible();
    await expect(page.locator('.erhq-loading')).toBeHidden();
    const state=await(await page.request.get(origin+office)).json();
    if(!state.self_id.startsWith('demo-') || !client) throw new Error('Visual review requires the local demo identity.');
    const frames=()=>page.evaluate(()=>new Promise(resolve=>{
        let n=0;const next=()=>++n===4?resolve():requestAnimationFrame(next);
        requestAnimationFrame(next);
    }));
    const act=async body=>{
        const response=await page.request.post(origin+office+'/action',{data:{...body,client_id:client}});
        expect(response.status()).toBe(200);
    };
    await page.getByRole('button',{name:'Fit office map'}).click();
    await frames();
    await page.screenshot({path:`${directory}/overview.png`});
    const reception=state.layout.rooms.find(r=>r.id==='reception');
    const lounge=state.layout.rooms.find(r=>r.id==='break');
    const gap=lounge.x-reception.x-reception.w;
    const target={x:gap>0?reception.x+reception.w+0.5:lounge.x+1.5,y:lounge.y+3.5};
    await page.getByRole('button',{name:'Center on my character'}).click();
    await act({kind:'walk',...target});
    await expect.poll(async()=>{
        const s=await(await page.request.get(origin+office)).json(),p=s.players.find(p=>p.user_id===s.self_id);
        return Math.hypot(p.x-target.x,p.y-target.y);
    },{timeout:30000}).toBeLessThan(0.02);
    await frames();
    await page.screenshot({path:`${directory}/wall-detail.png`});
    const box=await page.locator('.erhq-canvas canvas').boundingBox();
    await page.screenshot({path:`${directory}/wall-crop.png`,clip:{
        x:Math.round(box.x+box.width/2-250),y:Math.round(box.y+box.height/2-280),
        width:Math.min(500,Math.floor(box.width)),height:Math.min(560,Math.floor(box.height)),
    }});
    await act({kind:'return'});
    await expect.poll(async()=>{
        const s=await(await page.request.get(origin+office)).json();
        return s.players.find(p=>p.user_id===s.self_id).posture;
    },{timeout:30000}).toBe('sitting');
    await frames();
    await page.screenshot({path:`${directory}/workspace.png`});
    await page.setViewportSize({width:430,height:932});
    await frames();
    await page.screenshot({path:`${directory}/mobile.png`});
    expect(errors).toEqual([]);
    expect(failures).toEqual([]);
    const result={pass,footprint:[state.layout.width,state.layout.height],desks:state.layout.desks.length,
        wall_review_position:target,errors,failures,
        images:['overview','wall-detail','wall-crop','workspace','mobile'].map(n=>`${directory}/${n}.png`),
        visual_review:'Images must be opened and assessed; capture alone is not visual approval.'};
    writeFileSync(`${directory}/capture.json`,JSON.stringify(result,null,2)+'\n');
    console.log(JSON.stringify(result,null,2));
} finally {await browser.close();}
