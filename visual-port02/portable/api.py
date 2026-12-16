"""PORT-02: orchestration only, no replacement motion or renderer. Serial API."""
import copy, hashlib, json, pathlib, re, sys, math, subprocess
import jsonschema
ROOT=pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'runtime/cinematic'))
import camera as C
import film as F
FPS=24; SPF=2000
ID=re.compile(r'^[A-Za-z][A-Za-z0-9_-]{0,31}$')
def canonical(o):return json.dumps(o,sort_keys=True,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode('utf-8')
def digest(o):return hashlib.sha256(canonical(o)).hexdigest()
def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf-8'))
def write(p,o):
 p=pathlib.Path(p);p.parent.mkdir(parents=True,exist_ok=True);b=canonical(o)
 if p.exists() and p.read_bytes()!=b:raise ValueError('compiled file differs; use a new output folder: '+str(p))
 if not p.exists():
  tmp=p.with_suffix(p.suffix+'.tmp');tmp.write_bytes(b);tmp.replace(p)
def integer(v):return type(v) is int
class Production:
 def __init__(self,source):
  self.q=copy.deepcopy(source);q=self.q;canonical(q)
  jsonschema.Draft202012Validator(read(ROOT/'portable/schema.json')).validate(q)
  self.frames=q['frames'];self.scenes=q['scenes'];self.track=q['camera'];self.shots=q['shots']
  for name,s in self.scenes.items():
   if not ID.fullmatch(name):raise ValueError('invalid scene ID')
   for o in s.get('objects',[]):
    if o['kind'] not in C.T.OBJECTS:raise ValueError('object has no renderer geometry: '+o['kind'])
   for a in s['actors']:
    for k in a['actions']:
     if any(abs(k[f]*24-round(k[f]*24))>1e-8 for f in ('start','end')):raise ValueError('action boundary must align to frame')
   C.N.validate(s)
  jsonschema.Draft202012Validator(read(ROOT/'runtime/cinematic/camera.schema.json')).validate(self.track)
  C.validate(self.track,self.frames)
  self.mapping=[];last=0;ids=set()
  for s in self.shots:
   a,b,i=s['start'],s['end'],s['localStart'];scene=s['scene'];sid=s['id']
   if sid in ids or a!=last or b<=a or b>self.frames or scene not in self.scenes or i+b-a>self.scenes[scene]['seconds']*24:raise ValueError('invalid shot coverage/local range/ID')
   ids.add(sid);last=b
   self.mapping.extend((s,i+g-a) for g in range(a,b))
  if last!=self.frames:raise ValueError('incomplete shot coverage')
  self.cameras=[C.sample(self.track,g,C.targets(self.scenes[s['scene']],i)) for g,(s,i) in enumerate(self.mapping)]
  for e in q.get('editorialEvents',[]):
   g=e['frame'];s,i=self.mapping[g] if g<self.frames else (None,None)
   if s is None:raise ValueError('event outside timeline')
   scene=self.scenes[s['scene']];actors={a['id'] for a in scene['actors']};objects={o['id'] for o in scene.get('objects',[])}
   if e.get('actor') is not None and e['actor'] not in actors:raise ValueError('event actor missing')
   if e.get('target') is not None and e['target'] not in objects:raise ValueError('event target missing')
  # Explicit author events are editorial only. Derive starts from actual local action boundaries.
  starts=[]
  for g,(s,i) in enumerate(self.mapping):
   for a in self.scenes[s['scene']]['actors']:
    for k in a['actions']:
     if round(k['start']*24)==i:starts.append(dict(frame=g,sample=g*SPF,actor=a['id'],action=k['type'],target=k.get('target'),event='action_start',source='declarative boundary'))
  self.events=dict(status='EDITORIAL_ONLY_NO_AUDIO',fps=FPS,frames=self.frames,sampleRate=48000,samplesPerFrame=SPF,samplesPerChannel=self.frames*SPF,actionStarts=starts,editorial=[dict(e,sample=e['frame']*SPF) for e in q.get('editorialEvents',[])],cameraEvents=[dict(frame=s['start'],sample=s['start']*SPF,mode=s['mode'],intent=s.get('intent','')) for s in self.track['segments']])
  self.signature=digest(q)
 def snapshot(self,g):
  if not integer(g) or not 0<=g<self.frames:raise ValueError('global frame outside timeline')
  s,i=self.mapping[g];return C.snapshot(self.scenes[s['scene']],i,self.track,g)
 def frame_info(self,g):
  snap=self.snapshot(g);s,i=self.mapping[g]
  return dict(frame=g,localFrame=i,shot=s['id'],scene=s['scene'],sample=g*SPF,camera=self.cameras[g],snapshotSHA256=digest(snap),worldSHA256=digest(snap['layers'][0]['children']))
 def compile(self,out):
  out=pathlib.Path(out);p=out/'compiled';p.mkdir(parents=True,exist_ok=True)
  write(p/'source.json',self.q)
  shots=[]
  for name,q in self.scenes.items():write(p/f'scene-{name}.json',q)
  for s in self.shots:shots.append(dict(id=s['id'],project=f"scene-{s['scene']}.json",globalStart=s['start'],globalEndExclusive=s['end'],localStart=s['localStart'],localEndExclusive=s['localStart']+s['end']-s['start']))
  film=dict(title=self.q['title'],fps=FPS,seconds=self.frames/FPS,frames=self.frames,shots=shots,audio=None)
  write(p/'film.json',film);write(p/'camera.json',self.track);write(p/'events.json',self.events)
  write(p/'plan.json',dict(version='PORT02-plan/1',sourceSHA256=self.signature,frames=self.frames,shots=shots))
  return p
 def render(self,out,indices):
  out=pathlib.Path(out);p=self.compile(out);indices=list(indices)
  if not indices or len(indices)!=len(set(indices)) or any(not integer(g) or not 0<=g<self.frames for g in indices):raise ValueError('invalid frame selection')
  rows=[]
  for s in self.shots:
   gs=[g for g in indices if s['start']<=g<s['end']]
   if not gs:continue
   off=s['start']-s['localStart'];dest=out/'frames'/s['id'];locals_=[g-off for g in gs]
   for i in locals_:
    r=dest/f'{i:04}.json'
    if r.exists() and read(r)['frame']!=i:raise ValueError('checkpoint frame mismatch')
   for g,r in zip(gs,C.render(p/f"scene-{s['scene']}.json",dest,locals_,self.track,off)):
    rows.append(dict(globalFrame=g,shot=s['id'],**r))
  return sorted(rows,key=lambda x:x['globalFrame'])
 def export(self,out,mp4):
  out=pathlib.Path(out);p=self.compile(out);F.assemble(p/'film.json',p/'camera.json',out/'frames',pathlib.Path(mp4))
  return pathlib.Path(mp4)
