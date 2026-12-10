"""Original pixel artwork for Elevator Robot. MIT. Deterministic; no downloads/editor."""
from pathlib import Path
from PIL import Image, ImageDraw
import json
import math
import random

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets"
RNG = random.Random(20261203)
C = {
    "ink": "#243c43", "deep": "#254f53", "teal": "#477d79", "mint": "#91bfa0",
    "cream": "#ede2c5", "light": "#faf0d6", "gold": "#d9ac68", "wood": "#b67e55",
    "wood_dark": "#855b48", "blue": "#8fb3b7", "slate": "#536971",
}
sprites = {}


def canvas(name, w, h):
    im = Image.new("RGBA", (w, h))
    sprites[name] = im
    return im, ImageDraw.Draw(im)


def box(d, rect, fill, outline=None, width=1):
    d.rectangle(tuple(round(v) for v in rect), fill=fill, outline=outline, width=width)


def panel(d, x, y, w, h, color, light=None, dark=None):
    box(d, (x, y, x+w-1, y+h-1), color, C["ink"], 2)
    if light:
        d.line((x+2, y+2, x+w-3, y+2), fill=light, width=2)
    if dark:
        d.line((x+2, y+h-3, x+w-3, y+h-3), fill=dark, width=2)


def mug(d, x, y):
    box(d, (x, y, x+6, y+7), C["light"], C["ink"])
    d.line((x+7, y+2, x+9, y+2, x+9, y+5, x+7, y+5), C["light"])
    box(d, (x+1, y, x+5, y+1), "#664938")


def plant(d, x, y, scale=1):
    def r(a, color): box(d, [x+v*scale if i%2 == 0 else y+v*scale for i,v in enumerate(a)], color)
    r((5, 18, 18, 20), "#e3ba82")
    r((6, 21, 17, 29), "#b37e5d")
    r((8, 29, 15, 30), C["ink"])
    d.line((x+12*scale, y+20*scale, x+11*scale, y+3*scale), "#315b50", max(1, scale*2))
    for a in [(2,6,10,12),(11,2,17,8),(13,9,22,14),(3,13,11,18),(11,13,19,18)]:
        r(a, "#477d5a")
        r((a[0],a[1],a[2]-2,a[1]+2), "#7ca56a")


