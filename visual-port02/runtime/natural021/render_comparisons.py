"""Produce comparisons from actual Miniature rasterizations. Same crop for both sides."""
import refinement as R
import sys,pathlib,subprocess
from PIL import Image,ImageDraw,ImageFont
N,T=R.N,R.T; P=R.R/'projects';root=pathlib.Path(sys.argv[1]);name=sys.argv[2];q=N.validate(T.read(P/f'{name}.json'));a=q['actors'][0];n=q['seconds']*24
out=root/'render'/name;out.mkdir(parents=True,exist_ok=True);media=root/'media';media.mkdir(exist_ok=True)
for side,mod in [('old',N),('new',R)]:
 for i in range(0,n,24):mod.render(P/f'{name}.json',out/side,range(i,min(n,i+24)))
font=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',18)
small=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',14)
for diag in [False,True]:
 d=out/('diagnostic' if diag else 'paired');d.mkdir(exist_ok=True)
 for i in range(n):
  c=Image.new('RGB',(960,400),'white');draw=ImageDraw.Draw(c);cam=q['camera'];zoom=cam['zoom'];base=N.pose(q,a,i/24);cx=320+(base['x']-cam['centerX'])*zoom
  left=round(cx)-160;top=48
  for s,(side,fn) in enumerate([('old',N.joints),('new',R.joints)]):
   im=Image.open(out/side/f'{i:04}.png').convert('RGB');j=fn(q,a,i/24)
   if diag:
    dd=ImageDraw.Draw(im);px=lambda p:(320+(p[0]-cam['centerX'])*zoom,180+(p[1]-cam['centerY'])*zoom)
    for k,seg in enumerate(j['arms']):
     pp=[px(p) for p in seg];col=['#E65018','#007BCE'][k];dd.line(pp,fill=col,width=3)
     for x,y in pp:dd.ellipse((x-3,y-3,x+3,y+3),fill=col,outline='white')
    for k,seg in enumerate(j['legs']):
     pp=[px(p) for p in seg];dd.line(pp,fill='#159D61',width=2)
     if j['pose']['_support'][k]:x,y=pp[-1];dd.ellipse((x-4,y-4,x+4,y+4),fill='#159D61',outline='white')
    x,y=px(j['pelvis']);dd.ellipse((x-4,y-4,x+4,y+4),fill='#8B3DBF',outline='white')
   crop=Image.new('RGB',(320,240),'white');crop.paste(im,(-left,-top));crop=crop.resize((480,360),Image.Resampling.LANCZOS);c.paste(crop,(s*480,40));draw.text((s*480+18,10),'P0.2 original' if s==0 else 'P0.2.1 candidata',font=font,fill='black')
  draw.line((480,0,480,399),fill='#b8b8b8',width=1);draw.text((389,12),f'{i:03d}',font=small,fill='#666666');c.save(d/f'{i:04}.png',compress_level=1)
  if i in (24,46,48,69,82) and name in ('A','B'):c.save(media/f'{name}-{i:03d}{"-diag" if diag else ""}.png')
 mp4=media/f'{name}{"-diagnostico" if diag else "-comparativo"}.mp4';subprocess.run(['ffmpeg','-v','error','-y','-framerate','24','-i',str(d/'%04d.png'),'-c:v','libx264','-threads','2','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart',str(mp4)],check=True)
print(name,'PASS',n,'frames per version',flush=True)
