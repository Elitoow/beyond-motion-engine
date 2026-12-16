"""Acting compiler extension. Original Miniature and Traffic primitives are unchanged."""
import sys, pathlib, math, json, hashlib, copy, argparse, contextlib
R=pathlib.Path(__file__).resolve().parent; B=R.parent
sys.path.insert(0,str(B/'traffic'))
import traffic as T
import jsonschema
ORIGINAL={k:getattr(T,k) for k in ('validate','snapshot','signature','pose','objectnodes')}
EMOTIONS={'neutral':(0,0,0,0),'hurried':(8,-2,8,1),'suspicious':(-3,4,-5,1),'frightened':(-12,7,19,1),'frustrated':(10,5,13,1)}
FALLBACK={'slip':'idle','recover':'idle','wrench':'point'}
def baseline(q):
 q=copy.deepcopy(q);q['version']='PME-Traffic/0.1'
 for a in q['actors']:
  for k in a['actions']:
   for f in ('emotion','intention','context','intensity'):k.pop(f,None)
   k['type']=FALLBACK.get(k['type'],k['type'])
   if k['type']=='point':k.pop('target',None)
 for o in q.get('objects',[]):
  o.pop('turnKeys',None)
  if o['kind']=='bolt':o['kind']='box';o['scale']=.4
 return q
def validate(q):
 jsonschema.Draft202012Validator(T.read(R/'schema.json')).validate(q)
 ORIGINAL['validate'](baseline(q))
 actors={a['id'] for a in q['actors']}; objects={o['id']:o for o in q.get('objects',[])}
 for a in q['actors']:
  for k in a['actions']:
   if 'context' in k and (k['context'] not in actors|objects.keys() or k['context']==a['id']):raise ValueError('contexto inválido')
   if k['type']=='wrench' and objects.get(k.get('target'),{}).get('kind')!='tool':raise ValueError('wrench exige tool')
   if k['type'] in ('slip','recover','wrench') and 'to' in k:raise ValueError('ação estacionária não aceita to')
 for o in objects.values():
  if 'turnKeys' in o:
   ks=o['turnKeys']
   if o['kind']!='tool' or ks[0][0]!=0 or ks[-1][0]>q['seconds'] or any(b[0]<=a[0] for a,b in zip(ks,ks[1:])):raise ValueError('turnKeys inválidas')
 return q
def rot(v,deg):
 a=math.radians(deg);return (v[0]*math.cos(a)-v[1]*math.sin(a),v[0]*math.sin(a)+v[1]*math.cos(a))
def tool_transform(q,o,t):
 # Original tool geometry has jaw centered at (16,-30) and grip at (-12,-5).
 x=T.objx(o,t);y=q.get('ground',276)+o.get('dy',0);s=o.get('scale',1);d=T.sample(o.get('turnKeys',[[0,0]]),t)
 p=(x+16*s,y-30*s);v=rot((16*s,-30*s),d);g=rot((-28*s,25*s),d)
 return (p[0]-v[0],p[1]-v[1],d),(p[0]+g[0],p[1]+g[1])
def anchor(q,o,t):
 s=o.get('scale',1);x=T.objx(o,t);y=q.get('ground',276)+o.get('dy',0)
 if o['kind']=='door':
  u=T.sample(o.get('openKeys',[[0,0]]),t)
  if u>=.98:return None
  return (x+min(31,32-64*(1-u)+8)*s,y-70*s)
 if o['kind']=='tool':return tool_transform(q,o,t)[1]
 if o['kind']=='box':return (x-20*s,y-15*s)
 return None
def pose_raw(q,a,t):
 k,x,u,x0,x1=T.state(a,t);typ=k['type'];d=k['end']-k['start'];e=k.get('emotion','neutral');I=k.get('intensity',1)
 # Existing rawpose computes identical silhouette and core gait. New actions derive from idle.
 v=T.rawpose(q,a,t)
 env=T.smooth(min(u,1-u)*d/.28)*I
 lean,crouch,amp,_=EMOTIONS[e]
 v['lean']+=lean*env;v['hip']+=crouch*env
 # Existing gait has world-space foot anchors; do not retime or scale those anchors.
 if typ in ('walk','run','carry','push','pull','door') and abs(x1-x0)>.01:
  v['arms']=[(ax*(1+amp*.025*env),ay) for ax,ay in v['arms']]
 elif typ in ('idle','look','point','wave'):
  if e=='suspicious':v['arms']=[(T.mix(ax,xx,env),T.mix(ay,yy,env)) for (ax,ay),(xx,yy) in zip(v['arms'],[(-14,-3),(23,-14)])];v['headshift']-=8*env
  elif e=='frightened':v['arms']=[(-10-31*env,7-29*env),(11+29*env,7-47*env)];v['headshift']-=6*env
  elif e=='frustrated':
   p=math.sin(2*math.pi*u);v['arms']=[(-10-17*env,7-32*env),(11+24*env,7-47*env+10*p*env)]
  elif e=='hurried':v['arms']=[(-10-12*env,7-10*env),(11+15*env,7-18*env)]
 if k.get('intention') in ('inspect','warn') and typ in ('look','idle'):
  # Look at the context (head shift only, not an automatic facing reversal).
  ctx=next((o for o in q['actors']+q.get('objects',[]) if o['id']==k.get('context')),None)
  if ctx:
   cx=T.state(ctx,t)[1] if 'actions' in ctx else T.objx(ctx,t)
   v['headshift']+=math.copysign(8,(cx-x)*v['face'])*env
 if typ=='slip':
  # Loss of balance via asymmetric leg reach and arms, then stable stance. No fake friction solver.
  z=math.sin(math.pi*u)*I
  v.update(hip=-49+13*z,lean=-21*z,headshift=-8*z,feet=[(-8-20*z,-6*z),(8,0)],arms=[(-10-28*z,7-48*z),(11+24*z,7-43*z)])
 if typ=='recover':
  z=math.sin(math.pi*u)*I
  v.update(hip=-49+10*z,lean=13*z,feet=[(-8-9*z,-5*z),(8,0)],arms=[(-10-17*z,7-30*z),(11+12*z,7-22*z)])
 if typ=='wrench':
  v['hip']=-49+5*env;v['lean']=8*env;v['arms']=[(-10-8*env,7-12*env),(11+18*env,7-18*env)]
 if typ=='door' and e=='frustrated':
  v['lean']-=9*env*math.sin(math.pi*u)**2
  v['hip']+=4*env
 # Bound hip against the reachable support foot, including emotional crouches.
 if typ not in ('jump','fall','rise','sit'):
  for i,(fx,fy) in enumerate(v['feet']):
   if abs(fy)<1e-6:
    dx=fx-(-4 if i==0 else 4)
    v['hip']=max(v['hip'],-(math.sqrt(max(10**2,45.7**2-dx*dx))+4))
 return v
