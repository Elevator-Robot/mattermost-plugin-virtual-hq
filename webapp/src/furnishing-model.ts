import catalog from '../../internal/building/interiors.json';
import type {FurnitureGroup,Layout,OfficeObject,Point,Room} from './types';
export {catalog as interiorCatalog};
export function roomAt(l:Layout,floor:string,p:Point):Room|undefined {
    return l.rooms.find(r=>r.floor===floor&&p.x>r.x&&p.x<r.x+r.w-1&&p.y>r.y&&p.y<r.y+r.h-1);
}
const overlaps=(a:{x:number;y:number;w:number;h:number},b:{x:number;y:number;w:number;h:number})=>
    a.x<b.x+b.w-1e-7&&a.x+a.w>b.x+1e-7&&a.y<b.y+b.h-1e-7&&a.y+a.h>b.y+1e-7;
export function placementReason(l:Layout,g:FurnitureGroup):string|undefined {
    const r=l.rooms.find(r=>r.id===g.room_id);
    if(!r||r.floor!==g.floor||g.x<r.x+1||g.y<r.y+1||g.x+g.w>r.x+r.w-1||g.y+g.h>r.y+r.h-1)return 'Keep the whole group inside a room, away from its walls.';
    let door={x:r.x+Math.floor(r.w/2)-1,y:r.y+1,w:3,h:1};
    if(r.door==='bottom')door.y=r.y+r.h-2;
    if(r.door==='left'||r.door==='right')door={x:r.door==='left'?r.x+1:r.x+r.w-2,y:r.y+Math.floor(r.h/2)-1,w:1,h:3};
    if(overlaps(g,door))return 'Leave the doorway and its approach clear.';
    if(l.furniture?.some(o=>o.id!==g.id&&o.floor===g.floor&&overlaps(g,o)))return 'Furniture groups cannot overlap.';
    const movable=new Set(l.furniture?.flatMap(g=>g.parts.map(o=>o.id)));
    if(l.objects.some(o=>o.floor===g.floor&&!movable.has(o.id)&&!['void','rug'].includes(o.kind)&&overlaps(g,o)))return 'That space contains fixed architecture.';
}
export function relocateGroup(l:Layout,g:FurnitureGroup,p:Point):FurnitureGroup {
    const step=g.desk_id?1:.5,x=Math.round(p.x/step)*step,y=Math.round(p.y/step)*step;
    const room=roomAt(l,g.floor,{x:x+g.w/2,y:y+g.h/2});
    const dx=x-g.x,dy=y-g.y;
    return {...g,x,y,room_id:room?.id||'',parts:g.parts.map(o=>({...o,x:o.x+dx,y:o.y+dy,room:room?.id,seat:o.seat&&{x:o.seat.x+dx,y:o.seat.y+dy}}))};
}
export function newFurniture(kind:string,floor:string):FurnitureGroup|undefined {
    const d=catalog.furniture.find(d=>d.id===kind);if(!d)return;
    const part:OfficeObject={id:'new-furniture',kind:d.id,label:d.name,floor,x:0,y:0,w:d.w,h:d.h,solid:d.solid};
    return {id:part.id,kind:d.id,label:d.name,room_id:'',floor,x:0,y:0,w:d.w,h:d.h,added:true,parts:[part]};
}
export function wallMaterial(l:Layout,floor:string,x:number,y:number):string {
    // At shared boundaries split the visual tile in the renderer; this is the
    // deterministic primary side when a tile has only one room.
    const room=l.rooms.find(r=>r.floor===floor&&x>=r.x&&x<r.x+r.w&&y>=r.y&&y<r.y+r.h);
    return room&&l.surfaces?.[room.id]?.wall||'sage';
}
