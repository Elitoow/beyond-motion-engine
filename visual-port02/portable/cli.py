import argparse,json,pathlib,sys
from api import Production,read
p=argparse.ArgumentParser(description='PME Portable visual reference');p.add_argument('command',choices=['validate','compile','snapshot','preview','render','export','produce']);p.add_argument('project');p.add_argument('--out',default='output');p.add_argument('--start',type=int,default=0);p.add_argument('--end',type=int);p.add_argument('--frame',type=int,default=0);p.add_argument('--mp4');a=p.parse_args()
try:
 q=Production(read(a.project));out=pathlib.Path(a.out)
 if a.command=='validate':print('PASS',q.frames,'frames')
 elif a.command=='compile':print(q.compile(out))
 elif a.command=='snapshot':print(json.dumps(q.snapshot(a.frame)))
 elif a.command=='preview':print(q.render(out,[a.frame]))
 elif a.command in ('render','produce'):print('rendered',len(q.render(out,range(a.start,a.end if a.end is not None else q.frames))))
 if a.command in ('export','produce'):print(q.export(out,a.mp4 or out/'film.mp4'))
except Exception as e:print(type(e).__name__+': '+str(e),file=sys.stderr);sys.exit(1)
