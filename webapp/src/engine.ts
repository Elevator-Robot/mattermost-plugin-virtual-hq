import Phaser from 'phaser';
import type {GameAPI, Snapshot, StateEvent, SocialEvent, Player, GameHandlers, OfficeObject, Avatar, Selection, Point} from './types';
import {VERSION} from './version';
import {seatedPresentation} from './seating';
import {FurnishingGame} from './furnishing-game';
import {wallMaterial} from './furnishing-model';
import {wallTiles, floorBounds, spineEnd, gridWall, colliders, canWalk, direction, approachPoint, interactionTarget, targetDistance, playerStepClear, SPEED, SKINS, SHIRTS, HAIRS, STATUS} from './world';

type Actor = {root: Phaser.GameObjects.Container; sprite: Phaser.GameObjects.Sprite; label: Phaser.GameObjects.Text; dot: Phaser.GameObjects.Arc; shadow: Phaser.GameObjects.Ellipse; data: Player; moving: boolean};
const rgb = (hex: string) => hex.match(/[a-f\d]{2}/gi)!.map((s) => parseInt(s, 16));
export const version = VERSION;
function ramp(hex: string) {
    const base = rgb(hex);
    return [base, base.map((v) => Math.round(v * 0.75)), base.map((v) => Math.min(255, Math.round(v + (255 - v) * 0.25)))];
}

