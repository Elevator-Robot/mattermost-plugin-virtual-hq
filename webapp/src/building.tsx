import React,{useEffect,useRef,useState} from 'react';
import type {BuildingConfig,BuildingTile,RoomDefinition,Snapshot} from './types';
import {request} from './api';
import {blockBounds,blockPlacement,draftBounds,type Draft} from './building-model';

export function BuildingMode({data,saved,report,exit}: {data:Snapshot;saved(s:Snapshot):void;report(s:string):void;exit():void}) {
    const state=data.layout.building!;
    const [catalog,setCatalog]=useState<Record<string,RoomDefinition>>({});
    const [floor,setFloor]=useState(state.floors[0]?.id || '');
    const [kind,setKind]=useState('individual'),[selectedID,setSelectedID]=useState<string>();
    const [draft,setDraft]=useState<Draft>(),[name,setName]=useState(''),[busy,setBusy]=useState(false);
    const [config,setConfig]=useState<BuildingConfig>(state.config);
    const svg=useRef<SVGSVGElement>(null),latest=useRef<Draft>();
    const paletteDrag=useRef<Draft>();
    const drag=useRef<{mode:'move'|'resize';startX:number;startY:number;offsetY:number;original:Draft;moved:boolean}>();
    latest.current=draft;
    useEffect(()=>{
        const controller=new AbortController();
        request<{catalog:Record<string,RoomDefinition>}>(`/api/office/${data.team_id}/building`,undefined,'GET',controller.signal)
            .then(r=>setCatalog(r.catalog)).catch(e=>{if(!controller.signal.aborted)report(e.message);});
        return ()=>controller.abort();
    },[data.team_id]);
    useEffect(()=>{
        if(!state.floors.some(f=>f.id===floor))setFloor(state.floors[0]?.id || '');
        drag.current=undefined;setDraft(undefined);
    },[state.revision]);
    const selected=state.tiles.find(t=>t.id===selectedID&&t.floor===floor);
    const current=state.floors.find(f=>f.id===floor);
    const height=8+(current?.bays||1)*9;
    const reason=draft?blockPlacement(state,catalog,floor,draft):undefined;
    const bounds=draft&&draftBounds(draft,catalog);
    const used=selected?.desk_ids.some(id=>Object.values(state.assignments).includes(id));
    const tiles=state.tiles.filter(t=>t.floor===floor);
    const makeDraft=(type=kind):Draft=>({type,side:'left',y:7,desk_count:catalog[type]?.capacity||0,width:0,height:0,rotation:0,mirrored:false});
    const tileDraft=(tile:BuildingTile):Draft=>{
        const b=blockBounds(tile,catalog);
        return {id:tile.id,type:tile.type,side:tile.side,y:b.y,desk_count:tile.desk_ids.length,
            width:b.w,height:b.h,rotation:tile.rotation,mirrored:tile.mirrored};
    };
    function select(tile:BuildingTile) {
        setSelectedID(tile.id);setName(tile.name);setDraft(tileDraft(tile));
    }
    async function run(command:Record<string,unknown>) {
        if(busy)return;
        setBusy(true);
        try {
            const next=await request<Snapshot>(`/api/office/${data.team_id}/building`,{revision:state.revision,...command});
            saved(next);setDraft(undefined);report('Building saved and synchronized.');
        } catch(e) {
            report((e as Error).message);
            try {saved(await request<Snapshot>(`/api/office/${data.team_id}`));} catch {}
        } finally {setBusy(false);}
    }
    const commit=(d:Draft)=>{
        const error=blockPlacement(state,catalog,floor,d);
        if(error){report(error);return;}
        void run({...d,kind:d.id?'transform':'place',floor});
    };
    function point(clientX:number,clientY:number) {
        const node=svg.current!,matrix=node.getScreenCTM();
        if(!matrix)return {x:0,y:0};
        const p=node.createSVGPoint();p.x=clientX;p.y=clientY;
        return p.matrixTransform(matrix.inverse());
    }
    function change(patch:Partial<Draft>) {setDraft(d=>({... (d||makeDraft()),...patch}));}
    function rotate() {
        const d=latest.current||makeDraft();
        const b=draftBounds(d,catalog);
        setDraft({...d,rotation:(d.rotation+90)%360,width:b.h,height:b.w});
    }
    function begin(event:React.PointerEvent,tile:BuildingTile,mode:'move'|'resize') {
        event.stopPropagation();
        const d=latest.current?.id===tile.id?latest.current:tileDraft(tile);
        setSelectedID(tile.id);setName(tile.name);setDraft(d);latest.current=d;
        if(busy)return;
        const p=point(event.clientX,event.clientY);
        drag.current={mode,startX:event.clientX,startY:event.clientY,offsetY:p.y-d.y,original:d,moved:false};
        svg.current?.setPointerCapture(event.pointerId);
        svg.current?.focus();
    }
    function pointerMove(event:React.PointerEvent) {
        const moving=drag.current;if(!moving||busy)return;
        if(Math.hypot(event.clientX-moving.startX,event.clientY-moving.startY)<4&&!moving.moved)return;
        moving.moved=true;
        const p=point(event.clientX,event.clientY),d=moving.original;
        const next=moving.mode==='move'
            ?{...d,side:p.x<16?'left':'right',y:Math.round(p.y-moving.offsetY)}
            :{...d,width:Math.max(1,Math.round(d.side==='left'?14-p.x:p.x-18)),height:Math.max(1,Math.round(p.y-d.y))};
        latest.current=next;setDraft(next);
    }
    function endDrag(cancel=false) {
        const moving=drag.current;drag.current=undefined;
        if(cancel){setDraft(moving?.original);return;}
        if(moving?.moved&&latest.current)commit(latest.current);
    }
    const label=(tile:BuildingTile)=>`Room block: ${tile.name} (${tile.id})`;
    return <div className="erhq-building">
        <span className="erhq-eyebrow">BUILDING MODE · REVISION {state.revision}</span>
        <h3>A little room to grow</h3>
        <p className="erhq-note">Each room is one block. Drag a catalog room or select and drag an existing room. Green means it fits; red means blocked. Drop to save. Tap a room, then use the controls on touch devices.</p>
        <button onClick={exit}>Exit building mode</button>
        <label>Blueprint floor<select value={floor} onChange={e=>{setFloor(e.target.value);setSelectedID(undefined);setDraft(undefined);}}>
            {state.floors.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}
        </select></label>
        <div className="erhq-block-workspace"><div className="erhq-block-palette">
        <div className="erhq-catalog" aria-label="Room catalog">
            {Object.values(catalog).filter(d=>d.id!=='hallway'&&d.id!=='reception').sort((a,b)=>a.name.localeCompare(b.name)).map(d=>
                <button key={d.id} draggable={!busy} disabled={busy} aria-pressed={kind===d.id&&!selected}
                    onClick={()=>{setKind(d.id);setSelectedID(undefined);setDraft(makeDraft(d.id));}}
                    onDragStart={e=>{
                        e.dataTransfer.setData('application/x-erhq-room',d.id);e.dataTransfer.effectAllowed='copy';
                        const current=latest.current;
                        const next=current?.type===d.id&&!current.id?current:makeDraft(d.id);
                        paletteDrag.current=next;
                        setKind(d.id);setSelectedID(undefined);latest.current=next;setDraft(next);
                    }} onDragEnd={()=>{paletteDrag.current=undefined;}}>
                    <strong>{d.name}</strong><small>{d.capacity?`${d.capacity} workstations`:'Shared space'}</small>
                </button>)}
        </div>
        <div className="erhq-block-controls">
            <label>Desks in office<input aria-label="Desks in office" type="number" min={1} max={24}
                disabled={busy||!catalog[draft?.type||kind]?.capacity}
                value={draft?.desk_count??catalog[kind]?.capacity??1}
                onChange={e=>change({desk_count:+e.target.value,width:0,height:0})}/></label>
            <button disabled={busy} onClick={rotate}>Rotate room ↻ <kbd>R</kbd></button>
            <label>Room width<input type="number" min={7} max={14} disabled={busy}
                value={bounds?.w||''} onChange={e=>change({width:+e.target.value})}/></label>
            <label>Room length<input type="number" min={7} max={35} disabled={busy}
                value={bounds?.h||''} onChange={e=>change({height:+e.target.value})}/></label>
            <button disabled={busy} onClick={()=>change({width:0,height:0})}>Fit to contents</button>
            <label className="erhq-check"><input type="checkbox" checked={draft?.mirrored||false} disabled={busy||!catalog[draft?.type||kind]?.mirror}
                onChange={e=>change({mirrored:e.target.checked})}/>Mirror furniture</label>
        </div>
        <p className="erhq-note">Grid = one floor tile. Rotation changes the room footprint; contents reflow upright at their original scale. Drag the corner handle to resize. R rotates, arrows move, Enter applies, Escape cancels. Doorways always face the hallway. Reception is fixed; required facilities can move but cannot be removed.</p>
        </div><div className="erhq-block-board">
        <div className="erhq-block-legend"><span>■ Selected</span><span>■ Fits</span><span>▧ Blocked</span><span>▨ Required</span></div>
        <div className="erhq-block-scroll">
            <svg ref={svg} className="erhq-block-grid" viewBox={`0 0 32 ${height}`} style={{height:'auto',aspectRatio:`32 / ${height}`}}
                role="group" aria-label="Room block grid" tabIndex={0}
                onPointerMove={pointerMove} onPointerUp={()=>endDrag()} onPointerCancel={()=>endDrag(true)}
                onLostPointerCapture={()=>{if(drag.current)endDrag(true);}}
                onPointerDown={e=>{
                    if(busy||!draft||draft.id)return;
                    const p=point(e.clientX,e.clientY);
                    setDraft({...draft,side:p.x<16?'left':'right',y:Math.round(p.y)});
                    e.currentTarget.focus();
                }}
                onKeyDown={e=>{
                    if(e.ctrlKey||e.altKey||e.metaKey)return;
                    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();drag.current=undefined;setDraft(undefined);setSelectedID(undefined);}
                    else if(e.key.toLowerCase()==='r'){e.preventDefault();e.stopPropagation();rotate();}
                    else if(e.key==='Enter'&&draft){e.preventDefault();e.stopPropagation();commit(draft);}
                    else if(draft&&e.key.startsWith('Arrow')){
                        e.preventDefault();e.stopPropagation();
                        change(e.key==='ArrowLeft'?{side:'left'}:e.key==='ArrowRight'?{side:'right'}:{y:draft.y+(e.key==='ArrowUp'?-1:1)});
                    }
                }}
                onDragOver={e=>{
                    if(busy||!e.dataTransfer.types.includes('application/x-erhq-room'))return;
                    e.preventDefault();e.dataTransfer.dropEffect='copy';
                    const p=point(e.clientX,e.clientY),d=paletteDrag.current||latest.current||makeDraft();
                    const next={...d,id:undefined,side:p.x<16?'left':'right',y:Math.round(p.y)};
                    latest.current=next;setDraft(next);
                }}
                onDrop={e=>{
                    e.preventDefault();
                    const type=e.dataTransfer.getData('application/x-erhq-room');
                    if(!catalog[type]||busy)return;
                    const p=point(e.clientX,e.clientY),d=paletteDrag.current||latest.current||makeDraft(type);
                    commit({...d,type,id:undefined,side:p.x<16?'left':'right',y:Math.round(p.y)});
                }}>
                <defs>
                    <pattern id="erhq-cell-grid" width="1" height="1" patternUnits="userSpaceOnUse"><path d="M 1 0 L 0 0 0 1" fill="none" stroke="#688779" strokeWidth=".035"/></pattern>
                    <pattern id="erhq-blocked" width=".8" height=".8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width=".8" height=".8" fill="#7e3c39"/><path d="M 0 0 L 0 .8" stroke="#ffb1a3" strokeWidth=".2"/></pattern>
                </defs>
                <rect width={32} height={height} fill="#193638"/>
                <rect x={13} y={7} width={6} height={height-8} fill="#7e7761"/>
                <rect x={10} y={0.2} width={12} height={7.6} rx=".3" fill="#556e68" stroke="#b9c4a2" strokeWidth=".15"/>
                <text x={16} y={3.5} className="erhq-grid-text">RECEPTION</text><text x={16} y={5} className="erhq-grid-text">ELEVATOR · LOCKED</text>
                <rect width={32} height={height} fill="url(#erhq-cell-grid)" pointerEvents="none"/>
                {tiles.map(tile=>{
                    const b=blockBounds(tile,catalog),active=tile.id===selectedID;
                    return <g key={tile.id} role="button" tabIndex={0} aria-label={label(tile)} aria-pressed={active}
                        className={`erhq-room-block${active?' selected':''}${tile.protected?' protected':''}`}
                        onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();if(e.key==='Enter'&&draft?.id===tile.id)commit(draft);else select(tile);}}}
                        onPointerDown={e=>begin(e,tile,'move')}>
                        <rect x={b.x+.12} y={b.y+.12} width={b.w-.24} height={b.h-.24} rx=".25"/>
                        <text x={b.x+b.w/2} y={b.y+b.h/2-1} className="erhq-grid-text">{tile.name}</text>
                        <text x={b.x+b.w/2} y={b.y+b.h/2+.5} className="erhq-grid-text">{tile.desk_ids.length?`${tile.desk_ids.length} desks · `:''}{b.w} × {b.h}</text>
                        {tile.protected&&<text x={b.x+b.w/2} y={b.y+b.h/2+2} className="erhq-grid-text">REQUIRED</text>}
                        <path d={`M ${tile.side==='left'?13.7:18.3} ${b.y+Math.floor(b.h/2)-1} v 3`} stroke="#f3dda9" strokeWidth=".35"/>
                    </g>;
                })}
                {bounds&&draft&&<g pointerEvents="none" className="erhq-room-ghost" data-valid={!reason}>
                    <rect x={bounds.x+.08} y={bounds.y+.08} width={Math.max(.5,bounds.w-.16)} height={Math.max(.5,bounds.h-.16)}
                        fill={reason?'url(#erhq-blocked)':'#356d54'} fillOpacity=".8" stroke={reason?'#ffad9a':'#a0edb6'} strokeWidth=".2" strokeDasharray=".4 .2"/>
                    <text x={bounds.x+bounds.w/2} y={bounds.y+bounds.h/2} className="erhq-grid-text">{reason?'BLOCKED':'FITS'} · {draft.rotation}°</text>
                </g>}
                {selected&&bounds&&<rect role="button" aria-label="Resize selected room" tabIndex={0} className="erhq-resize-handle"
                    x={(draft?.side==='left'?bounds.x:bounds.x+bounds.w)-.6} y={bounds.y+bounds.h-.6} width={1.2} height={1.2}
                    onPointerDown={e=>begin(e,selected,'resize')}/>}
            </svg>
        </div>
        <p role="status" className={reason?'erhq-placement-invalid':'erhq-placement-valid'}>
            {draft?(reason||'Valid placement · connected and within capacity.'):'Select a room block or choose a room from the catalog.'}
        </p>
        {draft&&<button className="erhq-primary" disabled={busy||!!reason}
            onClick={()=>commit(draft)}>{draft.id?'Apply room changes':'Place room'}</button>}
        {draft&&<button disabled={busy} onClick={()=>{setDraft(undefined);setSelectedID(undefined);}}>Cancel changes</button>}
        </div></div>
        <details><summary>Connection shortcuts · keyboard placement</summary>
            {Array.from({length:current?.bays||0},(_,bay)=>(['left','right'] as const).map(side=>{
                const tile=tiles.find(t=>{const b=blockBounds(t,catalog);return t.side===side&&7+bay*9>=b.y&&7+bay*9<b.y+b.h-1;});
                return <button key={`${bay}-${side}`} onClick={()=>tile?select(tile):(setSelectedID(undefined),setDraft({...makeDraft(),side,y:7+bay*9}))}
                    aria-label={`${side} connection ${bay+1}${tile?`: ${tile.name}`:': empty'}`}>{side} {bay+1} · {tile?.name||'empty'}</button>;
            }))}
        </details>
        {selected&&<div className="erhq-section">
            <label>Room name<input maxLength={60} value={name} onChange={e=>setName(e.target.value)}/></label>
            <button disabled={busy||!name.trim()} onClick={()=>void run({kind:'rename',id:selected.id,name:name.trim()})}>Rename room</button>
            <label>Replace empty room with<select value={kind} disabled={busy||used||selected.protected} onChange={e=>setKind(e.target.value)}>
                {Object.values(catalog).filter(d=>!['hallway','reception'].includes(d.id)).map(d=><option key={d.id} value={d.id}>{d.name}</option>)}
            </select></label>
            <button disabled={busy||used||selected.protected} onClick={()=>void run({kind:'replace',id:selected.id,type:kind,mirrored:draft?.mirrored||false})}>Replace room</button>
            <button disabled={busy||used||selected.protected} onClick={()=>{if(window.confirm('Remove this empty room?'))void run({kind:'remove',id:selected.id});}}>Remove room</button>
            {used&&<p className="erhq-note">Assigned desk IDs are retained when a room moves or grows. Reassign occupied desks before reducing the count or removing the room. Characters affected by a layout change return safely to their desks.</p>}
        </div>}
        <button disabled={busy} onClick={()=>{if(window.confirm('Pack rooms on this floor to remove unused gaps? Assigned desks and room links are retained; affected characters return to their desks.'))void run({kind:'compact',floor});}}>Pack rooms without gaps</button>
        <button disabled={busy||!current||current.bays>=state.config.hallway_bays} onClick={()=>void run({kind:'extend',floor})}>Extend hallway</button>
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
