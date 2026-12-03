import type {Layout, OfficeObject} from './types';
export const SPEED = 3.6;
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
export function csrfHeaders(): Record<string, string> {
    const value = typeof document === 'undefined' ? '' : document.cookie.split('; ').find((s) => s.startsWith('MMCSRF='))?.slice(7) || '';
    return {'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest', ...(value ? {'X-CSRF-Token': decodeURIComponent(value)} : {})};
}