export function createOfficeGame(host: HTMLElement, initial: Snapshot, handlers: GameHandlers, resources: {asset(file:string):string}): GameAPI {
    const {asset}=resources;
    let state = initial;
    let scene: OfficeScene;
    let paused = false, reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches, labels = true;
    let destroyed = false;
    let furnisher:FurnishingGame;
    const keys = new Set<string>();
    const controller = new AbortController();
    const signal = controller.signal;
    let dx = 0, dy = 0;
    const preview = document.createElement('div');
    preview.className = 'erhq-target-preview';
    preview.id = 'erhq-target-preview';
    preview.setAttribute('role', 'tooltip');
    preview.hidden = true;
    host.append(preview);
    const hidePreview = () => {
        preview.hidden = true;
        if (host.getAttribute('aria-describedby') === preview.id) host.removeAttribute('aria-describedby');
    };
    const showPreview = (label: string, pointer: Phaser.Input.Pointer) => {
        preview.textContent = label;
        preview.hidden = false;
        host.setAttribute('aria-describedby', preview.id);
        const bounds = host.getBoundingClientRect();
        const x = pointer.x * bounds.width / (scene?.scale.width || bounds.width);
        const y = pointer.y * bounds.height / (scene?.scale.height || bounds.height);
        preview.style.left = `${Math.max(4, Math.min(x + 14, bounds.width - preview.offsetWidth - 4))}px`;
        preview.style.top = `${Math.max(4, y + 18 + preview.offsetHeight > bounds.height ? y - preview.offsetHeight - 12 : y + 18)}px`;
    };
    host.addEventListener('pointerleave', hidePreview, {signal});

    class OfficeScene extends Phaser.Scene {
        actors = new Map<string, Actor>();
        environment!: Phaser.GameObjects.Group;
        floorUnderlay!: Phaser.GameObjects.TileSprite;
        blocks: OfficeObject[] = [];
        floor = '';
        fit = false;
        following = true;
        dragging = false;
        doors: Phaser.GameObjects.Rectangle[] = [];
        chairFronts = new Map<string,Phaser.GameObjects.Image>();
        chairBases = new Map<string,Phaser.GameObjects.Image>();
        furnitureImages = new Map<string,Phaser.GameObjects.Image[]>();
        bubbles = new Map<string, Phaser.GameObjects.Container>();
        pending?: {selection: Selection; point: Point; at: Point; floor: string; layoutVersion: number; expires: number};
        interactive(target: Phaser.GameObjects.Image | Phaser.GameObjects.Sprite | Phaser.GameObjects.Text, selection: Selection, label: string) {
            target.setInteractive({useHandCursor:true})
                .on('pointerover', (p: Phaser.Input.Pointer) => showPreview(label,p))
                .on('pointermove', (p: Phaser.Input.Pointer) => showPreview(label,p))
                .on('pointerout', hidePreview)
                .on('pointerdown', (p: Phaser.Input.Pointer) => {hidePreview(); this.approach(selection,p);});
        }
        approach(selection: Selection, pointer: Phaser.Input.Pointer) {
            if(furnisher?.active)return;
            if(!pointer.leftButtonDown() || keys.has(' ')) return;
            this.pending=undefined;
            const self=state.players.find(p=>p.user_id===state.self_id);
            const point=approachPoint(state,selection);
            if(!self || !point) {handlers.error('There is no reachable spot beside that target.'); return;}
            const bounds=host.getBoundingClientRect();
            const at={x:bounds.left+pointer.x*bounds.width/this.scale.width,y:bounds.top+pointer.y*bounds.height/this.scale.height};
            control(0,0);
            if(Math.hypot(self.x-point.x,self.y-point.y)<0.18) {handlers.select(selection,at); return;}
            this.fit=false;this.following=true;
            handlers.action({kind:'walk',...point});
            this.pending={selection,point,at,floor:self.floor,layoutVersion:state.layout.version,expires:Date.now()+60000};
        }
        create() {
            scene = this;
            this.drawOffice();
            this.setState(state);
            this.focus();
            furnisher=new FurnishingGame(this,()=>state,()=>this.floor,()=>this.furnitureImages,handlers);
            this.input.on('pointerdown', (p: Phaser.Input.Pointer, targets: unknown[]) => {
                host.focus();
                if (p.middleButtonDown() || p.rightButtonDown() || keys.has(' ')) {
                    this.dragging = true; this.fit = false; this.following = false; return;
                }
                if(furnisher.active){this.pending=undefined;control(0,0);furnisher.down(p);return;}
                if (!targets.length) {
                    this.pending=undefined;
                    handlers.action({kind: 'walk', x: Math.floor(p.worldX / 32) + 0.5, y: Math.floor(p.worldY / 32) + 0.5});
                }
            });
            this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
                if (this.dragging && p.isDown) {
                    this.fit = false;
                    this.cameras.main.scrollX -= (p.x - p.prevPosition.x) / this.cameras.main.zoom;
                    this.cameras.main.scrollY -= (p.y - p.prevPosition.y) / this.cameras.main.zoom;
                }
                else if(furnisher.active)furnisher.movePointer(p);
            });
            this.input.on('pointerup', () => {this.dragging = false;furnisher.up();});
            this.input.on('pointerupoutside', () => {this.dragging = false;furnisher.up(true);});
            this.input.mouse?.disableContextMenu();
            handlers.ready();
        }
        preload() {
            this.load.atlas('office', asset('office.png'), asset('office.json'));
            this.load.image('characters', asset('characters.png'));
            this.load.on('loaderror', () => handlers.error('Office artwork could not be loaded. Close and reopen to retry.'));
        }
        drawOffice() {
            hidePreview();
            const l = state.layout;
            this.floor = state.players.find((p) => p.user_id === state.self_id)?.floor || l.floors[0].id;
            this.actors.forEach((a) => a.root.destroy());
            this.actors.clear();
            this.bubbles.forEach((b) => b.destroy());
            this.bubbles.clear();
            this.environment?.destroy(true);
            this.environment = this.add.group();
            this.blocks = colliders(l, this.floor);
            this.doors = [];
            this.chairFronts.clear();
            this.chairBases.clear();
            this.furnitureImages.clear();
            const put = <T extends Phaser.GameObjects.GameObject>(o: T) => {this.environment.add(o); return o;};
            // Keep actual flooring beneath every room, hallway and camera edge.
            // The viewport underlay also covers letterboxing and zoomed-out views.
            this.floorUnderlay = put(this.add.tileSprite(0, 0, 32, 32, 'office', 'oak').setOrigin(0).setDepth(-12));
            if(l.building?.floors.some(f=>f.id===this.floor)) this.floorUnderlay.setTexture('office','wall_255');
            put(this.add.tileSprite(0, 0, l.width * 32, l.height * 32, 'office', 'oak').setOrigin(0).setDepth(-10));
            if(l.building?.floors.some(f=>f.id===this.floor)) {
                // Unbuilt bays are continuous solid structure, not black pits.
                // The same material extends beyond camera bounds at any aspect ratio.
                put(this.add.rectangle(0,0,l.width*32,l.height*32,0x778d7a).setOrigin(0).setDepth(-9.5));
                const end=spineEnd(l,this.floor);
                put(this.add.tileSprite(14*32,7*32,4*32,(end-7)*32,'office','oak').setOrigin(0).setDepth(-9));
            }
            const light = (x: number, y: number, w: number, h: number, alpha = 1) => {
                put(this.add.image(x * 32, y * 32, 'office', 'warm_light').setDisplaySize(w * 32, h * 32).setAlpha(alpha).setDepth(-5));
            };
            for (const r of l.rooms.filter((r) => r.floor === this.floor)) {
                put(this.add.tileSprite(r.x * 32, r.y * 32, r.w * 32, r.h * 32, 'office', l.surfaces?.[r.id]?.floor||'oak').setOrigin(0).setDepth(-9));
                const sideDoor=r.door==='left'||r.door==='right';
                const doorX = (sideDoor?(r.door==='left'?r.x+0.5:r.x+r.w-0.5):r.x + Math.floor(r.w / 2) + 0.5) * 32;
                const doorY = (sideDoor?r.y+Math.floor(r.h/2)+0.5:r.door === 'top' ? r.y + 0.5 : r.y + r.h - 0.5) * 32;
                const nameplate = l.width <= 32 || r.w <= 8;
                const labelY = r.door === 'bottom' ? r.y + r.h - 1.6 : r.y + 1.6;
                const text = put(this.add.text(nameplate ? doorX : (r.x + r.w / 2) * 32, nameplate ? doorY : labelY * 32, r.name, {
                    fontFamily: 'monospace', fontSize: nameplate ? '10px' : '15px', color: '#273f3a',
                    fontStyle: 'bold', letterSpacing: nameplate ? 0.5 : 2, align: 'center',
                    padding: {x:0,y:0},
                }).setOrigin(0.5).setDepth(nameplate ? -1.5 : -3));
                if(sideDoor)text.setAngle(-90);
                this.interactive(text,{kind:'room',id:r.id},r.name);
                put(this.add.rectangle(doorX, doorY, sideDoor?10:90,sideDoor?90:10, 0xd5c197, 0.7).setDepth(-2));
                for (const x of [r.x + 1.5, r.x + r.w - 1.5]) {
                    if (l.objects.some((o) => o.floor === this.floor && o.kind === 'window' && x >= o.x && x <= o.x + o.w && Math.abs(o.y - r.y) < 1)) continue;
                    light(x, r.y + 2.2, 5, 4);
                    put(this.add.image(x * 32, (r.y + 0.35) * 32, 'office', 'sconce').setOrigin(0.5, 0)
                        .setDisplaySize(24, 36).setDepth((r.y + 1.5) * 32));
                }
            }
            for (const wall of wallTiles(l, this.floor,this.floorSize())) {
                const material=wallMaterial(l,this.floor,wall.x,wall.y);
                const key=material==='sage'?`wall_${wall.mask}`:`wall_${material}_${wall.mask}`;
                put(this.add.image(wall.x * 32, wall.y * 32, 'office', key).setOrigin(0).setDepth(-1));
                // A shared wall has two room-facing halves, so adjacent rooms
                // retain independently chosen finishes without "last paint wins".
                const adjacent=l.rooms.filter(r=>r.floor===this.floor&&wall.x>=r.x&&wall.x<r.x+r.w&&wall.y>=r.y&&wall.y<r.y+r.h);
                if(adjacent.length>1)for(const r of adjacent){
                    const m=l.surfaces?.[r.id]?.wall||'sage',k=m==='sage'?`wall_${wall.mask}`:`wall_${m}_${wall.mask}`;
                    const face=put(this.add.image(wall.x*32,wall.y*32,'office',k).setOrigin(0).setDepth(-.99));
                    if(wall.y===r.y)face.setCrop(0,16,32,16);
                    else if(wall.y===r.y+r.h-1)face.setCrop(0,0,32,16);
                    else if(wall.x===r.x)face.setCrop(16,0,16,32);
                    else face.setCrop(0,0,16,32);
                }
                // Cast shadows on exposed edges, never at each vertical tile seam.
                if (!(wall.mask&4)) put(this.add.rectangle(wall.x * 32, (wall.y+1) * 32, 32, 4, 0x263e35, 0.16).setOrigin(0).setDepth(-2));
                if (!(wall.mask&2)) put(this.add.rectangle((wall.x+1) * 32, wall.y * 32, 4, 32, 0x263e35, 0.12).setOrigin(0).setDepth(-2));
            }
            const drawObject = (o: OfficeObject) => {
                if(o.kind==='void'||o.kind==='rug') return; // Unbuilt space and retired decorative flooring are not rendered.
                const frameName=o.kind==='chair'?'chair_north_base':o.kind;
                const frame = this.textures.getFrame('office', frameName);
                if (!frame) return;
                const ground = o.kind === 'rug';
                const image = put(this.add.image(o.x * 32, (o.y + o.h) * 32, 'office', frameName).setOrigin(0, 1)
                    .setDisplaySize(o.w * 32, ground || o.kind === 'wall' ? o.h * 32 : o.kind === 'window' ? 48 : frame.realHeight * (o.w * 32 / frame.realWidth))
                    .setDepth(ground ? -8 : (o.y + o.h) * 32 - 15));
                this.furnitureImages.set(o.id,[image]);
                if (o.label || o.seat) {
                    const desk = l.desks.find(d => o.id === `desk-${d.id}` || o.id === `chair-${d.id}`);
                    const owner = desk && state.players.find(p => p.desk_id === desk.id);
                    const label = desk ? `${o.kind === 'chair' ? 'Desk chair' : 'Desk'}${owner ? ` · ${owner.name}` : ''}` : o.label || o.kind.replaceAll('_',' ');
                    this.interactive(image,{kind:'object',id:o.id},label);
                    image.on('pointerover', () => image.setTint(0xe8f4d3))
                        .on('pointerout', () => image.clearTint());
                }
                if(o.kind==='chair') {
                    image.setData('chairWidth',o.w);
                    this.chairBases.set(o.id,image);
                    const front=put(this.add.image(o.x*32,(o.y+o.h)*32,'office','chair_front')
                        .setOrigin(0,1).setDisplaySize(o.w*32,40*o.w)
                        .setDepth((o.y+o.h)*32-6*o.w));
                    this.chairFronts.set(o.id,front);
                    this.furnitureImages.get(o.id)!.push(front);
                }
                if (o.kind === 'elevator') {
                    const scale = o.w * 32 / frame.realWidth;
                    const top = (o.y + o.h) * 32 - frame.realHeight * scale;
                    put(this.add.rectangle(o.x * 32 + 57.5 * scale, top + 40 * scale, 101 * scale, 68 * scale, 0x203b42).setDepth((o.y + o.h) * 32 - 14.5));
                    const left = put(this.add.rectangle(o.x * 32 + 33.5 * scale, top + 40 * scale, 47 * scale, 62 * scale, 0x76968d).setDepth((o.y + o.h) * 32 - 14));
                    const right = put(this.add.rectangle(o.x * 32 + 82 * scale, top + 40 * scale, 46 * scale, 62 * scale, 0x8ca499).setDepth((o.y + o.h) * 32 - 14));
                    left.setData('travel', 18 * scale); right.setData('travel', 18 * scale);
                    this.doors.push(left, right);
                }
                if (o.kind === 'lamp') light(o.x + o.w / 2, o.y + o.h - 0.3, 7, 5);
                if (o.kind === 'window') light(o.x + o.w / 2, o.y + 2, o.w + 2, 5, 0.55);
            };
            for (const o of [...l.objects].sort((a,b) => (a.kind === 'rug' ? -1 : 0) - (b.kind === 'rug' ? -1 : 0))) if (o.floor === this.floor && !gridWall(o)) drawObject(o);
            for (const d of l.desks.filter((d) => d.floor === this.floor)) {
                drawObject({id: `desk-${d.id}`, kind: 'desk', label: 'Desk', floor: d.floor, x: d.x, y: d.y, w: 3, h: 2, solid: true});
                drawObject({id: `chair-${d.id}`, kind: 'chair', label: 'Desk', floor: d.floor, x: d.seat.x - 0.5, y: d.seat.y - 0.5, w: 1, h: 1, solid: false});
                light(d.x + 2.5, d.y + 1.6, 3.5, 3, 0.65);
            }
            const reception = l.rooms.find((r) => r.floor === this.floor && r.id === 'reception');
            if (reception) {
                const signX = (reception.x + reception.w / 2) * 32, signY = (reception.y + reception.h * 0.4) * 32;
                const size = Math.min(20, Math.floor((reception.w - 2) * 32 / 9));
                put(this.add.text(signX, signY, 'ELEVATOR ROBOT', {fontFamily: 'monospace', fontSize: `${size}px`, fontStyle: 'bold', color: '#365d5a', letterSpacing: 1}).setOrigin(0.5).setDepth(-3));
            }
            const size=this.floorSize();
            this.cameras.main.setBounds(size.x*32,size.y*32,size.width * 32,size.height * 32);
            this.constrainCamera();
            if (this.fit) this.map();
            furnisher?.changed();
        }
        texture(a: Avatar): string {
            const key = `avatar-${[a.skin,a.hair,a.hair_color,a.shirt,a.style,a.accessory].join('-')}`;
            if (this.textures.exists(key)) return key;
            const variant = (a.style * 4 + a.hair) * 4 + a.accessory;
            const canvas = document.createElement('canvas');
            canvas.width = 768; canvas.height = 48;
            const ctx = canvas.getContext('2d', {willReadFrequently: true})!;
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(this.textures.get('characters').getSourceImage() as HTMLImageElement, 0, variant * 48, 768, 48, 0, 0, 768, 48);
            const pixels = ctx.getImageData(0, 0, 768, 48);
            const ramps = [
                [['#f1c27d', '#c18b5e', '#ffe0a2'], ramp(SKINS[a.skin] || SKINS[0])],
                [['#50332d', '#302631', '#795047'], ramp(HAIRS[a.hair_color] || HAIRS[0])],
                [['#d95799', '#943864', '#ef89bd'], ramp(SHIRTS[a.shirt] || SHIRTS[0])],
            ] as const;
            const replace = new Map<string, readonly number[]>();
            for (const [from, to] of ramps) from.forEach((color, n) => replace.set(rgb(color).join(','), to[n]));
            for (let i = 0; i < pixels.data.length; i += 4) {
                const color = replace.get(`${pixels.data[i]},${pixels.data[i+1]},${pixels.data[i+2]}`);
                if (color) {pixels.data[i] = color[0]; pixels.data[i+1] = color[1]; pixels.data[i+2] = color[2];}
            }
            ctx.putImageData(pixels, 0, 0);
            this.textures.addSpriteSheet(key, canvas as any, {frameWidth: 32, frameHeight: 48});
            return key;
        }
        setState(next: StateEvent) {
            // Full REST snapshots reset the sequence after a plugin restart.
            const full = next as Snapshot;
            if (!full.layout && next.sequence < state.sequence) return;
            const layoutChanged = full.layout && full.layout.version !== state.layout.version;
            state = {...state, ...next};
            const self = state.players.find((p) => p.user_id === state.self_id);
            if (layoutChanged || (self && self.floor !== this.floor)) this.drawOffice();
            for (const p of state.players.filter((p) => p.floor === this.floor)) {
                let a = this.actors.get(p.user_id);
                if (!a) {
                    const root = this.add.container(p.x * 32, p.y * 32);
                    const shadow = this.add.ellipse(0, 0, 21, 8, 0x1a3c42, 0.25);
                    const sprite = this.add.sprite(0, 4, this.texture(p.avatar), p.direction * 6 + 5).setOrigin(0.5, 1);
                    this.interactive(sprite,{kind:'player',id:p.user_id},p.name);
                    const label = this.add.text(0, -48, p.user_id === state.self_id ? 'You' : p.name, {
                        fontFamily: 'system-ui, sans-serif', fontSize: '12px', color: '#f1e8cc', backgroundColor: '#274a4e',
                        padding: {x: 8, y: 3},
                    }).setOrigin(0.5, 1);
                    const dot = this.add.circle(0, -42, 3, Phaser.Display.Color.HexStringToColor(STATUS[p.status] || STATUS.offline).color);
                    root.add([shadow, sprite, label, dot]);
                    a = {root, sprite, label, dot, shadow, data: p, moving: false};
                    this.actors.set(p.user_id, a);
                }
                a.sprite.setTexture(this.texture(p.avatar));
                a.label.setText(p.user_id === state.self_id ? 'You' : p.name);
                a.dot.setFillStyle(Phaser.Display.Color.HexStringToColor(STATUS[p.status] || STATUS.offline).color);
                a.sprite.setAlpha(furnisher?.active ? .5 : p.status === 'offline' ? 0.48 : 1);
                a.data = p;
            }
            for (const [id, a] of this.actors) if (!state.players.some((p) => p.user_id === id && p.floor === this.floor)) {
                a.root.destroy(); this.actors.delete(id);
            }
            const used = new Set([...this.actors.values()].map((a) => a.sprite.texture.key));
            for (const key of this.textures.getTextureKeys()) {
                if (key.startsWith('avatar-') && !used.has(key)) this.textures.remove(key);
            }
        }
        update(time: number, delta: number) {
            if (paused) return;
            const dt = Math.min(delta, 50) / 1000;
            const camera = this.cameras.main;
            // Empty chairs also need independent near-side depth: a walker
            // behind the backrest must not paint their legs over its upholstery.
            this.chairFronts.forEach(front=>front.setVisible(true));
            this.chairBases.forEach(image=>image.setTexture('office','chair_north_base').setDisplaySize(image.getData('chairWidth')*32,image.getData('chairWidth')*40));
            for (const [id, a] of this.actors) {
                const beforeX = a.root.x, beforeY = a.root.y;
                const self = id === state.self_id;
                let facing = a.data.direction;
                if (self && (dx || dy)) {
                    const len = Math.hypot(dx, dy);
                    const nx = a.root.x / 32 + dx / len * SPEED * dt;
                    const ny = a.root.y / 32 + dy / len * SPEED * dt;
                    if (canWalk(state.layout, this.blocks, nx, a.root.y / 32) &&
                        playerStepClear(state.players,a.data,{x:a.root.x/32,y:a.root.y/32},{x:nx,y:a.root.y/32})) a.root.x = nx * 32;
                    if (canWalk(state.layout, this.blocks, a.root.x / 32, ny) &&
                        playerStepClear(state.players,a.data,{x:a.root.x/32,y:a.root.y/32},{x:a.root.x/32,y:ny})) a.root.y = ny * 32;
                    facing = direction(dx, dy);
                    if (Math.hypot(a.root.x - a.data.x * 32, a.root.y - a.data.y * 32) > 64) {
                        a.root.x = a.data.x * 32; a.root.y = a.data.y * 32;
                    }
                } else {
                    const t = reducedMotion ? 1 : 1 - Math.exp(-delta / 75);
                    a.root.x = Phaser.Math.Linear(a.root.x, a.data.x * 32, t);
                    a.root.y = Phaser.Math.Linear(a.root.y, a.data.y * 32, t);
                }
                a.moving = Math.hypot(a.root.x-beforeX, a.root.y-beforeY) > 0.1;
                const sitting = a.data.posture === 'sitting' && !(self && (dx || dy));
                const pose=seatedPresentation(state.layout,sitting?a.data:{...a.data,posture:'standing'});
                const anchoredChair=pose.chair && Math.hypot(a.root.x-a.data.x*32,a.root.y-a.data.y*32)<6;
                if(anchoredChair) {
                    // Finish the seated arrival on the actual seat, not at a
                    // residual interpolated position beside the fixed backrest.
                    a.root.setPosition(a.data.x*32,a.data.y*32);
                }
                const frame = sitting ? 5 : a.moving ? 1 + Math.floor(time / 125) % 4 : 0;
                a.sprite.setFrame(facing * 6 + frame);
                a.root.setDepth(a.root.y + 2);
                if(pose.chair && anchoredChair) {
                    const base=this.chairBases.get(pose.chair);
                    if(base)a.root.setDepth(Math.max(a.root.depth,base.depth+1));
                }
                a.sprite.x=pose.x;
                a.sprite.y = pose.y + (!a.moving && !sitting && !reducedMotion && a.data.status !== 'offline' ? Math.sin(time / 650) * 0.6 : 0);
                a.shadow.setVisible(!sitting);
                if(pose.chair && a.data.direction!==3) {
                    const chair=this.chairBases.get(pose.chair);
                    if(chair)chair.setTexture('office','chair').setDisplaySize(chair.getData('chairWidth')*32,chair.getData('chairWidth')*32);
                    this.chairFronts.get(pose.chair)?.setVisible(false);
                }
                const labelY=sitting?-38:-48;
                a.label.y=labelY;
                a.label.setVisible(labels && (camera.zoom >= 0.6 || self)).setScale(1 / camera.zoom);
                a.dot.setScale(1 / camera.zoom);
                a.dot.y = labels ? labelY - a.label.height / camera.zoom - 4 : sitting?-32:-42;
            }
            this.constrainCamera();
            const self = this.actors.get(state.self_id);
            const pending=this.pending;
            if(pending) {
                const target=interactionTarget(state,pending.selection);
                if(!self || !target || target.floor!==pending.floor || self.data.floor!==pending.floor ||
                    state.layout.version!==pending.layoutVersion || Date.now()>pending.expires) this.pending=undefined;
                else if(Math.hypot(self.data.x-pending.point.x,self.data.y-pending.point.y)<0.18 &&
                    Math.hypot(self.root.x/32-pending.point.x,self.root.y/32-pending.point.y)<0.25) {
                    this.pending=undefined;
                    if(targetDistance(self.data,target)<=1.3) handlers.select(pending.selection,pending.at);
                    else handlers.error('That target moved away. Click it again to approach.');
                }
            }
            if (this.following && self) camera.centerOn(self.root.x, self.root.y);
            // Update after following so floor coverage never trails a camera jump.
            const width = camera.width / camera.zoom, height = camera.height / camera.zoom;
            const left = Math.floor(camera.scrollX + camera.width / 2 - width / 2) - 32;
            const top = Math.floor(camera.scrollY + camera.height / 2 - height / 2) - 32;
            const backdropWidth = Math.ceil(width) + 64, backdropHeight = Math.ceil(height) + 64;
            if (this.floorUnderlay.width !== backdropWidth || this.floorUnderlay.height !== backdropHeight) {
                this.floorUnderlay.setSize(backdropWidth, backdropHeight);
            }
            if (this.floorUnderlay.x !== left || this.floorUnderlay.y !== top) {
                this.floorUnderlay.setPosition(left, top).setTilePosition(left, top);
            }
            for (const [id, bubble] of this.bubbles) {
                if (bubble.getData('expires') < Date.now()) {
                    bubble.destroy(); this.bubbles.delete(id); continue;
                }
                const actor = this.actors.get(id);
                if (actor) bubble.setPosition(actor.root.x, actor.root.y - 52 - (labels ? actor.label.height+16 : 8) / camera.zoom).setScale(1 / camera.zoom);
            }
        }
        minimumZoom() {
            const c = this.cameras.main;
            const size=this.floorSize();
            return state.layout.building?.floors.some(f=>f.id===this.floor)?
                Math.min(c.width/(size.width*32),c.height/(size.height*32)):
                Math.max(c.width/(size.width*32),c.height/(size.height*32));
        }
        floorSize() {
            return floorBounds(state.layout,this.floor);
        }
        constrainCamera() {
            const c = this.cameras.main;
            const size=this.floorSize();
            c.setBounds(size.x*32,size.y*32,size.width * 32,size.height * 32);
            c.setZoom(Phaser.Math.Clamp(c.zoom, this.minimumZoom(), Math.max(3, this.minimumZoom())));
            c.scrollX = c.clampX(c.scrollX);
            c.scrollY = c.clampY(c.scrollY);
        }
        zoom(amount: number, multiply = false) {
            this.fit = false;
            const c = this.cameras.main;
            c.setZoom(multiply ? c.zoom * amount : c.zoom + amount);
            this.constrainCamera();
        }
        map() {
            this.fit = true;
            this.following = false;
            const c = this.cameras.main;
            c.setZoom(this.minimumZoom());
            this.constrainCamera();
            const size=this.floorSize();
            c.centerOn((size.x+size.width/2)*32,(size.y+size.height/2)*32);
        }
        focus() {
            this.fit = false;
            this.following = true;
            const self = this.actors.get(state.self_id);
            this.cameras.main.setZoom(2.4);
            this.constrainCamera();
            if (self) this.cameras.main.centerOn(self.root.x, self.root.y);
            host.focus();
        }
        bubble(e: SocialEvent) {
            if (e.expires_at < Date.now() || !this.actors.has(e.user_id)) return;
            this.bubbles.get(e.user_id)?.destroy();
            const text = this.add.text(0, -10, e.text, {
                fontFamily: 'system-ui, sans-serif', fontSize: e.kind === 'speech' ? '14px' : '24px',
                color: '#274a4e',
                padding: {x: 12, y: 8}, wordWrap: {width: 220}, align: 'center',
            }).setOrigin(0.5, 1);
            const w=Math.max(44,text.width),h=text.height;
            const shape=this.add.graphics();
            shape.fillStyle(0x102b38,0.18).fillRoundedRect(-w/2+2,-h-8,w,h,10);
            shape.fillStyle(0xf4e9ce,1).lineStyle(1,0x78957d,1);
            shape.fillRoundedRect(-w/2,-h-10,w,h,10).strokeRoundedRect(-w/2,-h-10,w,h,10);
            shape.fillTriangle(-7,-11,7,-11,0,0);
            shape.beginPath().moveTo(-7,-10).lineTo(0,0).lineTo(7,-10).strokePath();
            const bubble=this.add.container(0,0,[shape,text]).setDepth(10000);
            bubble.setData('expires', e.expires_at);
            this.bubbles.set(e.user_id, bubble);
            this.time.delayedCall(Math.min(6000, e.expires_at - Date.now()), () => {
                if (this.bubbles.get(e.user_id) === bubble) this.bubbles.delete(e.user_id);
                bubble.destroy();
            });
        }
        elevator() {
            for (const [i, door] of this.doors.entries()) {
                const travel = Number(door.getData('travel')) || 18;
                this.tweens.add({targets: door, scaleX: 0.12, x: door.x + (i%2 ? travel : -travel), duration: reducedMotion ? 0 : 600, yoyo: true, hold: 1200, ease: 'Sine.easeInOut'});
            }
        }
    }
    const game = new Phaser.Game({
        type: Phaser.CANVAS, parent: host, width: host.clientWidth || 900, height: host.clientHeight || 600,
        backgroundColor: '#c6a078', pixelArt: true, roundPixels: true,
        fps: {target: 30, forceSetTimeOut: false}, audio: {noAudio: true},
        input: {keyboard: false, touch: true, mouse: true}, banner: false, scene: OfficeScene,
        render: {antialias: false, pixelArt: true},
    });
    host.tabIndex = 0;
    const refresh = () => {
        const x = Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft'));
        const y = Number(keys.has('s') || keys.has('arrowdown')) - Number(keys.has('w') || keys.has('arrowup'));
        control(x, y);
    };
    const control = (x: number, y: number) => {if(furnisher?.active){x=0;y=0;}if((x || y) && scene) scene.pending=undefined; dx = Math.sign(x); dy = Math.sign(y); handlers.input(dx, dy);};
    host.addEventListener('keydown', (e) => {
        const key = e.key.toLowerCase();
        if(furnisher?.active&&['arrowup','arrowdown','arrowleft','arrowright','enter','escape'].includes(key)){
            e.preventDefault();e.stopPropagation();
            if(key==='enter')void furnisher.save();
            else if(key==='escape')furnisher.cancel();
            else furnisher.nudge({x:Number(key==='arrowright')-Number(key==='arrowleft'),y:Number(key==='arrowdown')-Number(key==='arrowup')});
            return;
        }
        if (['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright',' '].includes(key)) {
            e.preventDefault(); e.stopPropagation(); keys.add(key); refresh();
        }
    }, {signal});
    host.addEventListener('keyup', (e) => {keys.delete(e.key.toLowerCase()); refresh();}, {signal});
    host.addEventListener('blur', () => {keys.clear(); control(0,0);}, {signal});
    host.addEventListener('wheel', (e) => {
        e.preventDefault();
        scene?.zoom(e.deltaY < 0 ? 1.1 : 0.9, true);
    }, {passive: false, signal});
    host.addEventListener('dragover',e=>{
        if(!furnisher?.active||!e.dataTransfer?.types.includes('application/x-erhq-furniture'))return;
        e.preventDefault();e.dataTransfer.dropEffect='copy';
    },{signal});
    host.addEventListener('drop',e=>{
        if(!furnisher?.active)return;
        const kind=e.dataTransfer?.getData('application/x-erhq-furniture');if(!kind)return;
        e.preventDefault();furnisher.external(kind,e.clientX,e.clientY,host.getBoundingClientRect(),true);
    },{signal});
    host.addEventListener('pointercancel',()=>furnisher?.up(true),{signal});
    const observer = new ResizeObserver(() => {
        if (destroyed) return;
        game.scale.resize(host.clientWidth || 900, host.clientHeight || 600);
        if (scene?.fit) scene.map();
        else scene?.constrainCamera();
    });
    observer.observe(host);
    return {
        update(next) {if (scene) scene.setState(next); else state = {...state, ...next};},
        bubble(e) {scene?.bubble(e);}, control,
        cancelInteraction() {if(scene) scene.pending=undefined;},
        furnish(tool) {if(scene&&tool){scene.pending=undefined;keys.clear();control(0,0);scene.following=false;hidePreview();}furnisher?.configure(tool);},
        furnishingAction(action,id,point) {
            if(action==='place')void furnisher?.save();
            if(action==='cancel')furnisher?.cancel();
            if(action==='select'&&id)furnisher?.choose(id);
            if(action==='nudge'&&point)furnisher?.nudge(point);
            if(action==='remove')void furnisher?.remove();
        },
        zoom(amount) {scene?.zoom(amount);},
        map() {scene?.map();}, focus() {scene?.focus();}, elevator() {scene?.elevator();},
        options(motion, names) {reducedMotion = motion; labels = names;},
        pause(value) {paused = value; keys.clear(); control(0,0); if (value) {hidePreview(); game.loop.sleep();} else game.loop.wake();},
        destroy() {
            destroyed = true; controller.abort(); observer.disconnect();
            furnisher?.destroy();
            hidePreview(); preview.remove();
            game.destroy(true);
            // Phaser normally waits for another frame; a hidden/sleeping tab may
            // never produce it. Complete teardown now when the engine has booted.
            if (game.isBooted) game.step(performance.now(), 0);
        },
    };
}
