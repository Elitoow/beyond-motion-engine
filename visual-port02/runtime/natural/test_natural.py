import pathlib,sys,math,copy,tempfile,json,statistics
import natural as N
T=N.T; R=N.R
out=pathlib.Path(sys.argv[1]) if len(sys.argv)>1 else pathlib.Path(tempfile.mkdtemp())
out.mkdir(parents=True,exist_ok=True);passed=[]
def check(name,condition):
 assert condition,name
 passed.append(name)
def reject(name,q):
 try:N.validate(q)
 except (ValueError,N.jsonschema.ValidationError):passed.append(name);return
 raise AssertionError(name)
for name in 'ABCDE':
 q=N.validate(T.read(R/'projects'/f'{name}.json'));a=q['actors'][0]
 check(name+' validates',True)
 js=[N.joints(q,a,i/24) for i in range(96)]
 check(name+' finite joints',all(math.isfinite(v) for j in js for l in j['legs']+j['arms'] for p in l for v in p))
 check(name+' constant limb segments',all(abs(math.dist(l[k],l[k+1])-length)<1e-8 for j in js for kind,length in [('legs',23),('arms',20)] for l in j[kind] for k in (0,1)))
 slips=[math.dist(j['legs'][k][-1],p['legs'][k][-1]) for p,j in zip(js,js[1:]) for k in range(2) if p['pose']['_support'][k] and j['pose']['_support'][k]]
 check(name+' persistent feet',len(slips)>0 and max(slips)<1e-8)
 check(name+' ground contact',all(abs(j['legs'][k][-1][1]-(q['ground']-4))<1e-8 for j in js for k in range(2) if j['pose']['_support'][k]))
 if name in 'DE':
  errs=[math.dist(j['arms'][1][-1],(j['pose']['_root0']+j['pose']['_target'][0]*j['pose']['face'],q['ground']+j['pose']['_target'][1])) for j in js if j['pose']['_weight']>=.999]
  check(name+' right hand contact',len(errs)>0 and max(errs)<.02)
 if name in 'AB':
  check(name+' displacement endpoint',abs(js[-1]['pose']['x']-next(k['to'] for k in a['actions'] if 'to' in k))<1e-8)
  check(name+' returns standing',js[-1]['pose']['hip']==-49 and js[-1]['pose']['feet']==[(-8,0),(8,0)])
 if name=='C':
  check('seat proxy',max(abs(j['pelvis'][1]+4-(q['ground']-43*.75)) for j in js[40:54])<.002)
  check('stand after sit',abs(js[-1]['pose']['hip']+49)<.02)
 if name=='B':
  for t in [.3,3.7]:
   a0=N.pose(q,a,t-1e-7);b0=N.pose(q,a,t)
   check('run boundary '+str(t),max(abs(a0[k]-b0[k]) for k in ('x','hip','lean','headshift'))<.001)
# negative validation
q=T.read(R/'projects'/'D.json')
for name,fn in [('wrong object',lambda b:b['objects'][0].update(kind='door')),('out of reach',lambda b:b['objects'][0].update(x=500)),('unknown emotion',lambda b:b['actors'][0]['actions'][0].update(emotion='angry')),('timeline gap',lambda b:b['actors'][0]['actions'][0].update(start=.1)),('wrong version',lambda b:b.update(version='unknown'))]:
 b=copy.deepcopy(q);fn(b);reject(name,b)
# real rasterizer: deterministic, resume, independent; neutral exact parity with original
project=R/'projects'/'A.json'
indices=[0,28,56,95]
rows=N.render(project,out/'resume',indices);again=N.render(project,out/'resume',indices)
check('resume receipt equality',rows==again)
other=N.render(project,out/'fresh',indices)
check('determinism pixels',all(a['sha256']==b['sha256'] for a,b in zip(rows,other)))
idle=N.render(R/'projects'/'B.json',out/'idle',[0])[0]
check('neutral idle pixel parity',idle['sha256']==N.A.render(R/'projects'/'B-baseline.json',out/'idle-old',[0])[0]['sha256'])
f=out/'resume'/'0056.png';f.write_bytes(b'invalid')
try:N.render(project,out/'resume',[56])
except ValueError:passed.append('tamper rejection')
else:raise AssertionError('tamper accepted')
f.unlink();f.with_suffix('.json').unlink()
fixed=N.render(project,out/'resume',[56])[0]
check('recovery pixel equality',fixed['sha256']==rows[2]['sha256'])
(out/'qualification.json').write_text(json.dumps(dict(status='PASS',count=len(passed),passed=passed),indent=2))
print('PASS',len(passed))
