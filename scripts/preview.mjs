// Local-only visual sandbox. This is NOT a Mattermost server or a multiplayer test.
import {createServer} from 'node:http';
import {readFileSync, readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {buildSync} from 'esbuild';
import {starterLayout} from './starter-layout.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const id = 'com.elevatorrobot.virtual-hq';
const api = `/plugins/${id}/api/office/team`;
const code = buildSync({entryPoints:[resolve(root,'webapp/src/world.ts')],bundle:true,write:false,format:'esm',platform:'node'}).outputFiles[0].text;
const {colliders, canWalk, direction, playerStepClear, SPEED} = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

export function startPreview(port = 8463) {
    const layout = starterLayout(4);
    const players = ['Alex','Morgan','Sam','Jules'].map((name, i) => ({
        user_id:`demo-${i}`, username:name.toLowerCase(), name, desk_id:i+1,
        ...layout.desks[i].seat, floor:'hq', direction:3, posture:'sitting',
        viewing:false, status:['online','away','dnd','offline'][i],
        avatar:{skin:i, hair:i, hair_color:i, shirt:i, style:i%3, accessory:i},
    }));
    const self = players[0], blocks = colliders(layout, 'hq'), streams = new Set();
    let sequence = 0, clientID = '', input = {dx:0, dy:0, at:0}, path = [], sitAtEnd = false;
    const snapshot = () => ({
        team_id:'team', self_id:self.user_id, admin:false, layout, players,
        sequence:++sequence, server_time:Date.now(), inactivity_seconds:300,
        features:{speech:true, reactions:true, calls:false}, accessories:[0,1,2,3], channels:{},
    });
    const event = (type, data) => {
        const message = `data: ${JSON.stringify({event:`custom_${id}_${type}`, data})}\n\n`;
        for (const stream of streams) if (!stream.write(message)) {
            streams.delete(stream); stream.end();
        }
    };
    const publish = () => event('state', snapshot());
    const home = () => layout.desks.find(d => d.id===self.desk_id).seat;
    const clearStep=(from,to)=>playerStepClear(players,self,from,to);
    function routeTo(x, y, sitting = false) {
        if (!canWalk(layout, blocks, x, y) || !clearStep({x,y},{x,y})) throw new Error('Choose an unoccupied floor tile.');
        if (Math.hypot(self.x-x,self.y-y)<0.02) {
            path=[]; input={dx:0,dy:0,at:0}; self.posture=sitting ? 'sitting' : 'standing'; publish(); return;
        }
        const start = [Math.floor(self.x), Math.floor(self.y)], goal = `${Math.floor(x)},${Math.floor(y)}`;
        const key = p => p.join(','), queue = [start], previous = new Map([[key(start), null]]);
        for (let n=0; n<queue.length && !previous.has(goal); n++) {
            const [cx,cy] = queue[n];
            for (const next of [[cx+1,cy],[cx-1,cy],[cx,cy+1],[cx,cy-1]]) {
                const point={x:next[0]+0.5,y:next[1]+0.5},from=n===0?self:{x:cx+0.5,y:cy+0.5};
                if (!previous.has(key(next)) && canWalk(layout, blocks, point.x, point.y) && clearStep(from,key(next)===goal?{x,y}:point)) {
                    previous.set(key(next), key(queue[n])); queue.push(next);
                }
            }
        }
        if (!previous.has(goal)) throw new Error('That destination is not reachable.');
        const points = [];
        for (let cursor=goal; cursor!==key(start); cursor=previous.get(cursor)) {
            const [cx,cy] = cursor.split(',').map(Number); points.push({x:cx+0.5,y:cy+0.5});
        }
        path = points.reverse();
        const last=path.at(-1);
        if (!last || Math.hypot(last.x-x,last.y-y)>0.001) path.push({x,y});
        sitAtEnd = sitting;
        input = {dx:0,dy:0,at:0}; self.posture = 'standing';
    }
    const files = new Map([
        ['/main.js','dist/webapp/main.js'],
        ['/react.js','node_modules/react/umd/react.development.js'],
        ['/react-dom.js','node_modules/react-dom/umd/react-dom.development.js'],
    ]);
    for (const name of readdirSync(resolve(root, 'assets'))) files.set(`/plugins/${id}/game-assets/${name}`, `assets/${name}`);
    for (const name of readdirSync(resolve(root, 'dist/webapp'))) files.set(`/plugins/${id}/game-assets/${name}`, `dist/webapp/${name}`);
    const manifest = JSON.parse(readFileSync(resolve(root, 'plugin.json')));
    const hostPage = readFileSync(resolve(root, 'tests/harness.html'), 'utf8')
        .replace('<title>Virtual HQ test host</title>', `<title>Virtual HQ ${manifest.version} · Local preview</title>`)
        .replace('<body>', `<body><style>
          body{margin:0;background:#203f46;font:14px system-ui;color:#eee8d7;padding:45px 18px}
          #ordinary{display:none}#open{padding:12px 20px;cursor:pointer}
          .preview-banner{position:fixed;inset:0 0 auto;z-index:2100;height:28px;background:#172e32;color:#e7dbc0;display:grid;place-items:center;font:12px system-ui}
          .erhq-overlay{top:28px!important}
        </style><div class="preview-banner">Local preview · v${manifest.version} · demo data only · nothing is saved to Mattermost</div>`)
        .replace('</body>', `<script>
          window.hostState.entities.teams.teams.team={id:'team',name:'preview',display_name:'Local preview'};
          document.querySelector('#open').textContent='Open local preview';
          const events=new EventSource('/preview/events');
          events.onmessage=({data})=>{const m=JSON.parse(data);window.ws[m.event]?.({data:m.data})};
          requestAnimationFrame(()=>requestAnimationFrame(()=>window.openOffice()));
        </script></body>`);
    const json = (res, status, value) => {
        res.writeHead(status, {'Content-Type':'application/json'}).end(JSON.stringify(value));
    };
    const server = createServer(async (req, res) => {
        const host = req.headers.host;
        if (!/^(localhost|127\.0\.0\.1):\d+$/.test(host || '') ||
            (req.headers.origin && req.headers.origin !== `http://${host}`)) {
            res.writeHead(403).end(); return;
        }
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'");
        const url = new URL(req.url, `http://${host}`);
        if (req.method==='GET' && url.pathname==='/') {
            res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'}).end(hostPage); return;
        }
        if (req.method==='GET' && url.pathname==='/preview/events') {
            res.writeHead(200, {'Content-Type':'text/event-stream', 'Connection':'keep-alive'});
            res.write(': local demo stream\n\n'); streams.add(res);
            req.on('close', () => streams.delete(res)); return;
        }
        if (req.method==='GET' && files.has(url.pathname)) {
            const file = files.get(url.pathname);
            res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : file.endsWith('.png') ? 'image/png' : file.endsWith('.svg') ? 'image/svg+xml' : 'application/json');
            res.end(readFileSync(resolve(root, file))); return;
        }
        if (req.method==='GET' && url.pathname===api) {json(res,200,snapshot()); return;}
        if (req.method==='GET' && url.pathname.startsWith('/api/v4/users/')) {
            const person = players.find(p => p.user_id===url.pathname.split('/').pop());
            json(res, person ? 200 : 404, person ? {first_name:person.name,position:'Demo teammate'} : {message:'Unknown demo user.'}); return;
        }
        if (req.method==='POST' && url.pathname==='/api/v4/channels/direct') {
            json(res,403,{message:'Native direct messages are not connected in the local preview.'}); return;
        }
        if (req.method!=='POST' || ![`${api}/join`,`${api}/input`,`${api}/action`,`${api}/avatar`].includes(url.pathname)) {
            json(res,404,{error:'This service only provides a local visual preview.'}); return;
        }
        try {
            let raw='';
            for await (const chunk of req) {
                raw+=chunk;
                if (raw.length>16384) throw new Error('Preview request is too large.');
            }
            let body;
            try {body=JSON.parse(raw);} catch {throw new Error('Expected a JSON request.');}
            if (!body || typeof body!=='object' || Array.isArray(body)) throw new Error('Expected a JSON object.');
            if (url.pathname.endsWith('/join')) {
                clientID=body.client_id; self.viewing=true; json(res,200,snapshot()); return;
            }
            if (url.pathname.endsWith('/avatar')) {
                const limits={skin:6,hair:4,hair_color:6,shirt:8,style:3,accessory:4};
                if (!Object.entries(limits).every(([k,max])=>Number.isInteger(body[k]) && body[k]>=0 && body[k]<max)) throw new Error('Invalid demo appearance.');
                self.avatar=body; publish(); json(res,200,self.avatar); return;
            }
            if (body.client_id!==clientID) {json(res,409,{error:'Another preview tab took control. Reopen this tab.'}); return;}
            if (url.pathname.endsWith('/input')) {
                if (![body.dx,body.dy].every(v=>Number.isFinite(v) && Math.abs(v)<=1)) throw new Error('Invalid direction.');
                input={dx:body.dx,dy:body.dy,at:Date.now()}; path=[];
                if (body.dx || body.dy) self.posture='standing';
            } else switch (body.kind) {
                case 'heartbeat': case 'activity': break;
                case 'leave': self.viewing=false; Object.assign(self,home(),{posture:'sitting'}); path=[]; input={dx:0,dy:0,at:0}; publish(); break;
                case 'walk': routeTo(body.x,body.y); break;
                case 'return': {const p=home(); routeTo(p.x,p.y,true); break;}
                case 'stand': self.posture='standing'; publish(); break;
                case 'sit': {
                    const target=body.target==='desk' ? {seat:home()} : layout.objects.find(o=>o.id===body.target && o.seat);
                    if (!target) throw new Error('Choose a seat.');
                    routeTo(target.seat.x,target.seat.y,true); break;
                }
                case 'floor': if (body.target!=='hq') throw new Error('Only one demo floor is available.'); break;
                case 'speech': case 'reaction': case 'wave': case 'coffee': case 'celebrate':
                    event('social',{team_id:'team',user_id:self.user_id,text:({wave:'👋',coffee:'☕',celebrate:'🎉'})[body.kind] || String(body.text || '').slice(0,120),kind:body.kind,expires_at:Date.now()+6000}); break;
                default: throw new Error('This action is not available in the preview.');
            }
            json(res,200,{ok:true});
        } catch (error) {json(res,400,{error:error.message});}
    });
    const tick = setInterval(() => {
        if (!self.viewing) return;
        let dx=0,dy=0,step=SPEED*0.1;
        if (Date.now()-input.at<450) ({dx,dy}=input);
        else if (path.length) {
            dx=path[0].x-self.x; dy=path[0].y-self.y;
            step=Math.min(step,Math.hypot(dx,dy));
        }
        const len=Math.hypot(dx,dy);
        if (!len) return;
        const x=self.x+dx/len*step, y=self.y+dy/len*step;
        const clearX=clearStep(self,{x,y:self.y});
        if (clearX && canWalk(layout,blocks,x,self.y)) self.x=x;
        const clearY=clearStep(self,{x:self.x,y});
        if (clearY && canWalk(layout,blocks,self.x,y)) self.y=y;
        if ((!clearX || !clearY) && path.length) {
            const goal=path.at(-1);
            try {routeTo(goal.x,goal.y,sitAtEnd);} catch { /* Wait for the obstruction to move. */ }
        }
        self.direction=direction(dx,dy); self.posture='standing';
        if (path.length && Math.hypot(self.x-path[0].x,self.y-path[0].y)<0.02) {
            path.shift(); if (!path.length && sitAtEnd) self.posture='sitting';
        }
        publish();
    },100);
    server.on('close',()=>{clearInterval(tick); for (const stream of streams) stream.end();});
    server.listen(port,'127.0.0.1',()=>console.log(`Virtual HQ ${manifest.version} local preview: http://127.0.0.1:${server.address().port} (synthetic data; no production connection)`));
    return server;
}

if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
    const port=Number(process.env.PREVIEW_PORT || 8463);
    if (!Number.isInteger(port) || port<1024 || port>65535) throw new Error('Choose a local port between 1024 and 65535.');
    startPreview(port).on('error',error=>{console.error(`Preview could not start (${error.code}).`);process.exitCode=1;});
}
