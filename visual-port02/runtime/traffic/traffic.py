# Semantic animation compiler for original Miniature. No rasterizer here.
import math,json,hashlib,pathlib,argparse,time,subprocess,os,sys,base64
from PIL import Image
from io import BytesIO
from playwright.sync_api import sync_playwright
R=pathlib.Path(__file__).resolve().parent
B=R.parent
CORE=B/'core/src/core-v1.js'
PALETTES={'black-white':('#000000','#FFFFFF'),'white-black':('#FFFFFF','#000000'),'yellow-black':('#000000','#FFD529')}
ACTIONS=['idle','walk','run','jump','fall','rise','sit','wave','point','look','push','pull','carry','door']
OBJECTS=['car','motorcycle','bicycle','door','chair','table','box','ladder','tool','building']
def read(p):return json.loads(pathlib.Path(p).read_text())
def save(p,v):pathlib.Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2))
def sha(p):return hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
def smooth(x):x=max(0,min(1,x));return x*x*(3-2*x)
def mix(a,b,u):return a+(b-a)*u
def sample(keys,t):
 if t<=keys[0][0]:return keys[0][1]
 for (a,x),(b,y) in zip(keys,keys[1:]):
  if t<=b:return mix(x,y,smooth((t-a)/(b-a)))
 return keys[-1][1]
def validate(q):
 import jsonschema
 jsonschema.Draft202012Validator(read(R/'schema.json')).validate(q)
 ids=[v['id'] for v in q['actors']+q.get('objects',[])]
 if len(set(ids))!=len(ids):raise ValueError('IDs duplicados')
 objs={v['id']:v for v in q.get('objects',[])}; actors={v['id']:v for v in q['actors']}
 for a in q['actors']:
  last=0
  for k in a['actions']:
   if k['start']!=last or k['end']<=k['start'] or k['end']>q['seconds']:raise ValueError(a['id']+': ações devem cobrir a timeline sem lacunas/sobreposições')
   if 'target' in k and k['target'] not in objs:raise ValueError('alvo desconhecido: '+k['target'])
   if k['type']=='door' and ('target' not in k or objs[k['target']]['kind']!='door'):raise ValueError('door exige alvo door')
   if k['type'] in ('carry','push','pull') and 'target' not in k:raise ValueError('ação exige alvo')
   last=k['end']
  if last!=q['seconds']:raise ValueError(a['id']+': cobertura incompleta')
 for o in objs.values():
  for field in ('xKeys','openKeys'):
   if field in o:
    kk=o[field]
    if any(b[0]<=a[0] for a,b in zip(kk,kk[1:])) or kk[0][0]!=0 or kk[-1][0]>q['seconds']:raise ValueError('chaves inválidas '+o['id']+'.'+field)
  for c in o.get('attach',[]):
   if c['actor'] not in actors or not 0<=c['start']<c['end']<=q['seconds']:raise ValueError('attach inválido')
  if any(a['end']>b['start'] for a,b in zip(o.get('attach',[]),o.get('attach',[])[1:])):raise ValueError('attach sobreposto')
 for e in q.get('audio',{}).get('events',[]):
  if not 0<=e['frame']<q['seconds']*24 or e['frame']/24+e['duration']>q['seconds']+1e-8:raise ValueError('evento fora do filme')
 return q
def rect(x,y,w,h,c,r=0,**kw):return dict(type='rect',x=x,y=y,w=w,h=h,fill=c,radius=r,**kw)
def el(x,y,w,h,c,**kw):return dict(type='ellipse',x=x,y=y,w=w,h=h,fill=c,**kw)
def line(points,c,w,**kw):return dict(type='line',points=points,stroke=c,lineWidth=w,**kw)
def poly(points,c,**kw):return dict(type='polygon',points=points,fill=c,**kw)
def group(children,**kw):return dict(type='group',children=children,**kw)
def path(cmd,c,**kw):return dict(type='path',commands=cmd,fill=c,**kw)
def state(a,t):
 x=a['x'];last=a['actions'][-1]
 for k in a['actions']:
  dest=k.get('to',x)
  if t<k['end'] or k is last:
   u=max(0,min(1,(t-k['start'])/(k['end']-k['start'])))
   return k,mix(x,dest,smooth(u)),u,x,dest
  x=dest
def ik(a,b,L1,L2,sign):
 dx,dy=b[0]-a[0],b[1]-a[1];dist=math.hypot(dx,dy)
 if dist<1e-6:dx,dy,dist=0,1,1
 ux,uy=dx/dist,dy/dist
 r=max(abs(L1-L2)+.001,min(L1+L2-.001,dist))
 c=(L1*L1+r*r-L2*L2)/(2*r);h=math.sqrt(max(0,L1*L1-c*c))
 return (a[0]+ux*c+sign*uy*h,a[1]+uy*c-sign*ux*h),(a[0]+ux*r,a[1]+uy*r)
