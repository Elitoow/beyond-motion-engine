"""Natural Motion: deterministic sagittal-plane motion compiler over original Traffic/Acting/Miniature."""
import sys,pathlib,math,copy,hashlib,contextlib,argparse,json
R=pathlib.Path(__file__).resolve().parent; B=R.parent
sys.path.insert(0,str(B/'acting'))
import acting as A
T=A.T
import jsonschema
S=T.smooth; M=T.mix
def qstep(u):
 u=max(0,min(1,u));return u*u*u*(10+u*(-15+6*u))
def curve(keys,u):
 for (a,x),(b,y) in zip(keys,keys[1:]):
  if u<=b:return M(x,y,qstep((u-a)/(b-a)))
 return keys[-1][1]
def state(a,t):return T.state(a,t)
def validate(q):
 jsonschema.Draft202012Validator(T.read(R/'schema.json')).validate(q)
 ids=[a['id'] for a in q['actors']+q.get('objects',[])]
 if len(set(ids))!=len(ids):raise ValueError('duplicate ID')
 os={o['id']:o for o in q.get('objects',[])};used=set()
 for a in q['actors']:
  x=a['x'];last=0;face=a.get('face',1)
  for k in a['actions']:
   d=k['end']-k['start'];typ=k['type']
   if k['start']!=last or d<=0:raise ValueError('timeline gap/overlap')
   if typ in ('walk','run'):
    dist=(k.get('to',x)-x)*face
    if not 12<=dist<=240 or d<1.6 or dist/(d-.65)>(100 if typ=='walk' else 175):raise ValueError('locomotion outside qualified domain')
    if 'target' in k:raise ValueError('locomotion target unsupported')
   elif 'to' in k:raise ValueError('stationary action cannot have to')
   if typ in ('sit_stand','lift_box','push_resistant'):
    o=os.get(k.get('target'));kind='chair' if typ=='sit_stand' else 'box'
    if not o or o['kind']!=kind or d<3:raise ValueError('action requires reachable '+kind+' and >=3 s')
    if typ=='lift_box' and k['end']!=q['seconds']:raise ValueError('lift_box must terminate actor timeline (held object)')
    if k['target'] in used:raise ValueError('multiple interactions per object not qualified')
    used.add(k['target'])
    dx=(o['x']-x)*face;s=o.get('scale',1)
    # explicit supported contact geometry, no silent stretching.
    if o.get('dy',0)!=0 or (typ=='sit_stand' and not(-18<=dx<=-8 and .65<=s<=.85)) or (typ=='lift_box' and not(23<=dx<=29 and .55<=s<=.75)) or (typ=='push_resistant' and not(34<=dx<=40 and 1.4<=s<=1.6)):raise ValueError('target outside qualified placement')
   elif 'target' in k:raise ValueError('unexpected target')
   x=k.get('to',x);last=k['end']
  if last!=q['seconds']:raise ValueError('timeline incomplete')
 # Offline preflight across every output frame; rejects unreachable full contact.
 for a in q['actors']:
  for i in range(q['seconds']*24):
   v=pose(q,a,i/24)
   if v['_target'] and v['_weight']>=.999:
    origin=(v['lean']+4,-32);target=v['arms'][1]
    if math.dist(origin,target)>40.25:raise ValueError(f"unreachable hand at frame {i}")
 return q
def baseline(q):
 q=copy.deepcopy(q);q['version']='PME-Acting/0.1'
 for a in q['actors']:
  new=[]
  for k in a['actions']:
   typ=k['type'];s=k['start'];d=k['end']-s
   if typ=='sit_stand':
    new.extend([dict(start=s,end=s+d*.58,type='sit'),dict(start=s+d*.58,end=k['end'],type='idle')])
   elif typ=='lift_box':
    new.append(dict(k,type='carry'))
    o=next(o for o in q['objects'] if o['id']==k['target'])
    o['attach']=[dict(actor=a['id'],start=s+d*.32,end=s+d*.82)]
   elif typ=='push_resistant':
    new.append(dict(k,type='push'))
    o=next(o for o in q['objects'] if o['id']==k['target'])
    o['xKeys']=[[0,o['x']],[s+d*.42,o['x']],[s+d*.72,o['x']+8*a.get('face',1)]] if s+d*.42>0 else [[0,o['x']],[s+d*.72,o['x']+8*a.get('face',1)]]
   else:new.append(k)
  a['actions']=new
 return A.validate(q)
