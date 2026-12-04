import Phaser from 'phaser';
import type {GameAPI, Snapshot, StateEvent, SocialEvent, Player, GameHandlers, OfficeObject, Avatar} from './types';
import {asset, VERSION} from './api';
import {walls, colliders, canWalk, direction, SPEED, SKINS, SHIRTS, HAIRS, STATUS} from './world';

type Actor = {root: Phaser.GameObjects.Container; sprite: Phaser.GameObjects.Sprite; label: Phaser.GameObjects.Text; dot: Phaser.GameObjects.Arc; shadow: Phaser.GameObjects.Ellipse; data: Player; moving: boolean};
const rgb = (hex: string) => hex.match(/[a-f\d]{2}/gi)!.map((s) => parseInt(s, 16));
export const version = VERSION;
function ramp(hex: string) {
    const base = rgb(hex);
    return [base, base.map((v) => Math.round(v * 0.75)), base.map((v) => Math.min(255, Math.round(v + (255 - v) * 0.25)))];
}

export function createOfficeGame(host: HTMLElement, initial: Snapshot, handlers: GameHandlers): GameAPI {
    let state = initial;
    let scene: OfficeScene;
    let paused = false, reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches, labels = true;
    let destroyed = false;
    const keys = new Set<string>();
    const controller = new AbortController();
    const signal = controller.signal;
    let dx = 0, dy = 0;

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
        bubbles = new Map<string, Phaser.GameObjects.Text>();
        create() {
            scene = this;
            this.drawOffice();
            this.setState(state);
            this.focus();
            this.input.on('pointerdown', (p: Phaser.Input.Pointer, targets: unknown[]) => {
                host.focus();
                if (p.middleButtonDown() || p.rightButtonDown() || keys.has(' ')) {
                    this.dragging = true; this.fit = false; this.following = false; return;
                }
                if (!targets.length) handlers.action({kind: 'walk', x: Math.floor(p.worldX / 32) + 0.5, y: Math.floor(p.worldY / 32) + 0.5});
            });
            this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
                if (this.dragging && p.isDown) {
                    this.fit = false;
                    this.cameras.main.scrollX -= (p.x - p.prevPosition.x) / this.cameras.main.zoom;
                    this.cameras.main.scrollY -= (p.y - p.prevPosition.y) / this.cameras.main.zoom;
                }
            });
            this.input.on('pointerup', () => {this.dragging = false;});
            this.input.on('pointerupoutside', () => {this.dragging = false;});
            this.input.mouse?.disableContextMenu();
            handlers.ready();
        }
        preload() {
            this.load.atlas('office', asset('office.png'), asset('office.json'));
            this.load.image('characters', asset('characters.png'));
            this.load.on('loaderror', () => handlers.error('Office artwork could not be loaded. Close and reopen to retry.'));
        }
        drawOffice() {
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
            const put = <T extends Phaser.GameObjects.GameObject>(o: T) => {this.environment.add(o); return o;};
            // Keep actual flooring beneath every room, hallway and camera edge.
            // The viewport underlay also covers letterboxing and zoomed-out views.
            this.floorUnderlay = put(this.add.tileSprite(0, 0, 32, 32, 'office', 'oak').setOrigin(0).setDepth(-12));
            put(this.add.tileSprite(0, 0, l.width * 32, l.height * 32, 'office', 'oak').setOrigin(0).setDepth(-10));
            const light = (x: number, y: number, w: number, h: number, alpha = 1) => {
                put(this.add.image(x * 32, y * 32, 'office', 'warm_light').setDisplaySize(w * 32, h * 32).setAlpha(alpha).setDepth(-5));
            };
            for (const r of l.rooms.filter((r) => r.floor === this.floor)) {
                put(this.add.tileSprite(r.x * 32, r.y * 32, r.w * 32, r.h * 32, 'office', r.style).setOrigin(0).setDepth(-9));
                const labelY = r.door === 'bottom' ? r.y + r.h - 1.6 : r.y + 1.6;
                const text = put(this.add.text((r.x + r.w / 2) * 32, labelY * 32, r.name, {
                    fontFamily: 'monospace', fontSize: '15px', color: '#625e4c',
                    fontStyle: 'bold', letterSpacing: 2, align: 'center',
                }).setOrigin(0.5).setDepth(-3));
                text.setInteractive({useHandCursor: true}).on('pointerdown', () => handlers.select({kind: 'room', id: r.id}));
                const doorX = (r.x + Math.floor(r.w / 2) + 0.5) * 32;
                const doorY = (r.door === 'top' ? r.y + 0.5 : r.y + r.h - 0.5) * 32;
                put(this.add.rectangle(doorX, doorY, 90, 10, 0xd5c197, 0.7).setDepth(-2));
                for (const x of [r.x + 1.5, r.x + r.w - 1.5]) {
                    if (l.objects.some((o) => o.floor === this.floor && o.kind === 'window' && x >= o.x && x <= o.x + o.w && Math.abs(o.y - r.y) < 1)) continue;
                    light(x, r.y + 2.2, 5, 4);
                    put(this.add.image(x * 32, (r.y + 0.35) * 32, 'office', 'sconce').setOrigin(0.5, 0)
                        .setDisplaySize(24, 36).setDepth((r.y + 1.5) * 32));
                }
            }
            // Textiles are presentation only; saved layouts and collision stay intact.
            for (const o of l.objects.filter((o) => o.floor === this.floor && ['table', 'project_table'].includes(o.kind))) {
                put(this.add.image((o.x + o.w / 2) * 32, (o.y + o.h / 2 + 0.5) * 32, 'office', 'rug')
                    .setDisplaySize((o.w + 2) * 32, (o.h + 3) * 32).setAlpha(0.88).setDepth(-8.5));
            }
            for (const wall of walls(l, this.floor)) {
                for (let y = 0; y < wall.h; y++) for (let x = 0; x < wall.w; x++) {
                    put(this.add.image((wall.x + x) * 32, (wall.y + y) * 32, 'office', 'wall').setOrigin(0).setDepth(-1));
                    put(this.add.rectangle((wall.x + x) * 32, (wall.y + y + 1) * 32, 32, 5, 0x193e44, 0.12).setOrigin(0).setDepth(-2));
                }
            }
            const drawObject = (o: OfficeObject) => {
                const frame = this.textures.getFrame('office', o.kind);
                if (!frame) return;
                const ground = o.kind === 'rug';
                const image = put(this.add.image(o.x * 32, (o.y + o.h) * 32, 'office', o.kind).setOrigin(0, 1)
                    .setDisplaySize(o.w * 32, o.kind === 'window' ? 48 : frame.realHeight * (o.w * 32 / frame.realWidth))
                    .setDepth(ground ? -8 : (o.y + o.h) * 32 - 15));
                if (o.label || o.seat) {
                    image.setInteractive({useHandCursor: true})
                        .on('pointerdown', () => handlers.select({kind: 'object', id: o.id}))
                        .on('pointerover', () => image.setTint(0xe8f4d3))
                        .on('pointerout', () => image.clearTint());
                }
                if (o.kind === 'elevator') {
                    put(this.add.rectangle((o.x + 1.8) * 32, (o.y + 0.8) * 32, 95, 62, 0x203b42).setDepth((o.y + o.h) * 32 - 14.5));
                    const left = put(this.add.rectangle((o.x + 1) * 32, (o.y + 0.83) * 32, 42, 58, 0x76968d).setDepth((o.y + o.h) * 32 - 14));
                    const right = put(this.add.rectangle((o.x + 2.5) * 32, (o.y + 0.83) * 32, 42, 58, 0x8ca499).setDepth((o.y + o.h) * 32 - 14));
                    this.doors.push(left, right);
                }
                if (o.kind === 'lamp') light(o.x + o.w / 2, o.y + o.h - 0.3, 7, 5);
                if (o.kind === 'window') light(o.x + o.w / 2, o.y + 2, o.w + 2, 5, 0.55);
            };
            for (const o of [...l.objects].sort((a,b) => (a.kind === 'rug' ? -1 : 0) - (b.kind === 'rug' ? -1 : 0))) if (o.floor === this.floor) drawObject(o);
            for (const d of l.desks.filter((d) => d.floor === this.floor)) {
                drawObject({id: `desk-${d.id}`, kind: 'desk', label: 'Desk', floor: d.floor, x: d.x, y: d.y, w: 3, h: 2, solid: true});
                drawObject({id: `chair-${d.id}`, kind: 'chair', label: 'Desk', floor: d.floor, x: d.seat.x - 0.5, y: d.seat.y - 0.5, w: 1, h: 1, solid: false});
                light(d.x + 2.5, d.y + 1.6, 3.5, 3, 0.65);
            }
            put(this.add.text(25.5 * 32, 6.1 * 32, 'ELEVATOR ROBOT', {fontFamily: 'monospace', fontSize: '20px', fontStyle: 'bold', color: '#365d5a', letterSpacing: 2}).setOrigin(0.5).setDepth(-3));
            put(this.add.text(25.5 * 32, 6.8 * 32, 'GOOD PEOPLE. GOOD SOFTWARE.', {fontFamily: 'monospace', fontSize: '10px', color: '#7d7760'}).setOrigin(0.5).setDepth(-3));
            this.cameras.main.setBounds(0, 0, l.width * 32, l.height * 32);
            this.cameras.main.useBounds = false;
            if (this.fit) this.map();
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
                    sprite.setInteractive({useHandCursor: true}).on('pointerdown', () => handlers.select({kind: 'player', id: p.user_id}));
                    const label = this.add.text(0, -48, `${p.name}${p.user_id === state.self_id ? ' · you' : ''}`, {
                        fontFamily: 'system-ui, sans-serif', fontSize: '12px', color: '#f1e8cc', backgroundColor: '#274a4e',
                        padding: {x: 8, y: 3},
                    }).setOrigin(0.5, 1);
                    const dot = this.add.circle(0, -42, 3, Phaser.Display.Color.HexStringToColor(STATUS[p.status] || STATUS.offline).color);
                    root.add([shadow, sprite, label, dot]);
                    a = {root, sprite, label, dot, shadow, data: p, moving: false};
                    this.actors.set(p.user_id, a);
                }
                a.sprite.setTexture(this.texture(p.avatar));
                a.label.setText(`${p.name}${p.user_id === state.self_id ? ' · you' : ''}`);
                a.dot.setFillStyle(Phaser.Display.Color.HexStringToColor(STATUS[p.status] || STATUS.offline).color);
                a.sprite.setAlpha(p.status === 'offline' ? 0.48 : 1);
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
            for (const [id, a] of this.actors) {
                const beforeX = a.root.x, beforeY = a.root.y;
                const self = id === state.self_id;
                let facing = a.data.direction;
                if (self && (dx || dy)) {
                    const len = Math.hypot(dx, dy);
                    const nx = a.root.x / 32 + dx / len * SPEED * dt;
                    const ny = a.root.y / 32 + dy / len * SPEED * dt;
                    if (canWalk(state.layout, this.blocks, nx, a.root.y / 32)) a.root.x = nx * 32;
                    if (canWalk(state.layout, this.blocks, a.root.x / 32, ny)) a.root.y = ny * 32;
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
                const frame = sitting ? 5 : a.moving ? 1 + Math.floor(time / 125) % 4 : 0;
                a.sprite.setFrame(facing * 6 + frame);
                a.root.setDepth(a.root.y + 1);
                a.sprite.y = 4 + (!a.moving && !sitting && !reducedMotion && a.data.status !== 'offline' ? Math.sin(time / 650) * 0.6 : 0);
                a.label.setVisible(labels && (camera.zoom >= 0.6 || self)).setScale(1 / camera.zoom);
                a.dot.setScale(1 / camera.zoom);
                a.dot.y = labels ? -48 - a.label.height / camera.zoom - 4 : -42;
            }
            const self = this.actors.get(state.self_id);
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
                if (actor) bubble.setPosition(actor.root.x, actor.root.y - 85 / camera.zoom).setScale(1 / camera.zoom);
            }
        }
        map() {
            this.fit = true;
            this.following = false;
            const c = this.cameras.main;
            c.useBounds = false; // Center maps smaller than the available viewport too.
            c.setZoom(Math.min(c.width / (state.layout.width * 32 + 48), c.height / (state.layout.height * 32 + 48)));
            c.centerOn(state.layout.width * 16, state.layout.height * 16);
        }
        focus() {
            this.fit = false;
            this.following = true;
            const self = this.actors.get(state.self_id);
            this.cameras.main.setZoom(2.4);
            if (self) this.cameras.main.centerOn(self.root.x, self.root.y);
            host.focus();
        }
        bubble(e: SocialEvent) {
            if (e.expires_at < Date.now() || !this.actors.has(e.user_id)) return;
            this.bubbles.get(e.user_id)?.destroy();
            const text = this.add.text(0, 0, e.text, {
                fontFamily: 'system-ui, sans-serif', fontSize: e.kind === 'speech' ? '14px' : '24px',
                color: '#274a4e', backgroundColor: '#f4e9ce',
                padding: {x: 12, y: 8}, wordWrap: {width: 220}, align: 'center',
            }).setOrigin(0.5, 1).setDepth(10000);
            text.setData('expires', e.expires_at);
            this.bubbles.set(e.user_id, text);
            this.time.delayedCall(Math.min(6000, e.expires_at - Date.now()), () => {
                if (this.bubbles.get(e.user_id) === text) this.bubbles.delete(e.user_id);
                text.destroy();
            });
        }
        elevator() {
            for (const [i, door] of this.doors.entries()) {
                this.tweens.add({targets: door, scaleX: 0.12, x: door.x + (i%2 ? 18 : -18), duration: reducedMotion ? 0 : 600, yoyo: true, hold: 1200, ease: 'Sine.easeInOut'});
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
    const control = (x: number, y: number) => {dx = Math.sign(x); dy = Math.sign(y); handlers.input(dx, dy);};
    host.addEventListener('keydown', (e) => {
        const key = e.key.toLowerCase();
        if (['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright',' '].includes(key)) {
            e.preventDefault(); e.stopPropagation(); keys.add(key); refresh();
        }
        if (key === 'e' && !e.repeat) {
            const self = state.players.find((p) => p.user_id === state.self_id);
            if (self) {
                const near = state.layout.objects.filter((o) => o.floor === self.floor && o.label)
                    .sort((a,b) => Math.hypot(a.x+a.w/2-self.x,a.y+a.h-self.y)-Math.hypot(b.x+b.w/2-self.x,b.y+b.h-self.y))[0];
                if (near && Math.hypot(near.x+near.w/2-self.x,near.y+near.h-self.y) < 4) handlers.select({kind: 'object', id: near.id});
            }
        }
    }, {signal});
    host.addEventListener('keyup', (e) => {keys.delete(e.key.toLowerCase()); refresh();}, {signal});
    host.addEventListener('blur', () => {keys.clear(); control(0,0);}, {signal});
    host.addEventListener('wheel', (e) => {
        e.preventDefault();
        if (scene) {scene.fit = false; scene.cameras.main.setZoom(Phaser.Math.Clamp(scene.cameras.main.zoom * (e.deltaY < 0 ? 1.1 : 0.9), 0.3, 3));}
    }, {passive: false, signal});
    const observer = new ResizeObserver(() => {
        if (destroyed) return;
        game.scale.resize(host.clientWidth || 900, host.clientHeight || 600);
        if (scene?.fit) scene.map();
    });
    observer.observe(host);
    return {
        update(next) {if (scene) scene.setState(next); else state = {...state, ...next};},
        bubble(e) {scene?.bubble(e);}, control,
        zoom(amount) {if (scene) {scene.fit = false; scene.cameras.main.setZoom(Phaser.Math.Clamp(scene.cameras.main.zoom + amount, 0.3, 3));}},
        map() {scene?.map();}, focus() {scene?.focus();}, elevator() {scene?.elevator();},
        options(motion, names) {reducedMotion = motion; labels = names;},
        pause(value) {paused = value; keys.clear(); control(0,0); if (value) game.loop.sleep(); else game.loop.wake();},
        destroy() {
            destroyed = true; controller.abort(); observer.disconnect();
            game.destroy(true);
            // Phaser normally waits for another frame; a hidden/sleeping tab may
            // never produce it. Complete teardown now when the engine has booted.
            if (game.isBooted) game.step(performance.now(), 0);
        },
    };
}
