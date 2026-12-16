"""P0.2.1: additive sagittal arm refinement. P0.2 root, feet, interactions and renderer retained."""
import pathlib,sys,math,contextlib,hashlib,argparse
R=pathlib.Path(__file__).resolve().parent
sys.path.insert(0,str(R.parent/'natural'))
import natural as N
T=N.T
BASE_PERSON=T.person
REST=[]
for i,hand in enumerate([(-10,7),(11,7)]):
 h=((-4,4)[i],-32);k,e=T.ik(h,hand,20,20,(-1,1)[i]);a=math.atan2(k[0]-h[0],k[1]-h[1]);b=math.atan2(e[0]-k[0],e[1]-k[1]);REST.append((a,b-a))
def arm_segments(q,a,t,v=None):
 v=N.pose(q,a,t) if v is None else v
 k,_,u,x0,x1=N.state(a,t);typ=k['type'];out=[]
 if typ not in ('walk','run') or not .10<u<.90:
  for i,hand in enumerate(v['arms']):
   h=(v['lean']+(-4,4)[i],-32);el,wr=T.ik(h,hand,20,20,(-1,1)[i]);out.append((h,el,wr))
  return out
 run=typ=='run';_,events,n=N.schedule(a,k,x0,x1)
 # Symmetric finite window of planned foot anchors, not previous rendered state.
 # Positive means arm 0 advances as foot 0 trails foot 1.
 d=k['end']-k['start'];face=v['face'];weights=[1,2,3,4,5,4,3,2,1]
 phase_signal=0.
 for offset,w in zip(range(-4,5),weights):
  uu=max(0,min(1,u+offset/(24*d)))
  fs=[N.foot(events[i],x0+(-8 if i==0 else 8)*face,uu,run)[0] for i in range(2)]
  phase_signal+=w*math.tanh((fs[1]-fs[0])*face/(20 if run else 17))
 phase_signal/=sum(weights)
 # C2 entry/exit; no abrupt change of elbow branch. Legacy rest is exact.
 env=N.qstep(min((u-.10)/.13,(.90-u)/.13))
 for i in range(2):
  p=phase_signal*(-1 if i else 1)
  # Shoulder extension/flexion, relative to trunk inclination; flexion always forward in active gait.
  # Parameters are artistic, not fitted human kinematic data.
  shoulder=math.radians((-43 if run else -9)+(33 if run else 24)*p)+math.atan2(v['lean'],32)*.32
  flex=math.radians((76 if run else 17)+(5 if run else 4)*p)
  theta=T.mix(REST[i][0],shoulder,env);bend=T.mix(REST[i][1],flex,env)
  h=(v['lean']+(-4,4)[i],-32)
  el=(h[0]+20*math.sin(theta),h[1]+20*math.cos(theta))
  wr=(el[0]+20*math.sin(theta+bend),el[1]+20*math.cos(theta+bend))
  out.append((h,el,wr))
 return out

def pose(q,a,t):
 v=N.pose(q,a,t)
 if v['action'] in ('walk','run'):
  v['armSegments']=arm_segments(q,a,t,v);v['arms']=[s[-1] for s in v['armSegments']]
 return v

def person(q,a,t,c,bg):
 v=N.pose(q,a,t)
 if v['action'] not in ('walk','run') or not .10<N.state(a,t)[2]<.90:
  return BASE_PERSON(q,a,t,c,bg)
 # Use the same character primitives, widths, order, shoulders, head and torso as Traffic P0.0.
 hip=v['hip'];lean=v['lean'];parts=[]
 for i,(fx,fy) in enumerate(v['feet']):
  h=(-4 if i==0 else 4,0);knee,end=T.ik(h,(fx,fy-hip-4),23,23,1)
  parts += [T.line([h,knee,end],c,12),T.rect(end[0]+4,end[1]+1,19,8,c,4)]
 for seg in arm_segments(q,a,t,v):parts.append(T.line(list(seg),c,10))
 parts.extend([T.path([['M',lean-12,-35],['Q',lean,-43,lean+12,-35],['L',10,0],['Q',0,8,-10,0],['Z']],c),T.el(lean+v['headshift'],-56,25,25,c)])
 return T.group([T.group(parts,rot=v['rot'])],name=a['id'],x=v['x'],y=q.get('ground',276)+hip,sx=v['face'])

def joints(q,a,t):
 j=N.joints(q,a,t);v=j['pose'];world=lambda p:(v['x']+p[0]*v['face'],q.get('ground',276)+v['hip']+p[1])
 if v['action'] in ('walk','run'):
  j['arms']=[[world(p) for p in s] for s in arm_segments(q,a,t,v)]
  j['pose']=pose(q,a,t)
  # COM proxy updated for arm contribution; unchanged lower body.
  pts=[(j['pelvis'],.24),(j['shoulder'],.32),(j['head'],.08)]+[(tuple((l[0][k]+l[1][k])/2 for k in range(2)),.10) for l in j['legs']]+[(tuple((l[1][k]+l[2][k])/2 for k in range(2)),.05) for l in j['legs']]+[(l[1],.03) for l in j['arms']]
  j['com']=tuple(sum(p[k]*w for p,w in pts) for k in range(2))
 return j

def signature(project):return hashlib.sha256((N.signature(project)+T.sha(__file__)).encode()).hexdigest()
@contextlib.contextmanager
def installed():
 with N.installed():
  prev=T.person;T.person=person;T.signature=signature
  try:yield
  finally:T.person=prev

def render(project,out,indices):
 with installed():return T.render(project,out,indices)
def export(project,out,mp4):
 with installed():return T.export(project,out,mp4)
def main():
 p=argparse.ArgumentParser();p.add_argument('command',choices=['validate','preview','render','export','produce']);p.add_argument('project',type=pathlib.Path);p.add_argument('--out',type=pathlib.Path,default=pathlib.Path('natural021-out'));p.add_argument('--start',type=int,default=0);p.add_argument('--end',type=int);z=p.parse_args();q=N.validate(T.read(z.project));n=q['seconds']*24
 if z.command=='validate':print('PASS',n,'frames');return
 z.out.mkdir(parents=True,exist_ok=True)
 if z.command in ('preview','render','produce'):render(z.project,z.out/'frames',[0,n//2,n-1] if z.command=='preview' else range(z.start,z.end if z.end is not None else n))
 if z.command in ('export','produce'):export(z.project,z.out/'frames',z.out/'film.mp4')
if __name__=='__main__':main()
