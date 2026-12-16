"""Generic multi-shot camera producer; film and camera data are separate."""
import argparse, concurrent.futures, hashlib, json, pathlib, shutil, subprocess, time
import camera as C
def read(p):return json.loads(pathlib.Path(p).read_text())
def prepare(film,track):
 f=read(film);t=read(track);C.validate(t,f['frames'])
 if f['fps']!=24 or f['frames']!=f['seconds']*24:raise ValueError('film clock')
 last=0;ids=set()
 for s in f['shots']:
  a,b=s['globalStart'],s['globalEndExclusive'];i,j=s['localStart'],s['localEndExclusive']
  if s['id'] in ids or a!=last or b<=a or b-a!=j-i:raise ValueError('shot coverage')
  ids.add(s['id']);last=b
  project=pathlib.Path(film).parent/s['project'];q=C.N.validate(read(project))
  if not 0<=i<j<=q['seconds']*24:raise ValueError('shot local bounds')
  for g,l in zip(range(a,b),range(i,j)):C.sample(t,g,C.targets(q,l))
 if last!=f['frames']:raise ValueError('incomplete film')
 return f,t
def worker(task):
 film,track,out,s=task
 p=pathlib.Path(film).parent/s['project'];i,j=s['localStart'],s['localEndExclusive']
 start=time.perf_counter();rows=C.render(p,pathlib.Path(out)/s['id'],range(i,j),read(track),s['globalStart']-i)
 return {'shot':s['id'],'frames':len(rows),'seconds':time.perf_counter()-start,'median_ms':sorted(x['ms'] for x in rows)[len(rows)//2]}
def assemble(film,track,out,mp4):
 f,t=prepare(film,track);out=pathlib.Path(out);full=out/'assembled';full.mkdir(exist_ok=True);ledger=[]
 for s in f['shots']:
  p=pathlib.Path(film).parent/s['project'];q=read(p);offset=s['globalStart']-s['localStart']
  # same cache signature as camera.render
  sig=hashlib.sha256((C.R.signature(p)+C.T.sha(C.__file__)+json.dumps(t,sort_keys=True,separators=(',',':'))+str(offset)).encode()).hexdigest()
  for g,l in zip(range(s['globalStart'],s['globalEndExclusive']),range(s['localStart'],s['localEndExclusive'])):
   src=out/s['id']/f'{l:04}.png';rr=read(src.with_suffix('.json'));h=C.T.sha(src)
   if rr['signature']!=sig or rr['sha256']!=h or rr['frame']!=l:raise ValueError('checkpoint inválido')
   shutil.copyfile(src,full/f'{g:04}.png')
   ledger.append(dict(frame=g,localFrame=l,shot=s['id'],sha256=h,sample=g*2000,camera=C.sample(t,g,C.targets(q,l))))
 if [x['frame'] for x in ledger]!=list(range(f['frames'])):raise ValueError('global coverage')
 subprocess.run(['ffmpeg','-v','error','-y','-framerate','24','-i',str(full/'%04d.png'),'-frames:v',str(f['frames']),'-an','-c:v','libx264','-threads','2','-crf','17','-pix_fmt','yuv420p','-movflags','+faststart',str(mp4)],check=True)
 (out/'ledger.json').write_text(json.dumps(ledger,indent=2))
def main():
 a=argparse.ArgumentParser();a.add_argument('command',choices=['validate','render','export','produce']);a.add_argument('film',type=pathlib.Path);a.add_argument('track',type=pathlib.Path);a.add_argument('--out',type=pathlib.Path,required=True);a.add_argument('--mp4',type=pathlib.Path);a.add_argument('--jobs',type=int,default=1);z=a.parse_args();f,t=prepare(z.film,z.track);z.out.mkdir(parents=True,exist_ok=True)
 if z.command=='validate':print('PASS',f['frames']);return
 if z.command in ('render','produce'):
  with concurrent.futures.ProcessPoolExecutor(max_workers=z.jobs) as ex:rows=list(ex.map(worker,[(str(z.film),str(z.track),str(z.out),s) for s in f['shots']]))
  (z.out/'timing.json').write_text(json.dumps(rows,indent=2));print(json.dumps(rows),flush=True)
 if z.command in ('export','produce'):assemble(z.film,z.track,z.out,z.mp4 or z.out/'film.mp4')
if __name__=='__main__':main()
