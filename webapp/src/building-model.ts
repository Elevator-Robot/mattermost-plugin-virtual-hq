import type {BuildingState, BuildingTile, RoomDefinition} from './types';

export type RoomSpec={desk_count:number;width:number;height:number;rotation:number};
export type Block={x:number;y:number;w:number;h:number};
export type Draft=RoomSpec & {type:string;side:string;y:number;id?:string;mirrored:boolean};

export function roomShape(d:Pick<RoomDefinition,'width'|'height'|'capacity'>,spec:RoomSpec):{w:number;h:number;error?:string} {
    let w=d.width,h=d.height;
    if(d.capacity>0){
        const n=spec.desk_count;
        if(!Number.isInteger(n)||n<1||n>24)return {w,h,error:'Choose 1–24 desks.'};
        const columns=n===1?1:n===3||n>4?3:2;
        w=Math.max(8,columns*4+2);h=Math.max(7,Math.ceil(n/columns)*4+2);
    }else if(spec.desk_count!==0)return {w,h,error:'This room does not contain desks.'};
    if(spec.rotation%180!==0)[w,h]=[h,w];
    w=spec.width||w;h=spec.height||h;
    let error:string|undefined;
    if(![0,90,180,270].includes(spec.rotation))error='Choose a quarter-turn rotation.';
    if(!Number.isInteger(w)||!Number.isInteger(h)||w<7||w>14||h<7||h>35)error='Use a footprint 7–14 tiles wide and 7–35 tiles long.';
    if(d.capacity>0 && Math.floor((w-2)/4)*Math.floor((h-2)/4)<spec.desk_count)error='Too small for these desks and walking clearance.';
    return {w,h,error};
}
export function blockBounds(t:BuildingTile,catalog:Record<string,RoomDefinition>):Block {
    const d=catalog[t.type]||{width:14,height:10,capacity:t.desk_ids.length};
    if(t.grid){
        const {w,h}=roomShape(d,{desk_count:t.desk_ids.length,width:t.width||0,height:t.height||0,rotation:t.rotation});
        return {x:t.x,y:t.y,w,h};
    }
    return {x:t.x+(t.side==='left'?14-d.width:0),y:t.y+Math.floor((10-d.height)/2),w:d.width,h:d.height};
}
export function draftBounds(draft:Draft,catalog:Record<string,RoomDefinition>):Block {
    const d=catalog[draft.type];
    const {w,h}=d?roomShape(d,draft):{w:8,h:7};
    return {x:draft.side==='left'?14-w:18,y:draft.y,w,h};
}
export const blocksOverlap=(a:Block,b:Block)=>a.x<b.x+b.w-1&&a.x+a.w-1>b.x&&a.y<b.y+b.h-1&&a.y+a.h-1>b.y;
export function blockPlacement(state:BuildingState,catalog:Record<string,RoomDefinition>,floor:string,draft:Draft):string|undefined {
    const d=catalog[draft.type],f=state.floors.find(f=>f.id===floor);
    if(!d||!f||['hallway','reception'].includes(draft.type))return 'Choose a room and floor.';
    const shape=roomShape(d,draft);if(shape.error)return shape.error;
    if(!['left','right'].includes(draft.side))return 'Connect the room to a hallway side.';
    if(!Number.isInteger(draft.y))return 'Snap the room to a whole grid square.';
    const b=draftBounds(draft,catalog);
    if(b.y<7||b.y+b.h>8+(state.config.hallway_bays||f.bays)*9)return 'This room exceeds the automatic spine limit for this floor.';
    if(state.tiles.some(t=>t.floor===floor&&t.id!==draft.id&&blocksOverlap(b,blockBounds(t,catalog))))return 'Blocked · overlaps another room.';
    const desks=state.tiles.filter(t=>t.floor===floor&&t.id!==draft.id).reduce((n,t)=>n+t.desk_ids.length,0);
    if(desks+draft.desk_count>state.config.floor_capacity)return 'This room would exceed the floor workstation limit.';
    const selected=state.tiles.find(t=>t.id===draft.id);
    if(selected&&selected.desk_ids.filter(id=>Object.values(state.assignments).includes(id)).length>draft.desk_count)return 'Reassign occupied desks before reducing their count.';
}
export function roomSlots(state:BuildingState,catalog:Record<string,RoomDefinition>,floor:string,draft:Draft):Draft[] {
    const result:Draft[]=[];
    for(const side of ['left','right']){
        const rows=new Set([7]);
        for(const tile of state.tiles.filter(t=>t.floor===floor&&t.id!==draft.id&&t.side===side)){
            const b=blockBounds(tile,catalog);rows.add(b.y+b.h-1);
        }
        for(const y of [...rows].sort((a,b)=>a-b)){
            const candidate={...draft,id:undefined,side,y};
            if(!blockPlacement(state,catalog,floor,candidate))result.push(candidate);
        }
    }
    return result.sort((a,b)=>a.y-b.y||a.side.localeCompare(b.side));
}

// Client hints only. The server independently validates every placement and CAS.
export function placement(state:BuildingState,catalog:Record<string,Pick<RoomDefinition,'capacity'>>,floor:string,bay:number,side:string,type:string):string|undefined {
    const f=state.floors.find(f=>f.id===floor),d=catalog[type];
    if(!f || !d || type==='hallway' || type==='reception') return 'Choose a floor and room from the catalog.';
    if(bay<0 || bay>=(state.config.hallway_bays||f.bays) || (side!=='left' && side!=='right')) return 'Choose a connection within the automatic spine limit.';
    if(state.tiles.some(t=>t.floor===floor && t.bay===bay && t.side===side)) return 'This connection already has a room.';
    const capacity=state.tiles.filter(t=>t.floor===floor).reduce((n,t)=>n+t.desk_ids.length,0);
    if(capacity+d.capacity>state.config.floor_capacity) return 'This room would exceed the floor workstation limit.';
}
