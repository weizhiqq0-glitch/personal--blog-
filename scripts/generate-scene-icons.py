"""Offline build-only rasterization; runtime uses cached same-origin PNGs."""
from pathlib import Path
from PIL import Image, ImageDraw
root = Path(__file__).resolve().parents[1] / 'frontend' / 'public' / 'scene-icons'
root.mkdir(parents=True, exist_ok=True)
def icon(night, stage, size):
    scale=8; n=size*scale
    im=Image.new('RGBA',(n,n),(0,0,0,0)); d=ImageDraw.Draw(im)
    def pts(values):return [(int(x*n),int(y*n)) for x,y in values]
    star=pts([(0.5,.06),(.61,.34),(.91,.5),(.64,.61),(.5,.94),(.36,.64),(.07,.5),(.35,.36)])
    glow=(.95,.75,.52,.30)[stage] if not night else (.25,.42,.65,.9)[stage]
    fill=(int(115+128*glow),int(94+103*glow),int(66+58*glow),255)
    d.polygon(star,fill=fill)
    if not night:
        mask=Image.new('RGBA',(n,n));m=ImageDraw.Draw(mask)
        m.ellipse((int(n*(.93-.16*stage)),int(-.08*n),int(1.4*n),int(.87*n)),fill=(50,53,65,235))
        shape=Image.new('L',(n,n));ImageDraw.Draw(shape).polygon(star,fill=255)
        masked=Image.composite(Image.alpha_composite(im,mask),im,shape);im=masked;d=ImageDraw.Draw(im)
    d.line(star+[star[0]],fill=(245,211,150,255),width=max(1,scale//2),joint='curve')
    # Eyes keep fixed contrast even when the filling is obscured.
    for x in [.43,.57]:
        d.ellipse((int((x-.033)*n),int(.405*n),int((x+.033)*n),int(.58*n)),fill=(255,252,230,255))
        d.ellipse((int((x-.014)*n),int(.45*n),int((x+.014)*n),int(.54*n)),fill=(26,34,52,255))
    return im.resize((size,size),Image.Resampling.LANCZOS)
for night in [False,True]:
    for stage in range(4):
        for size in [16,32]:icon(night,stage,size).save(root / f'{"night" if night else "day"}-{stage}-{size}.png')
icon(False,0,32).save(root/'default.ico',format='ICO',sizes=[(16,16),(32,32)])
print('Generated 16 static PNGs and default 16/32 ICO. No runtime Canvas.')
