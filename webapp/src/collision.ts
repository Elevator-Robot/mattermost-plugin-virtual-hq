import profiles from '../../internal/geometry/furniture.json';
import type {OfficeObject,Point} from './types';

// Single shared profile source: bottom anchoring and width scaling match Phaser.
export function furnitureFootprint(o:OfficeObject):OfficeObject {
    const profile=profiles[o.kind as keyof typeof profiles];
    if(!profile)return {...o,h:o.block_h || o.h};
    const scale=o.w/profile.width,f=profile.footprint;
    return {...o,x:o.x+f.x*scale,y:o.y+o.h-(profile.height-f.y)*scale,w:f.w*scale,h:o.block_h?Math.min(f.h*scale,o.block_h):f.h*scale};
}
export function footOverlaps(o:Pick<OfficeObject,'x'|'y'|'w'|'h'>,x:number,y:number,radius=0.21) {
    const dx=Math.max(o.x-x,0,x-o.x-o.w),dy=Math.max(o.y-y,0,y-o.y-o.h);
    return dx*dx+dy*dy<radius*radius-1e-12;
}
export function sweptFootOverlaps(o:Pick<OfficeObject,'x'|'y'|'w'|'h'>,a:Point,b:Point,radius=0.21) {
    if(Math.max(a.x,b.x)+radius<=o.x || Math.min(a.x,b.x)-radius>=o.x+o.w ||
        Math.max(a.y,b.y)+radius<=o.y || Math.min(a.y,b.y)-radius>=o.y+o.h)return false;
    if(footOverlaps(o,a.x,a.y,radius) || footOverlaps(o,b.x,b.y,radius))return true;
    const dx=b.x-a.x,dy=b.y-a.y;
    let lo=0,hi=1;
    for(const [origin,delta,min,max] of [[a.x,dx,o.x,o.x+o.w],[a.y,dy,o.y,o.y+o.h]]) {
        if(!delta){if(origin<min || origin>max)lo=2;continue;}
        const first=(min-origin)/delta,last=(max-origin)/delta;
        lo=Math.max(lo,Math.min(first,last));hi=Math.min(hi,Math.max(first,last));
    }
    if(lo<=hi)return true;
    const length=dx*dx+dy*dy;
    if(!length)return false;
    return [[o.x,o.y],[o.x+o.w,o.y],[o.x,o.y+o.h],[o.x+o.w,o.y+o.h]].some(([x,y])=>{
        const t=Math.max(0,Math.min(1,((x-a.x)*dx+(y-a.y)*dy)/length));
        return (a.x+t*dx-x)**2+(a.y+t*dy-y)**2<radius*radius-1e-12;
    });
}