# Grain and offset joints make the floors actual pixel tiles, not flat fills.
for name in ["oak", "slate", "tile", "carpet"]:
    im, d = canvas(name, 32, 32)
    if name == "oak":
        box(d, (0,0,31,31), "#c6a078")
        for y in (0, 8, 16, 24):
            box(d, (0,y,31,y), "#ae8866")
            box(d, (0,y+1,31,y+1), "#d6b48a")
            x = 8 if y % 16 else 23
            d.line((x,y,x,y+7), "#ad8f70")
            for _ in range(4):
                xx = RNG.randrange(29)
                d.line((xx,y+RNG.randrange(3,7),min(xx+RNG.randrange(2,8),31),y+5), "#bb9570")
    elif name == "slate":
        box(d, (0,0,31,31), "#92947d")
        for y in range(0,32,4):
            d.line((0,y,31,y), "#989a82")
        d.line((0,31,31,31), "#898c75")
        d.line((31,0,31,31), "#8c8f77")
        for _ in range(18):
            x,y = RNG.randrange(32),RNG.randrange(32)
            d.point((x,y), "#aaab90")
    elif name == "carpet":
        box(d, (0,0,31,31), "#713044")
        for y in range(0,32,4):
            d.line((0,y,31,y), "#7b384b")
            for x in range((y//4)%2,32,4):
                d.point((x,y+1), "#8b4656")
                d.point((x+1,y+2), "#602b3c")
    else:
        box(d, (0,0,31,31), "#b5a48a")
        for y in (0,16):
            for x in (0,16):
                box(d, (x,y,x+15,y+15), "#bdad91")
                box(d, (x+1,y+1,x+14,y+14), "#ddd0b3")
                d.line((x+2,y+2,x+13,y+2), "#ece0c3")

def wall_mask(mask):
    for a,b,diagonal in ((1,2,16),(2,4,32),(4,8,64),(8,1,128)):
        if not (mask&a and mask&b):
            mask &= ~diagonal
    return mask


# Connected, beveled cutaway walls. Highlights/shadows follow exposed edges;
# no trim is painted across a continuing vertical or horizontal run.
for mask in sorted({wall_mask(m) for m in range(256)}):
    im,d = canvas(f"wall_{mask}",32,32)
    for y in range(32):
        for x in range(32):
            n,e,s,w = y+1,32-x,32-y,x+1
            lit=min(n if not mask&1 else 99,w if not mask&8 else 99)
            shade=min(e if not mask&2 else 99,s if not mask&4 else 99)
            for a,b,diagonal,dx,dy,side in (
                (1,2,16,e,n,"mixed"),(2,4,32,e,s,"shade"),
                (4,8,64,w,s,"mixed"),(8,1,128,w,n,"lit"),
            ):
                if mask&a and mask&b and not mask&diagonal:
                    distance=max(dx,dy)
                    if side=="lit" or (side=="mixed" and dx>dy):
                        lit=min(lit,distance)
                    else:
                        shade=min(shade,distance)
            color="#778d7a"
            if min(lit,shade)==1:
                color="#354f46"
            elif shade<=6 and shade<=lit:
                color="#426456" if shade<5 else "#607c67"
            elif lit<=5:
                color="#ddd0a6" if lit<4 else "#b7b594"
            d.point((x,y),color)
sprites["wall"]=sprites["wall_0"]

# Optional room finishes retain the same connected wall masks and collision.
im,d=canvas("linen",32,32)
box(d,(0,0,31,31),"#c5bda5")
for yy in range(32):
    for xx in range(32):
        if (xx+yy*3)%7==0:d.point((xx,yy),"#b2ab95")
        elif (xx*3+yy)%5==0:d.point((xx,yy),"#d6cdb3")
wall_palettes={
    "cream":["#d4c6a7","#6f685b","#91856f","#b0a187","#f2e5c9","#e3d5b8"],
    "brick":["#ba836b","#614d46","#865c4e","#a46e58","#e7bd99","#cf9c7e"],
    "stone":["#8197a2","#354f5b","#536b78","#6c828d","#cad8d3","#a5b9bb"],
}
original=["#778d7a","#354f46","#426456","#607c67","#ddd0a6","#b7b594"]
for material,colors in wall_palettes.items():
    lookup={tuple(bytes.fromhex(a[1:])):tuple(bytes.fromhex(b[1:]))+(255,) for a,b in zip(original,colors)}
    for mask in sorted({wall_mask(m) for m in range(256)}):
        im,d=canvas(f"wall_{material}_{mask}",32,32)
        source=sprites[f"wall_{mask}"]
        for yy in range(32):
            for xx in range(32):
                pixel=source.getpixel((xx,yy))
                color=lookup[pixel[:3]]
                if pixel[:3]==(119,141,122):
                    if material=="brick" and (yy%8==0 or (xx+(8 if yy//8%2 else 0))%16==0):
                        color=(164,141,119,255)
                    elif material=="stone" and (yy%16==0 or (xx+(12 if yy//16%2 else 0))%24==0):
                        color=(103,124,132,255)
                d.point((xx,yy),color)

im,d=canvas("desk",96,64)
panel(d,4,10,88,46,"#c58e5b","#e7b779","#966c4c")
for x in (9,82):
    panel(d,x,48,6,15,C["wood_dark"])
for y in (16,24,42):
    d.line((9,y,86,y), "#b68157")
panel(d,23,1,44,29,C["ink"],"#5e7881")
box(d,(27,5,62,23),"#477b89")
box(d,(29,7,60,9),"#83c9b8")
for n in range(5):
    d.line((30,12+n*2,40+(n*5)%15,12+n*2), ["#d9c78c","#86acaf","#8bd0b6"][n%3])
box(d,(42,28,49,32),C["ink"])
box(d,(36,32,55,34),C["ink"])
panel(d,25,37,39,10,"#dfd7b7","#f3e5c6")
for x in range(28,62,4):
    for y in (40,44): d.point((x,y), C["slate"])
box(d,(68,38,73,45),"#ece3c4",C["wood_dark"])
box(d,(8,17,18,26),"#e8ce7f")
d.line((10,20,15,20),"#c39f67")
mug(d,78,28)
# A small brass task lamp, kept inside the original desk footprint.
d.line((82,24,82,11,76,8), "#ead19a", 2)
d.polygon([(71,7),(79,7),(82,13),(68,13)], fill="#e7bd73", outline="#775c49")
box(d,(71,13,79,14),"#fff0b6")
box(d,(78,24,87,26),"#a4855e",C["ink"])

def chair_wheels(d, y):
    # Short gas lift, five angled spokes and discrete casters—not a long T bar.
    d.ellipse((5,y+1,27,y+6),fill=(25,48,44,45))
    box(d,(14,y-6,17,y+1),"#36595b",C["ink"])
    d.line((15,y-5,15,y), "#71958a")
    for end in ((7,y+3),(25,y+3),(10,y-2),(22,y-2),(16,y+5)):
        d.line((16,y,end[0],end[1]), C["ink"],2)
    for x,cy in ((6,y+3),(24,y+3),(9,y-2),(21,y-2),(15,y+5)):
        box(d,(x,cy,x+2,cy+1),"#243c43")
        d.point((x,cy),"#567e79")

im,d=canvas("chair",32,32)
chair_wheels(d,25)
panel(d,6,1,21,15,"#567e79","#88a59a","#36595b")
panel(d,5,15,23,11,"#71958a","#9fb5a0","#436c67")
d.line((3,12,3,21,6,21), C["ink"],2)
d.line((29,12,29,21,27,21), C["ink"],2)
# North-facing chair: the seat points toward the monitor and the tall back is
# on the camera side. Its separate foreground hides the occupant's back, not
# their head. The south-facing chair above retains its far-side backrest.
north_base,nd=canvas("chair_north_base",32,40)
chair_wheels(nd,32)
panel(nd,5,9,23,13,"#71958a","#9fb5a0","#436c67")
front,fd=canvas("chair_front",32,40)
panel(fd,6,8,21,21,"#36595b","#88a59a","#25474a")
panel(fd,9,11,15,13,"#567e79","#71958a","#436c67")
fd.line((2,18,2,27,6,27),C["ink"],2)
fd.line((29,18,29,27,26,27),C["ink"],2)
north,nd=canvas("chair_north",32,40)
north.alpha_composite(north_base)
north.alpha_composite(front)

im,d=canvas("plant",32,64)
plant(d,1,1,1)
plant(d,4,11,1)
panel(d,9,43,17,15,"#ba8266","#e1b389","#946a55")
box(d,(7,41,28,44),"#e5bc8e",C["ink"])
d.line((12,48,12,54),"#ce9a76")

im,d=canvas("table",224,96)
for x in (15,195): panel(d,x,60,10,30,C["wood_dark"])
panel(d,1,6,222,70,"#c89b6b","#ebc58c","#936e51")
for x in range(9,215,9): d.line((x,12,x,65), "#bf905f")
panel(d,82,20,56,32,"#445e64","#6a8383")
box(d,(88,24,131,46),"#8ab6af")
for x in (28,165):
    panel(d,x,25,25,20,"#ede6ca","#fff5da")
    d.line((x+4,30,x+18,30), "#9cb8ab",2)
mug(d,61,23)
mug(d,151,40)
box(d,(98,58,126,63),C["gold"])

im,d=canvas("reception",192,64)
panel(d,2,12,188,48,"#376b68","#91b69c","#264e51")
panel(d,0,0,192,25,"#d6aa76","#f0d09b","#a77955")
for x in range(12,181,14): d.line((x,29,x,56), "#467b73")
panel(d,71,29,48,25,"#254f53","#6c9d8a")
box(d,(81,35,85,42),"#f1ce86")
box(d,(106,35,110,42),"#f1ce86")
d.line((88,46,102,46),"#9acfaf",2)
panel(d,129,2,31,18,C["ink"],"#719993")
box(d,(134,5,155,14),"#85c6b0")
plant(d,10,-9)
mug(d,49,7)
box(d,(166,9,180,15),"#eadba8",C["wood_dark"])

im,d=canvas("elevator",128,80)
panel(d,0,0,128,78,"#8b9d96","#c9d1b9","#48696b")
panel(d,7,6,101,68,C["ink"])
panel(d,10,9,47,62,"#71928f","#a2b4a3","#45676b")
panel(d,59,9,46,62,"#7f9e96","#afbeaa","#537878")
d.line((17,16,17,62),"#9bb1a2",2)
d.line((98,16,98,62),"#b5c2aa",2)
box(d,(112,29,121,48), C["deep"])
d.polygon([(114,35),(119,35),(116,31)],fill="#e4c082")
d.polygon([(114,41),(119,41),(116,45)],fill="#91cfad")
box(d,(44,0,76,10),C["ink"])
box(d,(56,2,62,7),"#e5cd83")
d.line((3,75,124,75),"#d7d4b6",2)

im,d=canvas("sofa",160,64)
panel(d,4,4,152,51,"#a47762","#d0aa86","#72574e")
for x in (17,61,105):
    panel(d,x,10,39,25,"#c5967a","#dfb995","#a87964")
    panel(d,x,35,39,23,"#cba386","#e2c3a0","#a98068")
panel(d,0,24,15,37,"#a97c65","#d5ad87","#785d50")
panel(d,145,24,15,37,"#a97c65","#d5ad87","#785d50")
box(d,(16,60,21,63),C["ink"])
box(d,(137,60,142,63),C["ink"])
panel(d,27,15,20,19,"#d9b883","#f0d29a")
d.line((31,20,42,28),"#be916a",2)
# Folded woven throw and a second, muted green cushion.
panel(d,113,16,23,19,"#879780","#b4bba0","#657761")
box(d,(69,18,92,53),"#ded0ac")
for y in range(20,53,4):
    d.line((70,y,91,y),"#c3b28e")
for x in range(71,92,4):
    d.line((x,19,x,54),"#eae0c3")
    d.line((x,54,x,57),"#eae0c3")

im,d=canvas("rug",224,128)
box(d,(0,0,223,127),"#492737")
box(d,(5,5,218,122),"#c4a475")
box(d,(9,9,214,118),"#59283b")
box(d,(13,13,210,114),"#783347")
for y in range(18,115,9):
    for x in range(18,210,12):
        d.line((x,y,x+3,y+3,x+6,y),"#b5787b")
for x in (42,88,134,180):
    d.polygon([(x,43),(x+17,63),(x,83),(x-17,63)],fill="#e0c49c")
    d.polygon([(x,51),(x+10,63),(x,75),(x-10,63)],fill="#798774")
    d.line((x,57,x,69),"#c9ba90",2)
for x in range(2,224,5):
    d.line((x,0,x,3),"#e0c69c")
    d.line((x,124,x,127),"#e0c69c")

im,d=canvas("coffee",128,80)
panel(d,0,33,128,44,"#b28b67","#dfbb8b","#795d4a")
for x in (4,47,90):
    panel(d,x,46,36,28,"#bd9c74","#d6b58b")
    box(d,(x+26,50,x+29,53),C["ink"])
panel(d,19,0,57,42,"#526e70","#9aaea0","#2d4e55")
panel(d,25,5,27,12,C["ink"])
box(d,(29,8,48,11),"#9bc29a")
box(d,(62,8,67,14),"#d9c079")
box(d,(32,20,61,35),C["ink"])
box(d,(39,21,45,25),"#bfc5ae")
mug(d,39,27)
panel(d,84,7,28,28,"#d7d2b2","#f1e8c9")
box(d,(88,11,107,27),"#876650")
mug(d,4,24)
mug(d,111,26)

im,d=canvas("coffee_table",96,32)
panel(d,3,2,90,23,"#b78360","#e0b686","#815d4c")
for x in (8,81): box(d,(x,25,x+5,31),C["ink"])
mug(d,18,4)
panel(d,48,7,25,10,"#d1d9b8")

im,d=canvas("project_table",256,96)
panel(d,1,5,254,72,"#b78a66","#e6bb87","#7d6251")
for x in (14,237): panel(d,x,75,8,18,C["wood_dark"])
for x,y in [(16,18),(105,31),(179,13)]:
    panel(d,x,y,49,32,"#e4debf","#fcf0d0")
    for n in range(4): d.line((x+5,y+6+n*5,x+38,y+6+n*5), "#96ac9d")
for x,y in [(78,15),(165,48),(229,35)]:
    box(d,(x,y,x+12,y+11),"#e4bc71")
    d.line((x+3,y+4,x+8,y+4),"#ad8863")
mug(d,139,17)
box(d,(23,61,73,65),"#507c7a")
d.line((22,60,76,60),"#b0c4a5")

for name in ("board","whiteboard"):
    im,d=canvas(name,160,64 if name=="board" else 40)
    height=im.height
    panel(d,0,0,160,height-7,"#886648","#c0a074","#4f4940")
    box(d,(5,5,154,height-13),"#ece6c9" if name=="whiteboard" else "#be9e75")
    for x,y,col in [(15,11,"#e5cd83"),(46,13,"#a7c2a4"),(82,10,"#e0a487"),(119,14,"#b3c6bc")]:
        box(d,(x,y,x+21,y+15),col)
        d.line((x+4,y+5,x+15,y+5),"#7e8678")
        d.line((x+4,y+9,x+11,y+9),"#8f9884")
    if name=="board":
        d.line((36,36,55,44,84,36,113,45,140,37),"#628e86",2)
    box(d,(8,height-7,151,height-4),C["wood_dark"])

im,d=canvas("shelf",96,80)
panel(d,0,0,96,77,"#a47c59","#dfb383","#72543f")
for y in (8,37):
    box(d,(6,y,89,y+26),"#5d5144")
    for x in range(10,85,8):
        color=RNG.choice(["#7caaa0","#cba76d","#b87e67","#99a69c","#c1c2a3"])
        h=RNG.randrange(14,24)
        panel(d,x,y+25-h,6,h,color)
        d.line((x+2,y+28-h,x+3,y+28-h),"#e1d4af")
    d.line((6,y+27,89,y+27),"#d4ac79",2)
box(d,(4,74,11,79),C["ink"])
box(d,(84,74,91,79),C["ink"])

im,d=canvas("window",128,64)
panel(d,0,0,128,59,"#d1c5a5","#f5e7c6","#617c78")
box(d,(6,6,121,48),"#c5a49b")
box(d,(6,6,121,24),"#948a9b")
for x in range(7,120,9):
    h=RNG.randrange(4,18)
    box(d,(x,48-h,x+7,48),"#66757a")
    if x%3: box(d,(x+2,50-h,x+3,52-h),"#f0ce8d")
d.polygon([(12,8),(43,8),(12,39)],fill="#d0b7ad")
d.polygon([(73,8),(94,8),(73,29)],fill="#c9b2ae")
# Linen curtains and tiny brass tiebacks.
for left in (5,110):
    box(d,(left,5,left+11,47),"#c6987c")
    for dx in (2,6,10):
        d.line((left+dx,7,left+dx,44),"#e0b99a")
    box(d,(left,33,left+11,35),"#ac8b61")
box(d,(61,4,65,51),"#ded5b4")
box(d,(4,49,123,55),"#ebe0bf")
box(d,(0,56,127,62),"#8b9988")

im,d=canvas("lamp",32,80)
d.ellipse((4,65,29,77),fill="#314e53")
box(d,(15,24,18,68),"#c5b786",C["ink"])
d.polygon([(8,2),(25,2),(31,23),(1,23)],fill="#f0d59a",outline=C["ink"])
d.line((5,24,28,24),"#aa8b66",2)
d.line((12,4,7,19),"#fff1c4",2)

im,d=canvas("sconce",32,48)
panel(d,12,3,8,29,"#a7865b","#d8bb84","#705c49")
d.polygon([(8,7),(24,7),(29,24),(3,24)],fill="#e7c68d",outline="#6d6150")
d.line((6,24,26,24),"#fff0b9",2)
box(d,(13,33,19,36),"#c5a572")

# Static, pixel-stepped light falloff. No flicker or expensive frame effects.
im,d=canvas("warm_light",128,128)
for radius in range(63,0,-2):
    alpha=round(45*(1-radius/64)**1.6)
    d.ellipse((64-radius,64-radius,64+radius,64+radius),fill=(255,214,139,alpha))

im,d=canvas("robot",32,64)
d.ellipse((3,55,29,62),fill="#274b4e")
panel(d,6,29,21,25,"#608f89","#b4ccb0","#355e64")
panel(d,2,9,28,25,"#d7c79d","#f5e2b6","#8f9c87")
box(d,(8,17,12,22),"#33595e")
box(d,(21,17,25,22),"#33595e")
d.line((12,27,21,27),"#648f82",2)
d.line((15,2,15,9),"#98b6a1",2)
box(d,(13,0,18,3),"#e1b775")
box(d,(1,35,5,46),"#a5b7a0")
box(d,(28,35,31,46),"#a5b7a0")
box(d,(9,54,13,59),C["ink"])
box(d,(21,54,25,59),C["ink"])
box(d,(13,39,22,45),"#e4c483")

im,d=canvas("arcade",64,80)
panel(d,5,0,54,75,"#3c6970","#91aca0","#223e47")
panel(d,9,4,46,10,"#c3a16b","#ecd18f")
panel(d,11,18,42,34,C["ink"])
box(d,(15,22,48,46),"#325961")
d.polygon([(20,42),(27,32),(32,39),(43,27)],fill="#94c59c")
for x,y in [(22,25),(40,36),(36,24)]: box(d,(x,y,x+2,y+2),"#e9cc80")
panel(d,1,52,62,13,"#a28b67","#ddbc83")
box(d,(16,53,19,59),"#324f57")
d.ellipse((30,55,35,59),fill="#de9b7a")
d.ellipse((42,55,47,59),fill="#8ec0a3")
box(d,(21,68,43,71),C["ink"])

# Pack an ordinary Phaser atlas; no editor or proprietary format needed.
sheet=Image.new("RGBA",(1024,1024))
frames={}
x=y=row_h=0
for name,im in sprites.items():
    if x+im.width>1024:
        x=0; y+=row_h+2; row_h=0
    sheet.alpha_composite(im,(x,y))
    frames[name]={"frame":{"x":x,"y":y,"w":im.width,"h":im.height},"rotated":False,"trimmed":False,
                  "spriteSourceSize":{"x":0,"y":0,"w":im.width,"h":im.height},
                  "sourceSize":{"w":im.width,"h":im.height}}
    x+=im.width+2; row_h=max(row_h,im.height)
sheet=sheet.crop((0,0,1024,y+row_h))
sheet.save(OUT/"office.png",optimize=True)
(OUT/"office.json").write_text(json.dumps({"frames":frames,"meta":{"app":"Elevator Robot original pixel workshop","scale":"1","image":"office.png"}},indent=2)+"\n")

# Palette-coded humanoids. Client replaces three shaded ramps, never fetches avatars.
SKIN=["#f1c27d","#c18b5e","#ffe0a2"]
HAIR=["#50332d","#302631","#795047"]
SHIRT=["#d95799","#943864","#ef89bd"]
char_sheet=Image.new("RGBA",(32*24,48*48))
for style in range(3):
    for hair in range(4):
        for accessory in range(4):
            variant=(style*4+hair)*4+accessory
            for direction in range(4):
                for frame in range(6):
                    im=Image.new("RGBA",(32,48)); d=ImageDraw.Draw(im)
                    sit=frame==5
                    phase=[0,-1,0,1,0,0][frame]
                    bob=1 if frame in (2,4) else 0
                    head_y=8+bob+(1 if sit else 0)
                    body_y=head_y+13
                    # Small outline and shoulder silhouette.
                    box(d,(10,body_y,22,body_y+12),C["ink"])
                    box(d,(11,body_y+1,21,body_y+11),SHIRT[0])
                    box(d,(11,body_y+2,12,body_y+10),SHIRT[2])
                    box(d,(20,body_y+2,21,body_y+11),SHIRT[1])
                    if style==1:  # jacket and undershirt
                        if direction==3:
                            # The open front is hidden from behind. Keep a solid
                            # fabric back with a shoulder seam and jacket hem.
                            d.line((12,body_y+4,20,body_y+4),SHIRT[1])
                            d.line((12,body_y+10,20,body_y+10),SHIRT[1])
                        else:
                            box(d,(15,body_y+1,17,body_y+10),"#e3dfc7")
                            d.line((14,body_y+1,14,body_y+11),SHIRT[1])
                    elif style==2:  # hoodie
                        d.line((14,body_y+3,14,body_y+6),"#ece1ca")
                        d.line((18,body_y+3,18,body_y+6),"#ece1ca")
                        box(d,(14,body_y+9,18,body_y+10),SHIRT[1])
                    # Seated elbows bend forward toward the desk; walking arms
                    # retain their original cycle.
                    if sit and direction==3:
                        for ax in (8,23):
                            box(d,(ax,body_y-1,ax+2,body_y+5),SHIRT[0],C["ink"])
                            box(d,(ax,body_y-4,ax+2,body_y-1),SKIN[0],C["ink"])
                    else:
                        for ax,offset in [(8,phase),(23,-phase)]:
                            box(d,(ax,body_y+2+offset,ax+2,body_y+8+offset),SHIRT[0],C["ink"])
                            box(d,(ax,body_y+8+offset,ax+2,body_y+10+offset),SKIN[0])
                    legs_y=body_y+12
                    if sit:
                        if direction==3:
                            # Thighs/feet tuck forward under the desk, hidden by
                            # the chair back instead of dangling behind it.
                            box(d,(10,legs_y-2,22,legs_y+1),"#425c68",C["ink"])
                            for lx in (11,18):box(d,(lx,legs_y-5,lx+4,legs_y-3),C["ink"])
                        elif direction in (1,2):
                            knee=6 if direction==1 else 20
                            box(d,(min(12,knee),legs_y,max(20,knee+5),legs_y+3),"#425c68",C["ink"])
                            box(d,(knee,legs_y+3,knee+4,legs_y+6),"#465b68",C["ink"])
                            box(d,(knee-1,legs_y+6,knee+6,legs_y+7),C["ink"])
                        else:
                            box(d,(10,legs_y,22,legs_y+3),"#425c68",C["ink"])
                            for lx in (10,19):
                                box(d,(lx,legs_y+3,lx+3,legs_y+6),"#465b68",C["ink"])
                                box(d,(lx-1,legs_y+6,lx+5,legs_y+7),C["ink"])
                    else:
                        for lx,off in [(11,phase),(18,-phase)]:
                            box(d,(lx,legs_y,lx+4,legs_y+5+off),"#465b68")
                            box(d,(lx,legs_y+5+off,lx+5,legs_y+7+off),C["ink"])
                            d.point((lx+1,legs_y+5+off),"#c2c3aa")
                    # Neck, square-softened face, and directional features.
                    box(d,(14,head_y+10,18,head_y+14),SKIN[1])
                    box(d,(10,head_y+1,22,head_y+10),C["ink"])
                    box(d,(11,head_y,21,head_y+11),C["ink"])
                    box(d,(11,head_y+2,21,head_y+9),SKIN[0])
                    box(d,(12,head_y+1,20,head_y+10),SKIN[0])
                    d.line((12,head_y+2,18,head_y+2),SKIN[2])
                    d.line((20,head_y+4,20,head_y+9),SKIN[1])
                    if direction==0:
                        for ex in (13,19): box(d,(ex,head_y+6,ex+1,head_y+7),C["ink"])
                        d.point((16,head_y+9),SKIN[1])
                    elif direction in (1,2):
                        ex=12 if direction==1 else 20
                        box(d,(ex,head_y+5,ex+1,head_y+6),C["ink"])
                        nx=10 if direction==1 else 22
                        box(d,(nx,head_y+7,nx+1,head_y+8),SKIN[0])
                    # Four genuinely different silhouettes, including textured curls.
                    box(d,(10,head_y,22,head_y+3),HAIR[0])
                    box(d,(12,head_y-1,20,head_y),HAIR[0])
                    d.line((12,head_y,19,head_y),HAIR[2])
                    if hair==0:
                        box(d,(10,head_y+3,11,head_y+5),HAIR[0])
                        box(d,(20,head_y+3,22,head_y+4),HAIR[0])
                    elif hair==1:
                        for hx,hy in [(9,0),(12,-2),(16,-2),(20,-1),(22,2),(9,4)]:
                            box(d,(hx,head_y+hy,hx+2,head_y+hy+3),HAIR[0])
                            d.point((hx,head_y+hy),HAIR[2])
                    elif hair==2:
                        box(d,(9,head_y+2,11,head_y+13),HAIR[0])
                        box(d,(21,head_y+2,23,head_y+14),HAIR[0])
                        d.line((22,head_y+5,22,head_y+12),HAIR[2])
                    else:
                        box(d,(10,head_y+2,12,head_y+6),HAIR[0])
                        box(d,(21,head_y+2,23,head_y+10),HAIR[0])
                    if direction==3:
                        box(d,(11,head_y+2,21,head_y+9),HAIR[0])
                        box(d,(13,head_y+9,20,head_y+10),HAIR[1])
                        d.line((12,head_y+3,18,head_y+3),HAIR[2])
                    if accessory==1 and direction!=3:
                        for ex in (11,18):
                            box(d,(ex,head_y+5,ex+5,head_y+8),None,C["ink"])
                        d.line((16,head_y+6,18,head_y+6),C["ink"])
                    elif accessory==2:
                        d.line((9,head_y+2,9,head_y-1,23,head_y-1,23,head_y+4),"#e2cc91",2)
                        box(d,(8,head_y+4,10,head_y+8),C["slate"])
                        box(d,(23,head_y+4,25,head_y+8),C["slate"])
                    elif accessory==3:
                        box(d,(10,head_y-2,23,head_y+1),"#749c93",C["ink"])
                        box(d,(17,head_y+1,25,head_y+3),"#9cbaa0",C["ink"])
                    char_sheet.alpha_composite(im,((direction*6+frame)*32,variant*48))
char_sheet.save(OUT/"characters.png",optimize=True)
print(f"Generated {len(frames)} original office sprites and 1,152 layered animation frames.")
