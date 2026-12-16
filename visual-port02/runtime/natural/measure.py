"""Reproduce joint-space comparison metrics; logical pixels."""
import natural as N
import math,statistics,json
def metrics(q,fn,old=False):
 a=q['actors'][0];rows=[]
 for i in range(q['seconds']*24):
  j=N.joints(q,a,i/24,fn);v=j['pose']
  support=v.get('_support',[abs(f[1])<1e-5 for f in v['feet']])
  rows.append((j,support))
 slips=[];grounderr=[];lengtherr=[];jumps=[];acc=[]
 for i,(j,sup) in enumerate(rows):
  for k,l in enumerate(j['legs']):
   if sup[k]:grounderr.append(abs(l[-1][1]-(q.get('ground',276)-4)))
   for x,y in zip(l,l[1:]):lengtherr.append(abs(math.dist(x,y)-23))
   if i and sup[k] and rows[i-1][1][k]:slips.append(abs(l[-1][0]-rows[i-1][0]['legs'][k][-1][0]))
  for l in j['arms']:
   for x,y in zip(l,l[1:]):lengtherr.append(abs(math.dist(x,y)-20))
  if i:
   prev=rows[i-1][0]
   jumps.append(max(math.dist(a,b) for key in ['arms','legs'] for aa,bb in zip(j[key],prev[key]) for a,b in zip(aa,bb)))
  if i>=2:
   prev=rows[i-1][0];pr=rows[i-2][0]
   acc.append(max(math.hypot(a[0]-2*b[0]+c[0],a[1]-2*b[1]+c[1]) for key in ['arms','legs'] for aa,bb,cc in zip(j[key],prev[key],pr[key]) for a,b,c in zip(aa,bb,cc)))
 return dict(supportPairs=len(slips),medianSlip=statistics.median(slips),maxSlip=max(slips),maxGroundError=max(grounderr),maxLimbLengthError=max(lengtherr),maxJointStep=max(jumps),maxJointSecondDiff=max(acc)),rows

if __name__=="__main__":
 results={}
 for name in "ABCDE":
  q=N.T.read(N.R/"projects"/(name+".json"))
  old=N.T.read(N.R/"projects"/(name+"-baseline.json"))
  m,j=metrics(q,N.pose);om,oj=metrics(old,N.A.pose)
  if name in "DE":
   o=q["objects"][0];errors=[];older=[]
   for i,(jj,sup) in enumerate(j):
    v=jj["pose"];tar=v["_target"]
    if v["_weight"]>=.999:
     errors.append(math.dist(jj["arms"][1][-1],(v["_root0"]+tar[0]*v["face"],276+tar[1])))
     with N.A.installed():
      oo=N.A.objectnodes(old["objects"][0],i/24,old,"#000","#fff")
     oldtar=(oo["x"]-20*o["scale"],oo["y"]-(15 if name=="D" else 27)*o["scale"])
     older.append(math.dist(oj[i][0]["arms"][1][-1],oldtar))
   for mm,err in [(m,errors),(om,older)]:
    mm.update(handGripSamples=len(err),maxHandGripError=max(err),medianHandGripError=statistics.median(err))
  if name=="C":
   for mm,js in [(m,j),(om,oj)]:
    mm["medianSeatProxyError"]=statistics.median(abs(jj["pelvis"][1]+4-(276-43*.75)) for jj,_ in js[40:54])
  results[name]={"new":m,"old":om}
 print(json.dumps(results,indent=2))