def schedule(a,k,x0,x1):
 d=k['end']-k['start'];dist=abs(x1-x0);run=k['type']=='run';face=a.get('face',1)
 # Root acceleration is shared by all limbs. Foot swing events are planned in absolute space.
 start=.10;end=.90
 def progress(u):return S(u) if run else qstep(u)
 def path(u):return x0+(x1-x0)*progress((u-start)/(end-start))
 # More steps are needed near peak velocity; choose based on peak root displacement.
 n=max(2,math.ceil(dist/(34 if run else 27)))
 if n%2:n+=1
 # Invert the shared progression so steps occur at distance intervals, not fixed time intervals.
 def time_at(f):
  lo,hi=0.,1.
  for _ in range(32):
   m=(lo+hi)/2
   if progress(m)<f:lo=m
   else:hi=m
  return start+(end-start)*(lo+hi)/2
 ticks=[time_at(j/(n+1)) for j in range(n+2)]
 events=[[],[]];last=[x0-8*face,x0+8*face]
 for j in range(n+1):
  i=j%2
  a0=ticks[j]
  b0=min(end,a0+(ticks[j+1]-a0)*(1.13 if run else .80))
  target=x1+(-8 if i==0 else 8)*face if j>=n-1 else path(ticks[min(n+1,j+1)])+(dist/(n+1)*.48+(-3 if i==0 else 3))*face
  events[i].append((a0,b0,last[i],target));last[i]=target
 return path,events,n
def foot(events,initial,u,run):
 v=initial
 for a,b,x,y in events:
  if u<a:return v,0.,True
  if u<b:
   z=(u-a)/(b-a);return M(x,y,S(z) if run else qstep(z)), -(14 if run else 10)*math.sin(math.pi*z)**2,False
  v=y
 return v,0.,True
def interaction(q,a,k,u,x0):
 o=next(o for o in q['objects'] if o['id']==k['target']);face=a.get('face',1);s=o.get('scale',1);typ=k['type']
 dx=(o['x']-x0)*face
 if typ=='sit_stand':
  h=-39*s-4*s-4
  hip=curve([(0,-49),(.12,-47),(.38,h),(.57,h),(.72,h+1),(1,-49)],u)
  shift=curve([(0,0),(.12,3),(.38,dx),(.57,dx),(.72,dx+5),(1,0)],u)
  lean=curve([(0,0),(.15,13),(.38,2),(.57,2),(.72,19),(1,0)],u)
  arms=[(-10+15*math.sin(math.pi*u)**2,7-4*math.sin(math.pi*u)**2),(11+12*math.sin(math.pi*u)**2,7-6*math.sin(math.pi*u)**2)]
  return hip,shift,lean,arms,None,0.,False
 if typ=='lift_box':
  hip=curve([(0,-49),(.12,-45),(.34,-15),(.43,-15),(.70,-49),(.86,-49),(1,-49)],u)
  shift=curve([(0,0),(.34,-4),(.43,-4),(.70,0),(1,0)],u)
  lean=curve([(0,0),(.12,7),(.34,17),(.43,17),(.70,3),(1,0)],u)
  lift=curve([(0,0),(.43,0),(.70,39),(1,39)],u)
  # Hold the box at the end. Both hands track the same visible side with small vertical separation.
  weight=curve([(0,0),(.13,0),(.34,1),(1,1)],u)
  return hip,shift,lean,[(-10,7),(11,7)],(dx-20*s,-15*s-lift),weight,True
 hip=curve([(0,-49),(.15,-45),(.35,-40),(.65,-40),(.78,-42),(1,-49)],u)
 shift=curve([(0,0),(.15,-3),(.35,6),(.65,8),(.78,4),(1,0)],u)
 lean=curve([(0,0),(.15,-4),(.35,17),(.65,19),(.78,10),(1,0)],u)
 off=curve([(0,0),(.42,0),(.72,8),(1,8)],u)
 weight=curve([(0,0),(.12,0),(.3,1),(.75,1),(.93,0),(1,0)],u)
 return hip,shift,lean,[(-10,7),(11,7)],(dx+off-20*s,-27*s),weight,True
def pose(q,a,t):
 k,x,u,x0,x1=state(a,t);typ=k['type'];face=a.get('face',1)
 v=dict(x=x0,hip=-49.,lean=0.,rot=0.,feet=[(-8,0),(8,0)],arms=[(-10,7),(11,7)],headshift=0.,face=face,action=typ)
 support=[True,True];target=None;weight=0
 if typ in ('walk','run'):
  run=typ=='run';path,events,n=schedule(a,k,x0,x1);x=path(u);v['x']=x
  fs=[foot(events[i],x0+(-8 if i==0 else 8)*face,u,run) for i in range(2)]
  v['feet']=[((xx-x)*face,y) for xx,y,_ in fs];support=[p[2] for p in fs]
  amp=math.sin(math.pi*max(0,min(1,(u-.10)/.8)))**.7
  if .10<u<.90:
   # pelvis follows supporting workspace; flight is visible only for overlapping running swings.
   v['hip']=-49+amp*min(4.,abs(fs[0][0]-fs[1][0])/10)
   if not any(support):v['hip']-=min(4, min(-p[1] for p in fs))
  v['lean']=(14 if run else 5.5)*amp
  v['headshift']=-v['lean']*.22
  # Contralateral arms, shoulder-relative pendulum, same arm segment lengths.
  for i in range(2):
   angle=(.68*math.sin(math.pi*(n+1)*(x-x0)/(x1-x0)+math.pi*i) if run else max(-.85,min(.85,-v['feet'][i][0]/25)))*amp
   origin=(v['lean']+(-4 if i==0 else 4),-32)
   v['arms'][i]=(M((-10,11)[i],origin[0]+(12 if run else 0)+33*math.sin(angle),amp), M(7,origin[1]+(19 if run else 36)*math.cos(angle),amp))
 elif typ in ('sit_stand','lift_box','push_resistant'):
  hip,shift,lean,arms,target,weight,_=interaction(q,a,k,u,x0)
  v.update(x=x0+shift*face,hip=hip,lean=lean,arms=arms,feet=[(-8-shift,0),(8-shift,0)],headshift=-lean*.2)
  if target:
   # target is in original root coordinates, then converted to pelvis-relative.
   for i in range(2):
    tx=target[0]-shift+(0 if i==1 else -1);ty=target[1]-hip+(0 if i==1 else -3)
    v['arms'][i]=tuple(M(a,b,weight) for a,b in zip(v['arms'][i],(tx,ty)))
 # Exact support reach: only adjust vertical pelvis, never move world anchors.
 for i,(fx,fy) in enumerate(v['feet']):
  dx=fx-(-4 if i==0 else 4)
  if abs(dx)>=45.95:raise ValueError('foot outside supported workspace')
  reach=math.sqrt(45.95**2-dx*dx)
  v['hip']=max(v['hip'],fy-4-reach)
 v['_support']=support;v['_target']=target;v['_weight']=weight;v['_root0']=x0
 return v
