import React, {useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {Point} from './types';

export type WheelItem = {label: string; icon: string; caption?: string; run(): void; disabled?: boolean};

export function ActionWheel({title, items, anchor, close, back}: {title: string; items: WheelItem[]; anchor?: Point; close(): void; back?:()=>void}) {
    const ref=useRef<HTMLDivElement>(null);
    const [geometry,setGeometry]=useState({x:0,y:0,size:300});
    useLayoutEffect(()=>{
        const node=ref.current!,parent=node.parentElement!;
        const resize=()=>{
            const b=parent.getBoundingClientRect(),size=Math.max(180,Math.min(320,b.width-12,b.height-12));
            const half=size/2+6;
            setGeometry({size,x:Math.max(half,Math.min(b.width-half,(anchor?.x ?? b.left+b.width/2)-b.left)),
                y:Math.max(half,Math.min(b.height-half,(anchor?.y ?? b.top+b.height/2)-b.top))});
        };
        resize();
        const observer=new ResizeObserver(resize);observer.observe(parent);
        const outside=(e: PointerEvent)=>{if(!node.contains(e.target as Node)) close();};
        document.addEventListener('pointerdown',outside);
        return ()=>{observer.disconnect();document.removeEventListener('pointerdown',outside);};
    },[anchor,close]);
    useEffect(()=>{ref.current?.querySelector<HTMLButtonElement>('.erhq-wheel-item:not(:disabled)')?.focus();},[title,items.map(i=>i.label).join('|')]);
    const size=geometry.size,radius=size*0.34;
    return <div ref={ref} className="erhq-wheel" role="menu" aria-label={`Actions for ${title}`}
        style={{left:geometry.x,top:geometry.y,width:size,height:size}}
        onPointerDown={e=>e.stopPropagation()} onPointerUp={e=>e.stopPropagation()}
        onMouseDown={e=>e.stopPropagation()} onMouseUp={e=>e.stopPropagation()} onMouseMove={e=>e.stopPropagation()}
        onTouchStart={e=>e.stopPropagation()} onTouchEnd={e=>e.stopPropagation()} onTouchMove={e=>e.stopPropagation()}
        onWheel={e=>e.stopPropagation()} onKeyDown={e=>{
            if(e.key==='Escape') {e.preventDefault();e.stopPropagation();close();return;}
            if(!['ArrowRight','ArrowDown','ArrowLeft','ArrowUp','Home','End'].includes(e.key)) return;
            e.preventDefault();e.stopPropagation();
            const buttons=[...ref.current!.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')];
            const current=buttons.indexOf(document.activeElement as HTMLButtonElement);
            const index=e.key==='Home'?0:e.key==='End'?buttons.length-1:(current+(['ArrowLeft','ArrowUp'].includes(e.key)?-1:1)+buttons.length)%buttons.length;
            buttons[index]?.focus();
        }}>
        <div className="erhq-wheel-center" style={{width:size*0.32}}><strong title={title}>{title}</strong><button role="menuitem" aria-label={back?'Back to actions':'Close action wheel'} onClick={back || close}>{back?'‹':'✕'}</button></div>
        {items.map((item,i)=>{
            const angle=-Math.PI/2+i*2*Math.PI/items.length;
            return <button key={item.label} role="menuitem" aria-label={item.label} disabled={item.disabled}
                className="erhq-wheel-item" style={{left:size/2+Math.cos(angle)*radius,top:size/2+Math.sin(angle)*radius,
                    width:size*0.25,height:size*0.23}} onClick={item.run}>
                <span aria-hidden="true">{item.icon}</span><small>{item.caption ?? item.label}</small>
            </button>;
        })}
    </div>;
}
