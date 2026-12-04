// Development fixtures share the shipped starter geometry instead of inventing desks.
import {readFileSync} from 'node:fs';

export function starterLayout(count = 4) {
    if (!Number.isInteger(count) || count<1 || count>48) throw new Error('Choose 1–48 demo desks.');
    count=Math.max(4,count);
    const layout=JSON.parse(readFileSync(new URL('../server/default-office.json',import.meta.url),'utf8'));
    const {columns,start_y,row_step}=layout.expansion;
    const extra=Math.max(0,Math.ceil(count/columns.length)-2)*row_step;
    layout.height+=extra;
    layout.rooms.find(r=>r.id==='engineering').h+=extra;
    layout.desks=Array.from({length:count},(_,i)=>{
        const x=columns[i%columns.length],y=start_y+Math.floor(i/columns.length)*row_step;
        return {id:i+1,floor:'hq',x,y,seat:{x:x+1.5,y:y+2.5}};
    });
    return layout;
}
