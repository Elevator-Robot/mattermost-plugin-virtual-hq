import type {Avatar} from './types';
import {SKINS, HAIRS, SHIRTS} from './world';
const rgb = (hex: string) => hex.match(/[a-f\d]{2}/gi)!.map((s) => parseInt(s, 16));
export function paintAvatar(canvas: HTMLCanvasElement, image: HTMLImageElement, avatar: Avatar) {
    const ctx = canvas.getContext('2d', {willReadFrequently: true})!;
    canvas.width = 32; canvas.height = 48;
    ctx.imageSmoothingEnabled = false;
    const variant = (avatar.style * 4 + avatar.hair) * 4 + avatar.accessory;
    ctx.drawImage(image, 0, variant * 48, 32, 48, 0, 0, 32, 48);
    const data = ctx.getImageData(0, 0, 32, 48);
    const replace = new Map<string, number[]>();
    [
        {colors: ['#f1c27d', '#c18b5e', '#ffe0a2'], to: SKINS[avatar.skin]},
        {colors: ['#50332d', '#302631', '#795047'], to: HAIRS[avatar.hair_color]},
        {colors: ['#d95799', '#943864', '#ef89bd'], to: SHIRTS[avatar.shirt]},
    ].forEach(({colors, to}) => {
        const base = rgb(to);
        const ramps = [base, base.map((v) => Math.round(v*0.75)), base.map((v) => Math.min(255, Math.round(v+(255-v)*0.25)))];
        colors.forEach((c, i) => replace.set(rgb(c).join(','), ramps[i]));
    });
    for (let i=0; i<data.data.length; i+=4) {
        const color = replace.get(`${data.data[i]},${data.data[i+1]},${data.data[i+2]}`);
        if (color) {data.data[i]=color[0]; data.data[i+1]=color[1]; data.data[i+2]=color[2];}
    }
    ctx.putImageData(data, 0, 0);
}
