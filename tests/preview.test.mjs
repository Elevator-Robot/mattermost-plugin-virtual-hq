import {after, before, test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {startPreview} from '../scripts/preview.mjs';

let server, origin;
const path='/plugins/com.elevatorrobot.virtual-hq/api/office/team';
before(async()=>{
    server=startPreview(0);
    await new Promise(resolve=>server.once('listening',resolve));
    origin=`http://127.0.0.1:${server.address().port}`;
});
after(async()=>{
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
});
const post=(suffix,body)=>fetch(origin+path+suffix,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});

test('preview is loopback-only, clearly marked, and uses synthetic data',async()=>{
    assert.equal(server.address().address,'127.0.0.1');
    const page=await fetch(origin);
    assert.match(await page.text(),/demo data only/);
    assert.match(page.headers.get('content-security-policy'),/connect-src 'self'/);
    const snapshot=await (await post('/join',{client_id:'test-client'})).json();
    assert.equal(snapshot.self_id,'demo-0');
    assert.equal(snapshot.players.length,4);
    assert.equal(snapshot.layout.desks.length,4);
    assert.deepEqual([snapshot.layout.width,snapshot.layout.height],[28,24]);
    assert.ok(snapshot.layout.rooms.some(r=>r.style==='carpet'));
    assert.ok(snapshot.players.every(p=>p.user_id.startsWith('demo-')));
    assert.equal(snapshot.features.calls,false);
    assert.deepEqual(snapshot.channels,{});
    assert.equal((await fetch(origin+'/missing')).status,404);
});

test('preview rejects foreign origins, DNS rebinding, native DMs, and invalid input',async()=>{
    assert.equal((await fetch(origin,{headers:{Origin:'https://other.example'}})).status,403);
    const rebound=await new Promise((resolve,reject)=>{
        http.get(origin,{headers:{Host:'other.example'}},response=>{response.resume();resolve(response.statusCode);}).on('error',reject);
    });
    assert.equal(rebound,403);
    assert.equal((await fetch(origin+'/api/v4/channels/direct',{method:'POST'})).status,403);
    assert.equal((await post('/input',{client_id:'test-client',dx:99,dy:0})).status,400);
    assert.equal((await post('/action',{client_id:'test-client',kind:'walk',x:0,y:0})).status,400);
});

test('demo customization is in memory and desk return retains the home position',async()=>{
    const before=await (await fetch(origin+path)).json();
    const avatar={...before.players[0].avatar,shirt:5};
    assert.equal((await post('/avatar',avatar)).status,200);
    const changed=await (await fetch(origin+path)).json();
    assert.equal(changed.players[0].avatar.shirt,5);
    assert.equal((await post('/action',{client_id:'test-client',kind:'return'})).status,200);
    const returned=await (await fetch(origin+path)).json();
    assert.equal(returned.players[0].posture,'sitting');
    const desk=returned.layout.desks.find(d=>d.id===returned.players[0].desk_id);
    assert.equal(returned.players[0].x,desk.seat.x);
    assert.equal(returned.players[0].y,desk.seat.y);
});

test('preview completes a multi-cell return path instead of stalling on a duplicate goal',async()=>{
    const client='path-test-client';
    const start=await(await post('/join',{client_id:client})).json();
    const home=start.layout.desks.find(d=>d.id===start.players[0].desk_id).seat;
    const wait=async predicate=>{
        const deadline=Date.now()+5000;
        while(Date.now()<deadline) {
            const state=await(await fetch(origin+path)).json();
            if(predicate(state.players[0])) return;
            await new Promise(resolve=>setTimeout(resolve,50));
        }
        assert.fail('Demo movement did not finish.');
    };
    assert.equal((await post('/action',{client_id:client,kind:'walk',x:home.x+2,y:home.y})).status,200);
    await wait(p=>Math.abs(p.x-home.x-2)<0.02);
    assert.equal((await post('/action',{client_id:client,kind:'return'})).status,200);
    await wait(p=>p.posture==='sitting' && Math.hypot(p.x-home.x,p.y-home.y)<0.02);
});

test('preview rejects occupied destinations and keyboard movement cannot enter a seated teammate',async()=>{
    const client='collision-test-client',state=await(await post('/join',{client_id:client})).json();
    const other=state.players[1];
    assert.equal((await post('/action',{client_id:client,kind:'walk',x:other.x,y:other.y})).status,400);
    assert.equal((await post('/action',{client_id:client,kind:'walk',x:other.x,y:other.y+0.9})).status,200);
    const deadline=Date.now()+7000;
    let arrived=false;
    while(Date.now()<deadline) {
        const s=await(await fetch(origin+path)).json(),p=s.players[0];
        assert.ok(Math.hypot(p.x-other.x,p.y-other.y)>=0.56-1e-8);
        if(Math.hypot(p.x-other.x,p.y-other.y-0.9)<0.02) {arrived=true;break;}
        await new Promise(resolve=>setTimeout(resolve,50));
    }
    assert.ok(arrived,'could not approach the seated teammate');
    for(let i=0;i<8;i++) {
        assert.equal((await post('/input',{client_id:client,dx:0,dy:-1})).status,200);
        await new Promise(resolve=>setTimeout(resolve,100));
        const s=await(await fetch(origin+path)).json(),p=s.players[0];
        assert.ok(p.y>other.y && Math.hypot(p.x-other.x,p.y-other.y)>=0.56-1e-8);
    }
    await post('/input',{client_id:client,dx:0,dy:0});
});
