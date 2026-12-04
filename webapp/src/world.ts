import type {Layout, OfficeObject, Player, Point, Selection, Snapshot} from './types';
export const SPEED = 3.6;
export const PLAYER_SEPARATION = 0.56;
export function playerStepClear(players: Player[], self: Player, from: Point, to: Point): boolean {
    return players.every(other=>{
        if(other.user_id===self.user_id || other.floor!==self.floor) return true;
        const dx=to.x-from.x,dy=to.y-from.y;
        const start=Math.hypot(from.x-other.x,from.y-other.y),end=Math.hypot(to.x-other.x,to.y-other.y);
        if(start<PLAYER_SEPARATION && end>start+1e-9 && (from.x-other.x)*dx+(from.y-other.y)*dy>=0) return true;
        const length=dx*dx+dy*dy;
        const t=length?Math.max(0,Math.min(1,((other.x-from.x)*dx+(other.y-from.y)*dy)/length)):0;
        return Math.hypot(from.x+t*dx-other.x,from.y+t*dy-other.y)>=PLAYER_SEPARATION-1e-9;
    });
}
export const SKINS = ['#edc89d', '#d6a477', '#bb815a', '#986143', '#704b39', '#4a332c'];
export const HAIRS = ['#45332e', '#2b2d34', '#876045', '#c19b60', '#b9694b', '#e1d9bd'];
export const SHIRTS = ['#5b9f94', '#648ba6', '#c3826b', '#c2a260', '#8f80aa', '#7d9b68', '#d7c8a2', '#475d70'];
export const STATUS: Record<string, string> = {online: '#84d6aa', away: '#e7bd6f', dnd: '#df8d86', offline: '#879895'};
export const HAIR_NAMES = ['Cropped', 'Curly', 'Long', 'Swept'];
export const ACCESSORY_NAMES = ['None', 'Glasses', 'Headphones', 'Cap'];