def pose(q,a,t):
 k,x,u,x0,x1=T.state(a,t)
 # Neutral, unextended timelines retain exact P0.0 poses.
 if all(not any(f in z for f in ('emotion','intention','context','intensity')) and z['type'] not in FALLBACK for z in a['actions']):return ORIGINAL['pose'](q,a,t)
 v=pose_raw(q,a,t)
 if k['start']>0 and t-k['start']<.20:
  prev=pose_raw(q,a,k['start']-1e-7);w=T.smooth((t-k['start'])/.20)
  if prev['face']==v['face']:
   for f in ('hip','lean','rot','headshift'):v[f]=T.mix(prev[f],v[f],w)
   for f in ('feet','arms'):v[f]=[tuple(T.mix(xx,yy,w) for xx,yy in zip(aa,bb)) for aa,bb in zip(prev[f],v[f])]
 # Contact constraint on final blended pose. No stretching beyond the original 20+20 limb.
 if k['type'] in ('door','wrench','push','pull'):
  o=next((o for o in q.get('objects',[]) if o['id']==k.get('target')),None)
  p=anchor(q,o,t) if o else None
  if p:
   d=k['end']-k['start'];weight=T.smooth(min(u,1-u)*d/.25)
   local=((p[0]-v['x'])*v['face'],p[1]-q.get('ground',276)-v['hip'])
   v['arms'][1]=tuple(T.mix(xx,yy,weight) for xx,yy in zip(v['arms'][1],local))
 return v
def objectnodes(o,t,q,c,bg):
 if o['kind']=='bolt':
  x=T.objx(o,t);y=q.get('ground',276)+o.get('dy',0);s=o.get('scale',1)
  pts=[(9*math.cos(math.pi*j/3),9*math.sin(math.pi*j/3)) for j in range(6)]
  return T.group([T.poly(pts,c),T.el(0,0,6,6,bg)],name=o['id'],x=x,y=y,sx=s,sy=s)
 node=ORIGINAL['objectnodes'](o,t,q,c,bg)
 if o['kind']=='tool' and 'turnKeys' in o:
  x,y,d=tool_transform(q,o,t)[0];node.update(x=x,y=y,rot=d)
 return node
def snapshot(q,i):return ORIGINAL['snapshot'](q,i)
def signature(project):
 return hashlib.sha256(''.join(T.sha(p) for p in (project,T.CORE,T.R/'traffic.py',T.R/'schema.json',R/'acting.py',R/'schema.json')).encode()).hexdigest()
@contextlib.contextmanager
def installed():
 try:
  T.validate=validate;T.pose=pose;T.objectnodes=objectnodes;T.signature=signature
  yield
 finally:
  for k,v in ORIGINAL.items():setattr(T,k,v)
def render(project,out,indices):
 with installed():return T.render(project,out,indices)
def export(project,out,mp4):
 with installed():return T.export(project,out,mp4)
def main():
 p=argparse.ArgumentParser();p.add_argument('command',choices=['validate','preview','render','export','produce']);p.add_argument('project',type=pathlib.Path);p.add_argument('--out',type=pathlib.Path,default=pathlib.Path('acting-out'));p.add_argument('--start',type=int,default=0);p.add_argument('--end',type=int);z=p.parse_args()
 q=validate(T.read(z.project));n=q['seconds']*24
 if z.command=='validate':print('PASS',n,'frames');return
 z.out.mkdir(parents=True,exist_ok=True)
 if z.command in ('preview','render','produce'):render(z.project,z.out/'frames',[0,n//2,n-1] if z.command=='preview' else range(z.start,z.end if z.end is not None else n))
 if z.command in ('export','produce'):export(z.project,z.out/'frames',z.out/'film.mp4')
if __name__=='__main__':main()
