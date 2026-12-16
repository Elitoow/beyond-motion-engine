"""ART-04.1 additive camera track for Natural Motion P0.2.1.
All times are integer frames at 24 FPS. Coordinates in logical 640x360 space.
No mutation of body pose, objects, or the Miniature renderer.
"""
import copy, contextlib, hashlib, json, math, pathlib, sys
ROOT=pathlib.Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT.parent/'natural021'))
import refinement as R
T=R.T
N=R.N
FPS=24
FIELDS=('zoom','centerX','centerY')
BOUNDS={'zoom':(.75,1.4),'centerX':(160,480),'centerY':(100,260)}
def easing(u,kind):
 u=max(0.,min(1.,u))
 if kind=='linear':return u
 if kind=='smoothstep':return u*u*(3-2*u)
 if kind=='smootherstep':return u**3*(u*(6*u-15)+10)
 raise ValueError('easing desconhecido')
def camera(c):
 if set(c)!=set(FIELDS):raise ValueError('camera requer zoom, centerX, centerY')
 for k,(lo,hi) in BOUNDS.items():
  x=c[k]
  if isinstance(x,bool) or not isinstance(x,(int,float)) or not math.isfinite(x) or not lo<=x<=hi:raise ValueError('camera fora do domínio: '+k)
 return dict(c)
def validate(track,frames):
 if track.get('version')!='PME-Camera/0.1' or track.get('fps')!=FPS or track.get('frames')!=frames:raise ValueError('contrato temporal incompatível')
 if set(track)-{'version','fps','frames','segments','title'}:raise ValueError('campo desconhecido')
 last=0;prev=None
 for s in track['segments']:
  if type(s['start']) is not int or type(s['end']) is not int or s['start']!=last or not last<s['end']<=frames:raise ValueError('segmentos devem cobrir timeline sem lacunas')
  mode=s['mode']
  fields={'start','end','mode','camera','intent'}
  if mode=='move':fields|={'to','easing'}
  elif mode=='follow':fields|={'targets','offsetX','maxOffset','blendFrames'}
  elif mode not in ('hold','cut'):raise ValueError('modo indisponível')
  if set(s)-fields:raise ValueError('campo não suportado no segmento')
  c=camera(s['camera'])
  if prev is not None and mode!='cut' and c!=prev:raise ValueError('descontinuidade sem cut explícito')
  prev=c
  if mode=='move':
   prev=camera(s['to']);easing(.5,s.get('easing','smootherstep'))
  if mode=='follow':
   ids=s['targets'];b=s.get('blendFrames',12);o=s.get('offsetX',0);m=s.get('maxOffset',30)
   if not isinstance(ids,list) or not ids or len(set(ids))!=len(ids) or not all(isinstance(x,str) for x in ids):raise ValueError('alvos inválidos')
   if type(b) is not int or not 1<=b<=(s['end']-s['start'])/2:raise ValueError('blendFrames inválido')
   if not all(type(x) in (int,float) and math.isfinite(x) for x in (o,m)) or not 0<=m<=100:raise ValueError('offset inválido')
   if c['centerX']-m<160 or c['centerX']+m>480:raise ValueError('follow excede domínio de câmera')
  last=s['end']
 if last!=frames:raise ValueError('timeline de câmera incompleta')
 return track
def sample(track,frame,targets=None):
 if type(frame) is not int or not 0<=frame<track['frames']:raise ValueError('frame fora da timeline')
 s=next(s for s in track['segments'] if s['start']<=frame<s['end'])
 c=dict(s['camera']);u=(frame-s['start'])/(s['end']-s['start'])
 if s['mode']=='move':
  w=easing(u,s.get('easing','smootherstep'))
  c={k:c[k]+(s['to'][k]-c[k])*w for k in FIELDS}
 elif s['mode']=='follow':
  if targets is None or any(x not in targets for x in s['targets']):raise ValueError('alvo follow indisponível')
  x=sum(targets[i] for i in s['targets'])/len(s['targets'])+s.get('offsetX',0)
  m=s.get('maxOffset',30);b=s.get('blendFrames',12)
  w=easing(min((frame-s['start'])/b,(s['end']-frame)/b),'smootherstep')
  c['centerX']+=max(-m,min(m,x-c['centerX']))*w
 return c
def targets(q,i):
 return {a['id']:N.pose(q,a,i/FPS)['x'] for a in q['actors']}
def snapshot(q,localFrame,track,globalFrame):
 c=sample(track,globalFrame,targets(q,localFrame))
 # Only camera property changes. The original snapshot uses the same person/object functions.
 with R.installed():
  return T.snapshot({**q,'camera':c},localFrame)
def render(project,out,indices,track,offset=0):
 """offset maps the original local frame to the absolute frame. No state across calls."""
 project=pathlib.Path(project);out=pathlib.Path(out);q=N.validate(T.read(project))
 validate(track,track['frames'])
 indices=list(indices)
 for i in indices:sample(track,i+offset,targets(q,i))
 original=T.snapshot
 with R.installed():
  sig=hashlib.sha256((R.signature(project)+T.sha(__file__)+json.dumps(track,sort_keys=True,separators=(',',':'))+str(offset)).encode()).hexdigest()
  def shot(q,i):return original({**q,'camera':sample(track,i+offset,targets(q,i))},i)
  T.snapshot=shot;T.signature=lambda _:sig
  try:return T.render(project,out,indices)
  finally:T.snapshot=original