export function walls(l: Layout, floor: string): OfficeObject[] {
    const result: OfficeObject[] = [];
    const add = (x: number, y: number, w = 1, h = 1) => result.push({id: `wall-${x}-${y}`, kind: 'wall', label: '', floor, x, y, w, h, solid: true});
    add(0, 0, l.width); add(0, l.height - 1, l.width);
    add(0, 1, 1, l.height - 2); add(l.width - 1, 1, 1, l.height - 2);
    for (const r of l.rooms.filter((r) => r.floor === floor)) {
        for (let y = r.y; y < r.y + r.h; y++) {add(r.x, y); add(r.x + r.w - 1, y);}
        for (let x = r.x + 1; x < r.x + r.w - 1; x++) {
            const inDoor = Math.abs(x - r.x - Math.floor(r.w / 2)) <= 1;
            if (r.door !== 'top' || !inDoor) add(x, r.y);
            if (r.door !== 'bottom' || !inDoor) add(x, r.y + r.h - 1);
        }
    }
    return result;
}
export function gridWall(o: OfficeObject): boolean {
    return o.kind === 'wall' && o.solid && [o.x,o.y,o.w,o.h].every(Number.isInteger);
}
export function wallTiles(l: Layout, floor: string): {x: number; y: number; mask: number}[] {
    const cells = new Map<string, {x: number; y: number}>();
    for (const r of [...walls(l,floor), ...l.objects.filter(o => o.floor===floor && gridWall(o))]) {
        for (let y=r.y; y<r.y+r.h; y++) for (let x=r.x; x<r.x+r.w; x++) cells.set(`${x},${y}`,{x,y});
    }
    const has = (x: number,y: number) => cells.has(`${x},${y}`);
    return [...cells.values()].map(({x,y}) => {
        let mask = Number(has(x,y-1)) | Number(has(x+1,y))<<1 | Number(has(x,y+1))<<2 | Number(has(x-1,y))<<3;
        // Diagonals matter only at joined edges; these are the 47 connected
        // wall shapes, including concave corners and shared-wall T junctions.
        for (const [a,b,bit,dx,dy] of [[1,2,16,1,-1],[2,4,32,1,1],[4,8,64,-1,1],[8,1,128,-1,-1]]) {
            if ((mask&a) && (mask&b) && has(x+dx,y+dy)) mask |= bit;
        }
        return {x,y,mask};
    });
}
export function colliders(l: Layout, floor: string): OfficeObject[] {
    return [
        ...walls(l, floor),
        ...l.objects.filter((o) => o.floor === floor && o.solid).map((o) => ({...o, h: o.block_h || o.h})),
        ...l.desks.filter((d) => d.floor === floor).map((d): OfficeObject => ({id: `desk-${d.id}`, kind: 'desk', label: '', floor, x: d.x, y: d.y, w: 3, h: 2, solid: true})),
    ];
}
export function canWalk(l: Layout, blocks: OfficeObject[], x: number, y: number): boolean {
    return Number.isFinite(x) && Number.isFinite(y) && x >= 1.22 && y >= 1.22 && x <= l.width - 1.22 && y <= l.height - 1.22 &&
        !blocks.some((o) => x + 0.21 > o.x && x - 0.21 < o.x + o.w && y + 0.21 > o.y && y - 0.21 < o.y + o.h);
}
export function direction(dx: number, dy: number): number {
    return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 2 : 1) : (dy < 0 ? 3 : 0);
}
export function interactionTarget(state: Snapshot, selection: Selection): {floor: string; x: number; y: number; w: number; h: number} | undefined {
    const l=state.layout;
    if(selection.kind==='player') {
        const p=state.players.find(p=>p.user_id===selection.id);
        return p && {...p,w:0,h:0};
    }
    if(selection.kind==='room') {
        const r=l.rooms.find(r=>r.id===selection.id);
        return r && {floor:r.floor,x:r.x+Math.floor(r.w/2)+0.5,y:r.door==='top'?r.y+0.5:r.y+r.h-0.5,w:0,h:0};
    }
    const object=l.objects.find(o=>o.id===selection.id);
    if(object) return object;
    const desk=l.desks.find(d=>selection.id===`desk-${d.id}` || selection.id===`chair-${d.id}`);
    return desk && (selection.id.startsWith('chair-') ? {...desk.seat,floor:desk.floor,w:0,h:0} : {...desk,w:3,h:2});
}
export function targetDistance(p: Point, target: Point & {w:number;h:number}): number {
    return Math.hypot(Math.max(target.x-p.x,0,p.x-target.x-target.w),Math.max(target.y-p.y,0,p.y-target.y-target.h));
}
// Choose an adjacent, reachable tile rather than walking into solid furniture.
// The server remains authoritative for the actual path and movement.
export function approachPoint(state: Snapshot, selection: Selection): Point | undefined {
    const self=state.players.find(p=>p.user_id===state.self_id),target=interactionTarget(state,selection);
    if(!self || !target || target.floor!==self.floor) return;
    if(targetDistance(self,target)<=1.1) return {x:self.x,y:self.y};
    const l=state.layout,blocks=colliders(l,self.floor);
    const queue=[{x:Math.floor(self.x),y:Math.floor(self.y)}],seen=new Set([`${queue[0].x},${queue[0].y}`]);
    for(let i=0;i<queue.length;i++) {
        const cell=queue[i],point={x:cell.x+0.5,y:cell.y+0.5};
        if(canWalk(l,blocks,point.x,point.y) && playerStepClear(state.players,self,point,point) && targetDistance(point,target)<=1.1) return point;
        for(const [dx,dy] of [[0,1],[-1,0],[1,0],[0,-1]]) {
            const x=cell.x+dx,y=cell.y+dy,key=`${x},${y}`;
            const next={x:x+0.5,y:y+0.5};
            if(!seen.has(key) && canWalk(l,blocks,next.x,next.y) && playerStepClear(state.players,self,i===0?self:point,next)) {
                seen.add(key);queue.push({x,y});
            }
        }
    }
}
export function csrfHeaders(): Record<string, string> {
    const value = typeof document === 'undefined' ? '' : document.cookie.split('; ').find((s) => s.startsWith('MMCSRF='))?.slice(7) || '';
    return {'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest', ...(value ? {'X-CSRF-Token': decodeURIComponent(value)} : {})};
}
