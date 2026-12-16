"""Numerical and snapshot tests, plus real rasterized regression samples."""
import refinement as R
import math,json,pathlib,sys,copy,statistics
T,N=R.T,R.N;P=R.R/'projects';out=pathlib.Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True);checks=[];result={};fixtures={}
def check(label,ok):
 assert ok,label
 checks.append(label)
def snap(q,i,new):
 with (R.installed() if new else N.installed()):return T.snapshot(q,i)
def local(j,seg):return [[(p[0]-j['pelvis'][0])*j['pose']['face'],p[1]-j['pelvis'][1]] for p in seg]
def met(js):
 hands=[[local(j,s)[-1] for s in j['arms']] for j in js];elbows=[[local(j,s)[1] for s in j['arms']] for j in js]
 def stats(ps):
  d=[max(math.dist(a,b) for a,b in zip(x,y)) for x,y in zip(ps,ps[1:])];acc=[max(math.hypot(a[0]-2*b[0]+c[0],a[1]-2*b[1]+c[1]) for a,b,c in zip(x,y,z)) for x,y,z in zip(ps,ps[1:],ps[2:])];return dict(maxStep=max(d),maxSecondDiff=max(acc),medianStep=statistics.median(d),frameMaxStep=d.index(max(d))+1,frame46Step=d[45],frame48Step=d[47])
 support=[math.dist(j['legs'][k][-1],p['legs'][k][-1]) for p,j in zip(js,js[1:]) for k in range(2) if p['pose']['_support'][k] and j['pose']['_support'][k]]
 sep=[math.dist(*x) for x in hands]
 active=[j for j in js if j['pose']['action'] in ('walk','run') and abs(j['pose']['lean'])>1]
 opp=[];leg=[]
 for j in active:
  ar=[local(j,s) for s in j['arms']];opp.append((ar[0][1][0]-ar[0][0][0])-(ar[1][1][0]-ar[1][0][0]));leg.append(j['pose']['feet'][0][0]-j['pose']['feet'][1][0])
 def corr(x,y):
  a=statistics.mean(x);b=statistics.mean(y);return sum((u-a)*(v-b) for u,v in zip(x,y))/math.sqrt(sum((u-a)**2 for u in x)*sum((v-b)**2 for v in y))
 return dict(hand=stats(hands),elbow=stats(elbows),frame69HandSeparation=sep[69],minHandSeparation=min(sep),handSeparationUnder2=sum(x<2 for x in sep),supportPairs=len(support),maxSupportSlip=max(support),elbowLegCorrelation=corr(opp,leg) if active else None,frame48HandRelativeShoulder=[(s[-1][0]-s[0][0])*js[48]['pose']['face'] for s in js[48]['arms']])
for name in ['A','B','A-left','B-left','transition','C','D','E']:
 q=N.validate(T.read(P/f'{name}.json'));a=q['actors'][0];n=q['seconds']*24
 old=[N.joints(q,a,i/24) for i in range(n)];new=[R.joints(q,a,i/24) for i in range(n)]
 check(name+' root/feet/legs/torso exact',all(all(x[k]==y[k] for k in ('legs','pelvis','head','shoulder')) and all(x['pose'][k]==y['pose'][k] for k in ('x','hip','lean','feet','face','rot','_support','_target','_weight')) for x,y in zip(old,new)))
 check(name+' limb lengths',all(abs(math.dist(s[k],s[k+1])-l)<1e-8 for j in new for key,l in [('arms',20),('legs',23)] for s in j[key] for k in (0,1)))
 check(name+' persistent supports',all(math.dist(x['legs'][k][-1],y['legs'][k][-1])<1e-8 for x,y in zip(new,new[1:]) for k in range(2) if x['pose']['_support'][k] and y['pose']['_support'][k]))
 if name in 'CDE':
  check(name+' all joint poses unchanged',old==new)
  check(name+' all render commands unchanged',all(snap(q,i,False)==snap(q,i,True) for i in range(n)))
  for i in [0,24,48,72,95]:
   assert snap(q,i,False)==snap(q,i,True)
  oo=N.render(P/f'{name}.json',out/f'{name}-old',[0,24,48,72,95]);nn=R.render(P/f'{name}.json',out/f'{name}-new',[0,24,48,72,95]);check(name+' sampled PNG equality',all(x['sha256']==y['sha256'] for x,y in zip(oo,nn)))
 else:
  m0,m1=met(old),met(new);result[name]=dict(old=m0,new=m1)
  check(name+' reduced max local hand step',m1['hand']['maxStep']<m0['hand']['maxStep'])
  check(name+' contralateral correlation',m1['elbowLegCorrelation']<-.45)
  check(name+' first and final neutral drawing',snap(q,0,False)==snap(q,0,True) and snap(q,n-1,False)==snap(q,n-1,True))
  # Full amplitude interval: positive sagittal flexion (signed local cross, y-down).
  vals=[]
  for i,j in enumerate(new):
   k,_,u,_,_=N.state(a,i/24)
   if k['type'] not in ('walk','run') or not .23<=u<=.77:continue
   for s in j['arms']:
    h,e,w=local(j,s);aa=math.atan2(e[0]-h[0],e[1]-h[1]);bb=math.atan2(w[0]-e[0],w[1]-e[1]);vals.append(math.degrees(bb-aa))
  check(name+' active elbow flexion bounded',min(vals)>0 and max(vals)<100)
  result[name]['new']['activeFlexionDegrees']=[min(vals),max(vals)]
  fixtures[name]=[dict(frame=i,arms=j['arms'],legs=j['legs'],pelvis=j['pelvis'],action=j['pose']['action']) for i,j in enumerate(new)]
for name in 'AB':
 q=T.read(P/f'{name}.json');l=T.read(P/f'{name}-left.json')
 check(name+' mirror exact within tolerance',all(math.dist((620-p[0],p[1]),r)<1e-8 for i in range(96) for key in ['arms','legs'] for x,y in zip(R.joints(q,q['actors'][0],i/24)[key],R.joints(l,l['actors'][0],i/24)[key]) for p,r in zip(x,y)))
q=T.read(P/'transition.json');a=q['actors'][0]
for t in [.5,4,7.5]:
 x=R.joints(q,a,t-1e-7);y=R.joints(q,a,t);check('transition continuity '+str(t),max(math.dist(p,r) for u,v in zip(x['arms']+x['legs'],y['arms']+y['legs']) for p,r in zip(u,v))<1e-5)
q=P/'A.json';a=R.render(q,out/'resume',[0,48,69,95]);b=R.render(q,out/'resume',[0,48,69,95]);c=R.render(q,out/'fresh',[0,48,69,95]);check('resume equality',a==b);check('independent pixel determinism',all(x['sha256']==y['sha256'] for x,y in zip(a,c)))
f=out/'resume'/'0048.png';f.write_bytes(b'invalid')
try:R.render(q,out/'resume',[48])
except ValueError:checks.append('tamper rejected')
else:raise AssertionError('tamper accepted')
f.unlink();f.with_suffix('.json').unlink();check('recovery pixel equality',R.render(q,out/'resume',[48])[0]['sha256']==a[1]['sha256'])
(out/'metrics.json').write_text(json.dumps(result,indent=2));(out/'qualification.json').write_text(json.dumps(dict(PASS=len(checks),FAIL=0,checks=checks),indent=2));(out/'port_fixtures.json').write_text(json.dumps(fixtures,separators=(',',':')));print('PASS',len(checks))