def objectnodes(o,t,q,c,bg):
 n=T_ORIG['objectnodes'](o,t,q,c,bg)
 for a in q['actors']:
  for k in a['actions']:
   if k.get('target')!=o['id'] or t<k['start']:continue
   u=min(1,(t-k['start'])/(k['end']-k['start']))
   if k['type']=='lift_box':n['y']-=curve([(0,0),(.43,0),(.70,39),(1,39)],u)
   if k['type']=='push_resistant':n['x']+=a.get('face',1)*curve([(0,0),(.42,0),(.72,8),(1,8)],u)
 return n
def joints(q,a,t,pfun=pose):
 v=pfun(q,a,t);world=lambda p:(v['x']+p[0]*v['face'],q.get('ground',276)+v['hip']+p[1]);legs=[];arms=[]
 for i,(fx,fy) in enumerate(v['feet']):
  h=(-4 if i==0 else 4,0);k,e=T.ik(h,(fx,fy-v['hip']-4),23,23,1);legs.append([world(h),world(k),world(e)])
 for i,(ax,ay) in enumerate(v['arms']):
  h=(v['lean']+(-4 if i==0 else 4),-32);k,e=T.ik(h,(ax,ay),20,20,-1 if i==0 else 1);arms.append([world(h),world(k),world(e)])
 pelvis=world((0,0));head=world((v['lean']+v['headshift'],-56));shoulder=world((v['lean'],-32))
 # illustrative segment-weighted center, not calibrated human COM.
 points=[(pelvis,.24),(shoulder,.32),(head,.08)]+[(tuple((l[0][j]+l[1][j])/2 for j in range(2)),.10) for l in legs]+[(tuple((l[1][j]+l[2][j])/2 for j in range(2)),.05) for l in legs]+[(l[1],.03) for l in arms]
 com=tuple(sum(p[j]*w for p,w in points) for j in range(2))
 return dict(legs=legs,arms=arms,pelvis=pelvis,head=head,shoulder=shoulder,com=com,pose=v)
def signature(project):
 return hashlib.sha256(''.join(T.sha(p) for p in (project,T.CORE,T.R/'traffic.py',A.R/'acting.py',R/'natural.py',R/'schema.json')).encode()).hexdigest()
T_ORIG={k:getattr(T,k) for k in ('validate','pose','objectnodes','signature')}
@contextlib.contextmanager
def installed():
 try:
  T.validate=validate;T.pose=pose;T.objectnodes=objectnodes;T.signature=signature
  yield
 finally:
  for k,v in T_ORIG.items():setattr(T,k,v)
def render(project,out,indices):
 with installed():return T.render(project,out,indices)
def export(project,out,mp4):
 with installed():return T.export(project,out,mp4)
def main():
 p=argparse.ArgumentParser();p.add_argument('command',choices=['validate','preview','render','export','produce']);p.add_argument('project',type=pathlib.Path);p.add_argument('--out',type=pathlib.Path,default=pathlib.Path('natural-out'));p.add_argument('--start',type=int,default=0);p.add_argument('--end',type=int);z=p.parse_args()
 q=validate(T.read(z.project));n=q['seconds']*24
 if z.command=='validate':print('PASS',n,'frames');return
 z.out.mkdir(parents=True,exist_ok=True)
 if z.command in ('preview','render','produce'):render(z.project,z.out/'frames',[0,n//2,n-1] if z.command=='preview' else range(z.start,z.end if z.end is not None else n))
 if z.command in ('export','produce'):export(z.project,z.out/'frames',z.out/'film.mp4')
if __name__=='__main__':main()