def objx(o,t):return sample(o['xKeys'],t) if 'xKeys' in o else o['x']
def gait(a,k,t,u,x,x0,x1,run=False):
 d=k['end']-k['start'];dist=abs(x1-x0);steps=max(2,round(dist/(49 if run else 37)))
 cycles=max(1,steps/2);stance=.49 if run else .63
 def root(v):return mix(x0,x1,smooth(v))
 out=[]
 for i in range(2):
  phase=u*cycles+i*.5;n=math.floor(phase);f=phase-n
  anchor=lambda j:root((j-i*.5+stance*.5)/cycles)
  if f<stance:wx=anchor(n);lift=0.
  else:
   z=(f-stance)/(1-stance);wx=mix(anchor(n),anchor(n+1),smooth(z));lift=(17 if run else 10)*math.sin(math.pi*z)**1.5
  w=smooth(min(u,1-u)*d/.22)
  out.append(((wx-x)*a.get('face',1)*w+(-6 if i==0 else 6)*(1-w),-lift*w))
 return out,math.sin(2*math.pi*u*cycles)
def rawpose(q,a,t):
 k,x,u,x0,x1=state(a,t);typ=k['type'];dur=k['end']-k['start'];face=k.get('face',a.get('face',1));aa={**a,'face':face};env=smooth(min(u,1-u)*dur/.24)
 hip=-49.;lean=0.;rot=0.;feet=[(-8,0),(8,0)];arms=[(-10,7),(11,7)];headshift=0.
 if typ in ('walk','run','carry','push','pull','door') and abs(x1-x0)>.01:
  feet,phase=gait(aa,k,t,u,x,x0,x1,typ=='run')
  hip+=(-2.8 if typ=='run' else -1.6)*abs(phase)*env
  lean=(12 if typ=='run' else 4)*env
  arms=[(19*phase*env,0),(-19*phase*env,0)]
 if typ=='jump':
  # Continuous crouch, ballistic-like arc, recovery. No position jump at boundaries.
  if u<.18:hip+=8*math.sin(math.pi*u/.18)
  elif u<.82:
   v=(u-.18)/.64;lift=65*4*v*(1-v);hip-=lift
   z=math.sin(math.pi*v);feet=[(-8-5*z,-lift-6*z),(8+6*z,-lift-12*z)]
   arms=[(-5-19*z,2-22*z),(8+17*z,2-25*z)];lean=7*z
  else:hip+=8*math.sin(math.pi*(1-u)/.18)
 if typ=='sit':hip+=19*smooth(min(u*4,1));feet=[(18,0),(25,0)];arms=[(12,0),(18,3)]
 if typ=='fall':rot=-82*smooth(u);hip=mix(-49,-12,smooth(u))
 if typ=='rise':rot=-82*(1-smooth(u));hip=mix(-12,-49,smooth(u))
 if typ=='wave':arms=[(-10,7),(mix(11,23+7*math.sin(4*math.pi*u),env),mix(7,-62,env))]
 if typ=='point':arms[1]=(mix(11,42,env),mix(7,-31,env))
 if typ=='look':headshift=7*env*math.sin(math.pi*u);lean=3*env
 if typ in ('push','pull','door','carry'):
  target=next((o for o in q.get('objects',[]) if o['id']==k.get('target')),None)
  if typ=='carry':arms=[(24,-3),(30,-3)];lean=2
  elif target:
   tx=objx(target,t)-19*face;ty=-71 if (typ=='door' or target['kind']=='door') else -22
   arms=[(max(-38,min(40,(tx-x)*face)),ty-hip),(max(-38,min(40,(tx-x)*face)),ty-hip+5)]
   lean=(8 if typ=='push' else -5 if typ=='pull' else 3)
 # Keep the planted foot inside the leg's reachable workspace.
 if typ in ('walk','run','carry','push','pull','door'):
  for i,(fx,fy) in enumerate(feet):
   if abs(fy)<.001:
    dx=fx-(-4 if i==0 else 4)
    hip=max(hip,-(math.sqrt(max(12**2,45.8**2-dx*dx))+4))
 return dict(x=x,hip=hip,lean=lean,rot=rot,feet=feet,arms=arms,headshift=headshift,face=face,action=typ)
def pose(q,a,t):
 v=rawpose(q,a,t);k,x,u,x0,x1=state(a,t)
 # Blend previous pose into new action for first .20 s, preserving root trajectory.
 if k['start']>0 and t-k['start']<.20:
  prev=rawpose(q,a,k['start']-1e-7);w=smooth((t-k['start'])/.20)
  if prev['face']==v['face']:
   for f in ('hip','lean','rot','headshift'):v[f]=mix(prev[f],v[f],w)
   for f in ('feet','arms'):v[f]=[tuple(mix(x,y,w) for x,y in zip(a,b)) for a,b in zip(prev[f],v[f])]
 return v
