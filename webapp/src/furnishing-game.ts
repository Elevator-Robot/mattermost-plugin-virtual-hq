import type Phaser from 'phaser';
import type {FurnitureGroup,FurnishingTool,GameHandlers,InteriorCommand,Point,Room,Snapshot} from './types';
import {newFurniture,placementReason,relocateGroup,roomAt} from './furnishing-model';
import {wallTiles} from './world';

// This editor operates on real world coordinates and sprites, not a second map.
// Only the server-confirmed snapshot changes collision, seats or ownership.
export class FurnishingGame {
    tool:FurnishingTool|null=null;
    selected?:FurnitureGroup;
    draft?:FurnitureGroup;
    room?:Room;
    pending=false;
    dragging?:{offset:Point;start:Point;moved:boolean};
    private overlay?:Phaser.GameObjects.Group;
    private grid?:Phaser.GameObjects.Graphics;
    private surface?:Phaser.GameObjects.Group;
    private saving=false;
    constructor(private scene:Phaser.Scene,private snapshot:()=>Snapshot,private floor:()=>string,
        private images:()=>Map<string,Phaser.GameObjects.Image[]>,private handlers:GameHandlers) {}
    get active(){return !!this.tool;}
    configure(tool:FurnishingTool|null) {
        if(!this.snapshot().admin)tool=null;
        const changed=tool?.tool!==this.tool?.tool||tool?.item!==this.tool?.item;
        if(changed)this.cancel();
        this.tool=tool;
        if(!tool){this.clear();this.grid?.destroy();this.grid=undefined;return;}
        this.drawGrid();
        if(tool.tool==='add'&&tool.item&&!this.draft)this.selected=newFurniture(tool.item,this.floor());
        this.paintSurface();this.notify();
    }
    clear(){
        this.images().forEach(images=>images.forEach(i=>i.setAlpha(1)));
        this.overlay?.destroy(true);this.overlay=undefined;
        this.surface?.destroy(true);this.surface=undefined;
    }
    destroy(){this.clear();this.grid?.destroy();this.tool=null;}
    cancel(){
        this.clear();this.selected=undefined;this.draft=undefined;this.room=undefined;this.pending=false;this.dragging=undefined;
        this.notify();
    }
    changed(){
        if(!this.active)return;
        // A reload (including another administrator's edit) invalidates drafts.
        this.cancel();this.drawGrid();
    }
    private drawGrid(){
        this.grid?.destroy();if(!this.active)return;
        const g=this.scene.add.graphics().setDepth(-3);this.grid=g;
        for(const r of this.snapshot().layout.rooms.filter(r=>r.floor===this.floor())){
            g.lineStyle(1,0xeff1ca,.18);
            for(let x=r.x+1;x<r.x+r.w;x++)g.lineBetween(x*32,(r.y+1)*32,x*32,(r.y+r.h-1)*32);
            for(let y=r.y+1;y<r.y+r.h;y++)g.lineBetween((r.x+1)*32,y*32,(r.x+r.w-1)*32,y*32);
            g.lineStyle(2,0xb4dec0,.65).strokeRect((r.x+1)*32,(r.y+1)*32,(r.w-2)*32,(r.h-2)*32);
        }
    }
    point(p:Phaser.Input.Pointer):Point {
        const w=this.scene.cameras.main.getWorldPoint(p.x,p.y);
        return {x:w.x/32,y:w.y/32};
    }
    down(p:Phaser.Input.Pointer){
        if(!this.tool||this.saving||this.tool.busy||!p.leftButtonDown())return;
        const at=this.point(p),l=this.snapshot().layout;
        if(this.tool.tool==='floor'||this.tool.tool==='wall'){
            this.room=roomAt(l,this.floor(),at);this.pending=!!this.room;this.paintSurface();this.notify();return;
        }
        if(this.tool.tool==='add'){
            this.selected=newFurniture(this.tool.item||'',this.floor());
            if(this.selected)this.move({x:at.x-this.selected.w/2,y:at.y-this.selected.h/2});
        }else{
            const groups=(l.furniture||[]).filter(g=>g.floor===this.floor()).slice().sort((a,b)=>(b.y+b.h)-(a.y+a.h));
            const group=groups.find(g=>at.x>=g.x&&at.x<=g.x+g.w&&at.y>=g.y&&at.y<=g.y+g.h);
            if(!group){this.cancel();this.room=roomAt(l,this.floor(),at);this.notify();return;}
            this.selected=group;this.draft=group;this.pending=false;this.room=l.rooms.find(r=>r.id===group.room_id);
        }
        if(this.draft){
            this.dragging={offset:{x:at.x-this.draft.x,y:at.y-this.draft.y},start:{x:p.x,y:p.y},moved:false};
            this.render();this.notify();
        }
    }
    movePointer(p:Phaser.Input.Pointer){
        if(!this.tool||this.saving||this.tool.busy)return;
        const at=this.point(p);
        if(this.dragging&&p.isDown){
            if(Math.hypot(p.x-this.dragging.start.x,p.y-this.dragging.start.y)>4)this.dragging.moved=true;
            if(this.dragging.moved)this.move({x:at.x-this.dragging.offset.x,y:at.y-this.dragging.offset.y});
        }else if(this.tool.tool==='add'&&!this.pending){
            this.selected=this.selected||newFurniture(this.tool.item||'',this.floor());
            if(this.selected)this.move({x:at.x-this.selected.w/2,y:at.y-this.selected.h/2},false);
        }
    }
    up(outside=false){
        const drag=this.dragging;this.dragging=undefined;
        if(outside){if(drag)this.cancel();return;}
        if(drag?.moved&&this.pending)void this.save();
    }
    move(p:Point,pending=true){
        if(!this.selected)return;
        this.draft=relocateGroup(this.snapshot().layout,this.selected,p);this.pending=pending;
        this.room=this.snapshot().layout.rooms.find(r=>r.id===this.draft?.room_id);this.render();this.notify();
    }
    choose(id:string){
        if(this.saving||this.tool?.busy)return;
        const g=this.snapshot().layout.furniture?.find(g=>g.id===id&&g.floor===this.floor());
        if(!g)return;
        this.cancel();this.selected=g;this.draft=g;this.room=this.snapshot().layout.rooms.find(r=>r.id===g.room_id);
        this.render();this.notify();
    }
    nudge(p:Point){
        if(this.draft&&!this.saving&&!this.tool?.busy)this.move({x:this.draft.x+p.x,y:this.draft.y+p.y});
    }
    external(kind:string,clientX:number,clientY:number,canvas:DOMRect,drop=false){
        if(!this.active||this.saving||this.tool?.busy)return;
        this.tool={tool:'add',item:kind};this.selected=newFurniture(kind,this.floor());
        if(!this.selected)return;
        const at=this.scene.cameras.main.getWorldPoint((clientX-canvas.left)*this.scene.scale.width/canvas.width,(clientY-canvas.top)*this.scene.scale.height/canvas.height);
        this.move({x:at.x/32-this.selected.w/2,y:at.y/32-this.selected.h/2});
        if(drop)void this.save();
    }
    private paintSurface(){
        this.surface?.destroy(true);this.surface=undefined;
        if(!this.room||!this.tool||!['wall','floor'].includes(this.tool.tool)||!this.tool.material)return;
        const r=this.room,material=this.tool.material;this.surface=this.scene.add.group();
        if(this.tool.tool==='floor'){
            this.surface.add(this.scene.add.tileSprite((r.x+1)*32,(r.y+1)*32,(r.w-2)*32,(r.h-2)*32,'office',material).setOrigin(0).setDepth(-8.9));
        }else{
            for(const w of wallTiles(this.snapshot().layout,this.floor())){
                if(w.x<r.x||w.x>=r.x+r.w||w.y<r.y||w.y>=r.y+r.h)continue;
                const key=material==='sage'?`wall_${w.mask}`:`wall_${material}_${w.mask}`;
                const image=this.scene.add.image(w.x*32,w.y*32,'office',key).setOrigin(0).setDepth(-.9);
                this.surface.add(image);
            }
        }
        this.pending=true;
    }
    private render(){
        this.overlay?.destroy(true);this.overlay=this.scene.add.group();
        this.images().forEach(images=>images.forEach(i=>i.setAlpha(1)));
        const g=this.draft;if(!g)return;
        const reason=this.pending||this.tool?.tool==='add'?placementReason(this.snapshot().layout,g):undefined;
        const color=reason?0xe79782:0xb8e7ae;
        const outline=this.scene.add.graphics().setDepth(20000);
        outline.fillStyle(color,.12).fillRect(g.x*32,g.y*32,g.w*32,g.h*32)
            .lineStyle(2,color,1).strokeRect(g.x*32,g.y*32,g.w*32,g.h*32);
        this.overlay.add(outline);
        if(!this.pending&&this.tool?.tool!=='add')return;
        for(const part of g.parts){
            this.images().get(part.id)?.forEach(i=>i.setAlpha(.2));
            const frame=this.scene.textures.getFrame('office',part.kind==='chair'?'chair_north_base':part.kind);
            if(!frame)continue;
            this.overlay.add(this.scene.add.image(part.x*32,(part.y+part.h)*32,'office',frame.name).setOrigin(0,1)
                .setDisplaySize(part.w*32,frame.realHeight*(part.w*32/frame.realWidth)).setAlpha(.8).setDepth(20001));
        }
    }
    private notify(){
        let message='Drag furniture as a whole unit. Desktop items and the chair stay with the desk.';
        const g=this.draft;
        if(this.tool?.tool==='add')message='Drag a card into the office, or choose it and tap a spot. Drop or Place furniture to save.';
        if(this.tool?.tool==='floor'||this.tool?.tool==='wall')message='Choose a material swatch, then click a room to preview it.';
        if(this.room&&['floor','wall'].includes(this.tool?.tool||''))message=`Previewing ${this.room.name}. Apply finish to save, or Cancel preview.`;
        if(g)message=(this.pending&&placementReason(this.snapshot().layout,g))||(this.pending?'Ready to place. Drop or press Enter to save.':'Selected. Drag, or use arrow keys and Enter to place.');
        this.handlers.furnishingChanged?.({id:g?.id,room_id:this.room?.id,label:g?.label,valid:!g||!placementReason(this.snapshot().layout,g),pending:this.pending,message});
    }
    async save(){
        if(this.saving||this.tool?.busy||!this.pending||!this.room||!this.handlers.saveInterior)return;
        let command:InteriorCommand;
        if(this.tool?.tool==='floor'||this.tool?.tool==='wall'){
            command={kind:'surface',room_id:this.room.id,[this.tool.tool==='floor'?'floor_material':'wall_material']:this.tool.material};
        }else{
            const g=this.draft;if(!g)return;
            if(placementReason(this.snapshot().layout,g)){this.notify();return;}
            command={kind:g.id==='new-furniture'?'add':'move',id:g.id,room_id:this.room.id,x:g.x-this.room.x,y:g.y-this.room.y,item:this.tool?.item};
        }
        this.saving=true;
        try{if(await this.handlers.saveInterior(command))this.cancel();}
        finally{this.saving=false;this.notify();}
    }
    async remove(){
        const g=this.selected;
        if(!g?.added||this.saving||this.tool?.busy||!this.handlers.saveInterior)return;
        this.saving=true;
        try{if(await this.handlers.saveInterior({kind:'remove',id:g.id,room_id:g.room_id}))this.cancel();}
        finally{this.saving=false;this.notify();}
    }
}
