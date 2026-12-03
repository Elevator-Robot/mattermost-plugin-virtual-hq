// Read-only UI diagnostics. Authentication only over stdin; no chat bodies/storage dumps.
import {chromium} from '@playwright/test';
import {existsSync} from 'node:fs';
let raw='';for await(const chunk of process.stdin)raw+=chunk;
let auth;
try {auth=JSON.parse(raw);} catch {throw new Error('Invalid authentication JSON; contents omitted.');}
const {url,token,csrf,userID,teamName,channelName}=auth;
if(![teamName,channelName].every(v=>typeof v==='string' && /^[a-z0-9_-]+$/.test(v))) throw new Error('Explicit teamName and channelName are required.');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:['--no-sandbox']});
try {
    const context=await browser.newContext({viewport:{width:1660,height:1140}});
    await context.addCookies([{name:'MMAUTHTOKEN',value:token,url,httpOnly:true,secure:true,sameSite:'Lax'},{name:'MMUSERID',value:userID,url,secure:true,sameSite:'Lax'},...(csrf?[{name:'MMCSRF',value:csrf,url,secure:true,sameSite:'Lax'}]:[])]);
    await context.route(`${url}/**`,route=>{
        const p=new URL(route.request().url()).pathname;
        return route.continue({headers:{...route.request().headers(),...((p.startsWith('/api/')||p.startsWith('/plugins/'))?{Authorization:`Bearer ${token}`}:{})}});
    });
    const page=await context.newPage(),errors=[],bundleResponses=[];
    page.on('pageerror',e=>errors.push({name:e.name,message:e.message.slice(0,240)}));
    page.on('response',r=>{if(r.url().includes('com.elevatorrobot.virtual-hq')||r.url().includes('/plugins/webapp'))bundleResponses.push({path:new URL(r.url()).pathname,status:r.status()});});
    await page.goto(`${url}/${teamName}/channels/${channelName}`);
    await page.getByText('View in Browser',{exact:true}).click({timeout:8000}).catch(()=>{});
    await page.waitForLoadState('networkidle',{timeout:8000}).catch(()=>{});
    const controls=await page.locator('button,[role=button],img[alt],a[aria-label]').evaluateAll(nodes=>nodes.filter(e=>e.getBoundingClientRect().width && e.getBoundingClientRect().height).map(e=>({tag:e.tagName,role:e.getAttribute('role'),id:e.id,label:e.getAttribute('aria-label'),alt:e.getAttribute('alt'),title:e.getAttribute('title'),text:(e.tagName==='BUTTON'?e.textContent:'')?.trim().slice(0,80)})).filter(x=>x.label||x.alt||x.title||x.text).slice(0,100));
    console.log(JSON.stringify({page_path:new URL(page.url()).pathname,title:await page.title(),bundleResponses,errors,controls},null,2));
    await context.close();
} finally {await browser.close();}
