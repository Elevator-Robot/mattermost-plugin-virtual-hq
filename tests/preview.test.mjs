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
