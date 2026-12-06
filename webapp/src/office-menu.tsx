import React,{useEffect,useRef,useState} from 'react';

export type OfficeMenuItem={label:string;shortcut?:string;disabled?:boolean;run():void};

export function OfficeMenu({items,opening}: {items:OfficeMenuItem[];opening():void}) {
    const [open,setOpen]=useState(false);
    const root=useRef<HTMLDivElement>(null),toggle=useRef<HTMLButtonElement>(null),menu=useRef<HTMLDivElement>(null);
    useEffect(()=>{
        if(!open)return;
        menu.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
        const outside=(event:PointerEvent)=>{if(!root.current?.contains(event.target as Node))setOpen(false);};
        window.addEventListener('pointerdown',outside);
        return()=>window.removeEventListener('pointerdown',outside);
    },[open]);
    return <div className="erhq-office-menu" ref={root} onKeyDown={event=>{
        if(open && event.key==='Escape') {event.preventDefault();event.stopPropagation();setOpen(false);toggle.current?.focus();}
    }}>
        <button ref={toggle} aria-label="Office menu" aria-haspopup="menu" aria-expanded={open} aria-controls="erhq-office-menu"
            onClick={()=>{if(!open)opening();setOpen(!open);}}>Office menu ▾</button>
        {open && <div id="erhq-office-menu" role="menu" aria-label="Office menu" ref={menu} onKeyDown={event=>{
            const buttons=[...menu.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
            const index=buttons.indexOf(document.activeElement as HTMLButtonElement);
            if(event.key==='Escape') {event.preventDefault();event.stopPropagation();setOpen(false);toggle.current?.focus();return;}
            let next:number|undefined;
            if(event.key==='ArrowDown')next=(index+1)%buttons.length;
            if(event.key==='ArrowUp')next=(index-1+buttons.length)%buttons.length;
            if(event.key==='Home')next=0;
            if(event.key==='End')next=buttons.length-1;
            if(next!==undefined){event.preventDefault();event.stopPropagation();buttons[next]?.focus();}
            else if(event.key.length===1 && !event.ctrlKey && !event.metaKey) {
                event.stopPropagation();
                const match=buttons.find(button=>button.textContent?.toLowerCase().startsWith(event.key.toLowerCase()));
                if(match){event.preventDefault();match.focus();}
            }
        }}>
            {items.map(item=><button role="menuitem" aria-label={item.label} key={item.label} disabled={item.disabled} onClick={()=>{
                setOpen(false);item.run();
            }}>{item.label}{item.shortcut && <kbd>{item.shortcut}</kbd>}</button>)}
        </div>}
    </div>;
}
