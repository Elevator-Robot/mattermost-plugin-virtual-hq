import React,{useEffect,useRef} from 'react';
import {asset} from './api';
import {interiorCatalog} from './furnishing-model';
import type {FurnishingSelection,FurnishingTool,GameAPI,Snapshot} from './types';

let art:Promise<{image:HTMLImageElement;frames:Record<string,{frame:{x:number;y:number;w:number;h:number}}>}>|undefined;
function loadArt(){
    return art||=Promise.all([
        fetch(asset('office.json'),{credentials:'same-origin'}).then(r=>{if(!r.ok)throw new Error('Artwork unavailable');return r.json();}),
        new Promise<HTMLImageElement>((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=reject;im.src=asset('office.png');}),
    ]).then(([atlas,image])=>({image,frames:atlas.frames}));
}
function Art({frame,tile=false}:{frame:string;tile?:boolean}){
    const canvas=useRef<HTMLCanvasElement>(null);
    useEffect(()=>{
        let cancelled=false;
        loadArt().then(({image,frames})=>{
            if(cancelled||!canvas.current)return;
            const c=canvas.current,ctx=c.getContext('2d')!,f=frames[frame]?.frame;if(!f)return;
            ctx.clearRect(0,0,c.width,c.height);ctx.imageSmoothingEnabled=false;
            if(tile){for(let y=0;y<c.height;y+=32)for(let x=0;x<c.width;x+=32)ctx.drawImage(image,f.x,f.y,f.w,f.h,x,y,32,32);}
            else {const scale=Math.min((c.width-8)/f.w,(c.height-4)/f.h);ctx.drawImage(image,f.x,f.y,f.w,f.h,(c.width-f.w*scale)/2,(c.height-f.h*scale)/2,f.w*scale,f.h*scale);}
        }).catch(()=>{art=undefined;});
        return ()=>{cancelled=true;};
    },[frame,tile]);
    return <canvas width={64} height={40} ref={canvas} aria-hidden="true"/>;
}
export const EMPTY_FURNISHING:FurnishingSelection={valid:true,pending:false,message:'Drag furniture as a whole unit. Desktop items and the chair stay with the desk.'};
export function FurnishingStudio({data,tool,selection,busy,error,change,game,done,focus}:{
    data:Snapshot;tool:FurnishingTool;selection:FurnishingSelection;busy:boolean;error:string;
    change(t:FurnishingTool):void;game:GameAPI|undefined;done():void;focus():void;
}){
    const floor=data.players.find(p=>p.user_id===data.self_id)?.floor||data.layout.floors[0].id;
    const group=data.layout.furniture?.find(g=>g.id===selection.id);
    const room=data.layout.rooms.find(r=>r.id===selection.room_id);
    const choose=(t:FurnishingTool)=>change(t);
    return <section className="erhq-furnishing-studio" aria-label="In-world furnishing studio" aria-busy={busy}>
        <header><div><span className="erhq-eyebrow">MAKE IT YOURS</span><strong>{room?.name||'Furnish & decorate'}</strong></div><button disabled={busy} onClick={done}>Done furnishing</button></header>
        <div className="erhq-studio-tabs" role="group" aria-label="Design tools">
            {([{tool:'move',label:'↔ Move furniture'},{tool:'add',label:'＋ Add furniture'},{tool:'floor',label:'▧ Floors'},{tool:'wall',label:'▤ Walls'}] as const).map(t=>
                <button key={t.tool} aria-pressed={tool.tool===t.tool} disabled={busy} onClick={()=>choose({tool:t.tool,item:interiorCatalog.furniture[0].id,material:t.tool==='wall'?'sage':'oak'})}>{t.label}</button>)}
        </div>
        {(tool.tool==='floor'||tool.tool==='wall')&&<div className="erhq-finish-cards" role="group" aria-label={tool.tool==='floor'?'Floor materials':'Wall materials'}>
            {(tool.tool==='floor'?interiorCatalog.floors:interiorCatalog.walls).map(m=><button key={m.id} disabled={busy} aria-pressed={tool.material===m.id} aria-label={m.name}
                onClick={()=>choose({...tool,material:m.id})}><Art tile frame={tool.tool==='floor'?m.id:m.id==='sage'?'wall_255':`wall_${m.id}_255`}/><span>{m.name}</span></button>)}
        </div>}
        {tool.tool==='add'&&<div className="erhq-furniture-cards" role="group" aria-label="Furniture catalog">
            {interiorCatalog.furniture.map(f=><button key={f.id} disabled={busy} draggable={!busy} aria-pressed={tool.item===f.id} aria-label={`Add ${f.name}`}
                onClick={()=>{choose({tool:'add',item:f.id});focus();}}
                onDragStart={e=>{choose({tool:'add',item:f.id});e.dataTransfer.setData('application/x-erhq-furniture',f.id);e.dataTransfer.effectAllowed='copy';}}>
                <Art frame={f.id}/><span>{f.name}</span>
            </button>)}
        </div>}
        {tool.tool==='move'&&<details className="erhq-studio-selection"><summary>{group?.label||'Select furniture on the floor'} · click it in the office or choose here</summary>
            <div>{(data.layout.furniture||[]).filter(g=>g.floor===floor).map(g=><button key={g.id} disabled={busy} aria-pressed={selection.id===g.id}
                aria-label={`Select ${g.label} (${g.id})`} onClick={()=>{game?.furnishingAction('select',g.id);focus();}}><Art frame={g.kind==='meeting_set'?'table':g.kind}/><span>{g.desk_id?`Desk · ${data.players.find(p=>p.desk_id===g.desk_id)?.name||'Available'}`:g.label}</span></button>)}</div>
        </details>}
        <p role="status" className={!selection.valid?'erhq-placement-blocked':''}>{busy?'Saving shared office…':selection.message}</p>
        {error&&<p role="alert">{error}</p>}
        {(selection.pending||selection.id)&&<div className="erhq-studio-actions">
            {selection.id&&tool.tool==='move'&&<div role="group" aria-label="Nudge selected furniture">{[['←',-1,0],['↑',0,-1],['↓',0,1],['→',1,0]].map(([label,x,y])=>
                <button key={label} disabled={busy} aria-label={`Nudge furniture ${label}`} onClick={()=>game?.furnishingAction('nudge',undefined,{x:+x,y:+y})}>{label}</button>)}</div>}
            <button className="erhq-primary" disabled={busy||!selection.pending||!selection.valid} onClick={()=>game?.furnishingAction('place')}>{tool.tool==='floor'||tool.tool==='wall'?'Apply finish':'Place furniture'}</button>
            <button disabled={busy} onClick={()=>game?.furnishingAction('cancel')}>Cancel preview</button>
            {group?.added&&<button disabled={busy} onClick={()=>game?.furnishingAction('remove')}>Remove added furniture</button>}
        </div>}
        <small>Shared office · administrators only · Escape cancels · Space/right-drag pans · Scroll zooms</small>
    </section>;
}