def person(q,a,t,c,bg):
 v=pose(q,a,t);hip=v['hip'];lean=v['lean'];parts=[]
 for i,(fx,fy) in enumerate(v['feet']):
  h=(-4 if i==0 else 4,0);knee,end=ik(h,(fx,fy-hip-4),23,23,1)
  parts += [line([h,knee,end],c,12),rect(end[0]+4,end[1]+1,19,8,c,4)]
 for i,(ax,ay) in enumerate(v['arms']):
  origin=(lean+(-4 if i==0 else 4),-32);elbow,end=ik(origin,(ax,ay),20,20,-1 if i==0 else 1)
  parts.append(line([origin,elbow,end],c,10))
 parts.extend([path([['M',lean-12,-35],['Q',lean,-43,lean+12,-35],['L',10,0],['Q',0,8,-10,0],['Z']],c),el(lean+v['headshift'],-56,25,25,c)])
 return group([group(parts,rot=v['rot'])],name=a['id'],x=v['x'],y=q.get('ground',276)+hip,sx=v['face'])
def objectnodes(o,t,q,c,bg):
 x=objx(o,t);y=q.get('ground',276)+o.get('dy',0);s=o.get('scale',1)
 for link in o.get('attach',[]):
  if link['start']<=t<link['end']:
   a=next(a for a in q['actors'] if a['id']==link['actor']);v=pose(q,a,t);# Lift/lower with an explicit contact blend at attachment boundaries.
   w=smooth(min(t-link['start'],link['end']-t)/.32)
   x=mix(x,v['x']+v['face']*31,w);y=mix(y,q.get('ground',276)+v['hip']+18,w);break
 k=o['kind'];n=[]
 if k=='door':
  u=sample(o.get('openKeys',[[0,0]]),t);w=76;h=144
  n=[rect(0,-h/2,w,h,c),rect(0,-h/2,w-12,h-8,bg)]
  if u<.98:n += [rect(w/2-6-(w-12)*(1-u)/2,-h/2,(w-12)*(1-u),h-12,c),el(min(w/2-7,w/2-6-(w-12)*(1-u)+8),-70,7,7,bg)]
 elif k=='box':n=[rect(0,-15,40,30,c,1),line([[-17,-22],[17,-22]],bg,2)]
 elif k=='chair':n=[line([[-18,-80],[-18,-39],[23,-39],[23,0]],c,8),line([[-18,-39],[-18,0]],c,8)]
 elif k=='table':n=[rect(0,-52,86,9,c),rect(-35,-25,8,50,c),rect(35,-25,8,50,c)]
 elif k=='ladder':n=[line([[-19,0],[-19,-135]],c,7),line([[19,0],[19,-135]],c,7)]+[line([[-19,-j*22],[19,-j*22]],c,6) for j in range(1,6)]
 elif k=='tool':n=[line([[-12,-5],[14,-31]],c,9),path([['M',4,-39],['L',11,-30],['L',20,-30],['L',27,-40],['L',27,-25],['Q',17,-14,5,-25],['Z']],c)]
 elif k=='building':n=[poly([[-60,-80],[0,-125],[60,-80]],c),rect(0,-39,110,80,c),rect(0,-29,31,58,bg),rect(-35,-55,17,19,bg),rect(35,-55,17,19,bg)]
 elif k=='car':n=[el(-42,-12,25,25,c),el(42,-12,25,25,c),path([['M',-62,-14],['L',-62,-35],['L',-45,-41],['L',-26,-62],['L',24,-62],['L',48,-41],['L',61,-35],['L',61,-14],['Z']],c),poly([[-35,-42],[-22,-56],[-4,-56],[-4,-42]],bg),poly([[3,-56],[20,-56],[36,-42],[3,-42]],bg)]
 elif k in ('bicycle','motorcycle'):
  for xx in [-39,39]:n+=[el(xx,-17,34,34,c),el(xx,-17,23,23,bg),el(xx,-17,6,6,c)]
  n += [line([[-39,-17],[-13,-48],[13,-17],[-39,-17]],c,6),line([[-13,-48],[28,-45],[13,-17]],c,6),line([[39,-17],[28,-55],[39,-60]],c,5),line([[-23,-50],[-5,-50]],c,7)]
  if k=='motorcycle':n += [path([['M',-55,-32],['Q',-57,-56,-31,-56],['L',-7,-51],['L',12,-28],['L',25,-28],['L',24,-59],['L',39,-64],['Q',54,-51,52,-29],['L',44,-23],['L',-39,-23],['Z']],c),rect(40,-59,13,6,bg)]
 return group(n,name=o['id'],x=x,y=y,sx=s,sy=s)
