import sys,pathlib,json,concurrent.futures
root=pathlib.Path(__file__).resolve().parent
sys.path.insert(0,str(root/'runtime/cinematic'))
import camera as C
import film as F
p=root/'projects';film=F.read(p/'film.timeline.json');track=F.read(p/'camera-A.json')
def trial(n):
 return C.render(p/'shot-02.json',root/'duration-trials'/str(n),range(96,144),F.read(root/'duration-trials'/f'{n}.json'))
if __name__=='__main__':
 with concurrent.futures.ProcessPoolExecutor(max_workers=2) as ex: list(ex.map(trial,[12,24,36,48]))
 for s in film['shots']:
  i=(s['localStart']+s['localEndExclusive'])//2
  C.render(p/s['project'],root/'evidence/replay-A'/s['id'],[i],track,s['globalStart']-s['localStart'])
