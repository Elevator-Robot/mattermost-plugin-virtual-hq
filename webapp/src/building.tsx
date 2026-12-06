import React,{useEffect,useState} from 'react';
import type {BuildingConfig,RoomDefinition,Snapshot} from './types';
import {request} from './api';
import {placement} from './building-model';

export function BuildingMode({data,saved,report,exit}: {data:Snapshot;saved(s:Snapshot):void;report(s:string):void;exit():void}) {
    const state=data.layout.building!;
    const [catalog,setCatalog]=useState<Record<string,RoomDefinition>>({});
    const [floor,setFloor]=useState(state.floors[0]?.id || '');
    const [kind,setKind]=useState('individual'),[mirrored,setMirrored]=useState(false);
    const [slot,setSlot]=useState<{bay:number;side:string}>();
    const [name,setName]=useState(''),[busy,setBusy]=useState(false);
    const [config,setConfig]=useState<BuildingConfig>(state.config);
    useEffect(()=>{
        const controller=new AbortController();
        request<{catalog:Record<string,RoomDefinition>}>(`/api/office/${data.team_id}/building`,undefined,'GET',controller.signal)
            .then(r=>setCatalog(r.catalog)).catch(e=>{if(!controller.signal.aborted)report(e.message);});
        return ()=>controller.abort();
    },[data.team_id]);
    useEffect(()=>{if(!state.floors.some(f=>f.id===floor))setFloor(state.floors[0]?.id || '');},[state.revision,floor]);
    const selected=slot && state.tiles.find(t=>t.floor===floor && t.bay===slot.bay && t.side===slot.side);
    useEffect(()=>setName(selected?.name || ''),[selected?.id,selected?.name]);
    const used=selected?.desk_ids.some(id=>Object.values(state.assignments).includes(id));
    const occupied=selected && data.players.some(p=>p.floor===floor && p.x>=selected.x && p.x<selected.x+(catalog[selected.type]?.width || 14) && p.y>=selected.y && p.y<selected.y+(catalog[selected.type]?.height || 10));
    const reason=slot?placement(state,catalog,floor,slot.bay,slot.side,kind):'Choose a hallway connection in the blueprint.';
    const current=state.floors.find(f=>f.id===floor);
    async function run(command:Record<string,unknown>) {
        setBusy(true);
        try {
            const next=await request<Snapshot>(`/api/office/${data.team_id}/building`,{revision:state.revision,...command});
            saved(next);report('Building saved and synchronized.');
        } catch(e) {
            report((e as Error).message);
            try {saved(await request<Snapshot>(`/api/office/${data.team_id}`));} catch {}
        } finally {setBusy(false);}
    }
    return <div className="erhq-building">
        <span className="erhq-eyebrow">BUILDING MODE · REVISION {state.revision}</span>
        <h3>A little room to grow</h3>
        <p className="erhq-note">Choose a room, then a connection. Green previews fit; red previews explain why not. Automatic expansion preserves your manual rooms.</p>
        <button onClick={exit}>Exit building mode</button>
        <label>Blueprint floor<select value={floor} onChange={e=>{setFloor(e.target.value);setSlot(undefined);}}>
            {state.floors.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}
        </select></label>
        <div className="erhq-catalog" aria-label="Room catalog">
            {Object.values(catalog).filter(d=>d.id!=='hallway' && d.id!=='reception').sort((a,b)=>a.name.localeCompare(b.name)).map(d=>
                <button key={d.id} aria-pressed={kind===d.id} onClick={()=>setKind(d.id)}>
                    <strong>{d.name}</strong><small>{d.capacity?`${d.capacity} workstations`:'Shared space'}</small>
                </button>)}
        </div>
        <label className="erhq-check"><input type="checkbox" checked={mirrored} disabled={!catalog[kind]?.mirror} onChange={e=>setMirrored(e.target.checked)}/>Mirror furniture</label>
        <div className="erhq-blueprint" aria-label="Floor blueprint">
            <div className="erhq-foundation">RECEPTION · ELEVATOR<br/><small>Permanent foundation</small></div>
            {Array.from({length:current?.bays || 0},(_,bay)=><div className="erhq-bay" key={bay}>
                {(['left','hall','right'] as const).map(side=>{
                    if(side==='hall') return <span className="erhq-hall" key={side} aria-label={`Hallway ${bay+1}`}>│</span>;
                    const tile=state.tiles.find(t=>t.floor===floor && t.bay===bay && t.side===side);
                    const preview=slot?.bay===bay && slot.side===side;
                    const invalid=!!placement(state,catalog,floor,bay,side,kind);
                    return <button key={side} className={preview?invalid?'invalid':'valid':''} aria-pressed={preview}
                        aria-label={`${side} connection ${bay+1}${tile?`: ${tile.name}`:': empty'}`}
                        onClick={()=>{setSlot({bay,side});setName(tile?.name || '');}}>
                        {tile?<><strong>{tile.name}</strong><small>{tile.protected?'Shared facility':tile.manual?'Manual':'Generated'} · {tile.desk_ids.length} desks</small></>:preview?<><strong>{catalog[kind]?.name}</strong><small>Placement preview</small></>:<span>＋ Attach room</span>}
                    </button>;
                })}
            </div>)}
            <div className="erhq-expansion">↓ EXPANSION POINT</div>
        </div>
        <p role="status" className={reason?'erhq-placement-invalid':'erhq-placement-valid'}>{selected?`Selected: ${selected.name}${used?' · assigned workstations':''}`:reason || 'Valid placement · connected and within capacity.'}</p>
        {!selected && <button className="erhq-primary" disabled={busy || !!reason} onClick={()=>void run({kind:'attach',floor,bay:slot!.bay,side:slot!.side,type:kind,mirrored})}>Place room</button>}
        {selected && <div className="erhq-section">
            <label>Room name<input maxLength={60} value={name} onChange={e=>setName(e.target.value)}/></label>
            <button disabled={busy || !name.trim()} onClick={()=>void run({kind:'rename',id:selected.id,name:name.trim()})}>Rename room</button>
            <button disabled={busy || used || occupied || selected.protected} onClick={()=>void run({kind:'replace',id:selected.id,type:kind,mirrored})}>Replace with {catalog[kind]?.name}</button>
            <button disabled={busy || used || occupied || selected.protected} onClick={()=>{if(window.confirm('Remove this empty room?'))void run({kind:'remove',id:selected.id});}}>Remove room</button>
            {(used || occupied) && <p className="erhq-note">Reassign workstations and move characters out before removing or replacing a room.</p>}
        </div>}
        <button disabled={busy || !current || current.bays>=state.config.hallway_bays} onClick={()=>void run({kind:'extend',floor})}>Extend hallway</button>
        <button disabled={busy} onClick={()=>void run({kind:'floor'})}>Add floor</button>
        <form onSubmit={e=>{e.preventDefault();const input=new FormData(e.currentTarget).get('floor_name');if(input)void run({kind:'rename',id:floor,name:input});}}>
            <label>Floor name<input key={floor+current?.name} name="floor_name" maxLength={60} defaultValue={current?.name}/></label>
            <button disabled={busy}>Rename floor</button>
        </form>
        <form className="erhq-section" onSubmit={e=>{
            e.preventDefault();const form=new FormData(e.currentTarget);void run({kind:'assign',user_id:form.get('employee'),desk_id:Number(form.get('desk'))});
        }}>
            <label>Employee workstation<select name="employee">{data.players.map(p=><option key={p.user_id} value={p.user_id}>{p.name}</option>)}</select></label>
            <label>Assign to desk<select name="desk">{data.layout.desks.map(d=><option key={d.id} value={d.id}>{d.floor} · desk {d.id}</option>)}</select></label>
            <button disabled={busy}>Assign or swap workstation</button>
        </form>
        <details><summary>Automatic expansion rules</summary>
            <label>Workstations per floor<input type="number" min={1} max={128} value={config.floor_capacity} onChange={e=>setConfig({...config,floor_capacity:+e.target.value})}/></label>
            <label>Maximum hallway bays<input type="number" min={2} max={12} value={config.hallway_bays} onChange={e=>setConfig({...config,hallway_bays:+e.target.value})}/></label>
            <label>Automatic room<select value={config.office_type} onChange={e=>setConfig({...config,office_type:e.target.value})}>{Object.values(catalog).filter(d=>d.capacity>0).map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
            <button disabled={busy} onClick={()=>void run({kind:'policy',config})}>Save expansion rules</button>
        </details>
    </div>;
}