def snapshot(q,i):
 t=i/24;c,bg=PALETTES[q['palette']];L=[];ground=q.get('ground',276)
 if q.get('groundLine',True):L.append(line([[32,ground+1],[608,ground+1]],c,2))
 for o in q.get('objects',[]):L.append(objectnodes(o,t,q,c,bg))
 for a in q['actors']:L.append(person(q,a,t,c,bg))
 cam=q.get('camera',{});zoom=cam.get('zoom',1);cx=cam.get('centerX',320);cy=cam.get('centerY',180)
 return dict(title=q['title'],width=1280,height=720,fps=24,duration=.125,seed=42,palette={},background=bg,layers=[group(L,x=640-cx*2*zoom,y=360-cy*2*zoom,sx=2*zoom,sy=2*zoom)])
def signature(project):
 return hashlib.sha256((sha(project)+sha(CORE)+sha(__file__)+sha(R/'schema.json')).encode()).hexdigest()
def render(project,out,indices):
 q=validate(read(project));sig=signature(project);out.mkdir(parents=True,exist_ok=True);rows=[]
 with sync_playwright() as pw:
  b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or '/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage'])
  page=b.new_page();page.set_content('<canvas width="1280" height="720"></canvas>');page.add_script_tag(content=CORE.read_text())
  for i in indices:
   if not 0<=i<q['seconds']*24:raise ValueError('frame fora da timeline')
   dst=out/f'{i:04}.png';rec=dst.with_suffix('.json')
   if rec.exists():
    rr=read(rec)
    if rr['signature']!=sig or rr['sha256']!=sha(dst):raise ValueError('checkpoint inválido '+str(i))
    rows.append(rr);continue
   start=time.perf_counter();snap=snapshot(q,i)
   data=page.evaluate("q=>{let v=MME.validateProject(q);if(!v.ok)throw Error(JSON.stringify(v));let c=document.querySelector('canvas');MME.renderFrame(c.getContext('2d'),q,0);return c.toDataURL().split(',')[1]}",snap)
   im=Image.open(BytesIO(base64.b64decode(data))).convert('RGB').resize((640,360),Image.Resampling.LANCZOS)
   tmp=dst.with_suffix('.tmp');im.save(tmp,format='PNG',compress_level=1);tmp.replace(dst)
   rr=dict(frame=i,signature=sig,sha256=sha(dst),ms=(time.perf_counter()-start)*1000);save(rec,rr);rows.append(rr)
  b.close()
 return rows
def export(project,out,mp4):
 q=validate(read(project));n=q['seconds']*24;sig=signature(project)
 for i in range(n):
  f=out/f'{i:04}.png';r=read(f.with_suffix('.json'))
  if r['signature']!=sig or r['sha256']!=sha(f):raise ValueError('checkpoint inválido')
 argv=['ffmpeg','-v','error','-y','-framerate','24','-i',str(out/'%04d.png')]
 if q.get('audio',{}).get('enabled',False):
  sys.path.insert(0,str(B));import acq
  sound=out.parent/'sound';sound.mkdir(exist_ok=True)
  a=read(B/'projects/motorcycle.paviaudio');a.update(title=q['title'],duration=q['seconds'],seed=42)
  a['music'].update(style='wonder',instrument='inst_piano',intensity=.25,key='D major')
  a['environment']['intensity']=0;save(sound/'scene.paviaudio',a)
  wav=acq.audio(dict(duration=q['seconds'],events=q['audio'].get('events',[])),sound);argv+=['-i',str(wav),'-c:a','aac','-b:a','128k']
 else:argv+=['-an']
 subprocess.run(argv+['-c:v','libx264','-threads','2','-crf','17','-pix_fmt','yuv420p','-movflags','+faststart',str(mp4)],check=True)
def main():
 a=argparse.ArgumentParser();a.add_argument('command',choices=['validate','preview','render','export','produce']);a.add_argument('project',type=pathlib.Path);a.add_argument('--out',type=pathlib.Path,default=pathlib.Path('traffic-out'));a.add_argument('--start',type=int,default=0);a.add_argument('--end',type=int);z=a.parse_args();q=validate(read(z.project));n=q['seconds']*24
 if z.command=='validate':print('PASS',n,'frames');return
 z.out.mkdir(parents=True,exist_ok=True)
 if z.command in ('preview','render','produce'):render(z.project,z.out/'frames',[0,n//2,n-1] if z.command=='preview' else range(z.start,z.end if z.end is not None else n))
 if z.command in ('export','produce'):export(z.project,z.out/'frames',z.out/'film.mp4')
if __name__=='__main__':main()
