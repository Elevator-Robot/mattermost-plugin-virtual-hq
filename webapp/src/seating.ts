import type {Layout,Player,Point} from './types';

// Rendering-only offsets: authoritative positions/collision remain unchanged.
export function seatedPresentation(layout:Layout,player:Player) {
    const standing={x:0,y:4,chair:undefined as string|undefined,front:false};
    if(player.posture!=='sitting')return standing;
    const near=(seat?:Point)=>seat && Math.hypot(player.x-seat.x,player.y-seat.y)<0.15;
    const desk=layout.desks.find(d=>d.floor===player.floor && near(d.seat));
    const object=layout.objects.find(o=>o.floor===player.floor && near(o.seat));
    const chair=desk?`chair-${desk.id}`:object?.kind==='chair'?object.id:undefined;
    if(object?.kind==='sofa')return {x:0,y:8,chair:undefined,front:false};
    return {
        x:player.direction===1?-2:player.direction===2?2:0,
        y:player.direction===3?14:player.direction===0?12:10,
        chair,front:!!chair && player.direction===3,
    };
}
