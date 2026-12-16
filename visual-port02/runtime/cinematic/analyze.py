"""Conservative geometry envelopes for the current zero-rotation pictogram scene.
Does not infer pixel segmentation; excludes the intentional ground line.
"""
import camera as C
import film as F
import json, math, pathlib, sys
def bbox(node):
 typ=node['type'];x=node.get('x',0);y=node.get('y',0);sx=node.get('sx',1);sy=node.get('sy',1)
 if node.get('rot',0)!=0:raise ValueError('analysis does not handle rotation')
 if typ=='group':
  bs=[bbox(n) for n in node['children']];lo=min(v[0] for v in bs);hi=max(v[2] for v in bs);ly=min(v[1] for v in bs);hy=max(v[3] for v in bs)
 elif typ in ('rect','ellipse'):
  lo=-node['w']/2;hi=-lo;ly=-node['h']/2;hy=-ly
 elif typ in ('line','polygon','path'):
  pts=node['points'] if typ!='path' else [tuple(cmd[k:k+2]) for cmd in node['commands'] for k in range(1,len(cmd),2)]
  pad=node.get('lineWidth',0)/2;lo=min(z[0] for z in pts)-pad;hi=max(z[0] for z in pts)+pad;ly=min(z[1] for z in pts)-pad;hy=max(z[1] for z in pts)+pad
 else:raise ValueError(typ)
 xx=sorted([x+lo*sx,x+hi*sx]);yy=sorted([y+ly*sy,y+hy*sy]);return xx[0],yy[0],xx[1],yy[1]
def analyze(film,track):
 f,t=F.prepare(film,track);cams=[];outside=[];margins=[]
 for s in f['shots']:
  q=F.read(pathlib.Path(film).parent/s['project'])
  for g,l in zip(range(s['globalStart'],s['globalEndExclusive']),range(s['localStart'],s['localEndExclusive'])):
   cam=C.sample(t,g,C.targets(q,l));cams.append(cam);snap=C.snapshot(q,l,t,g);z=cam['zoom'];cx=cam['centerX'];cy=cam['centerY']
   for n in snap['layers'][0]['children']:
    if not n.get('name'):continue
    x0,y0,x1,y1=bbox(n);m=min(320+(x0-cx)*z,180+(y0-cy)*z,320-(x1-cx)*z,180-(y1-cy)*z)
    margins.append(m)
    if m<0:outside.append([g,n['name'],round(m,4)])
 cuts=[s['start'] for s in t['segments'] if s['mode']=='cut']
 diffs=[abs(a['zoom']-b['zoom']) for a,b in zip(cams,cams[1:])]
 xy=[math.hypot(a['centerX']-b['centerX'],a['centerY']-b['centerY']) for a,b in zip(cams,cams[1:])]
 return dict(cut_frames=cuts,max_zoom_step=max(diffs),max_pan_step=max(xy),max_smooth_zoom_step=max((v for i,v in enumerate(diffs,1) if i not in cuts),default=0),max_smooth_pan_step=max((v for i,v in enumerate(xy,1) if i not in cuts),default=0),frames_with_outside_envelope=len(set(a[0] for a in outside)),entity_frame_outside=len(outside),min_envelope_margin=min(margins),outside=outside)
if __name__=='__main__':print(json.dumps(analyze(sys.argv[1],sys.argv[2]),indent=2))
