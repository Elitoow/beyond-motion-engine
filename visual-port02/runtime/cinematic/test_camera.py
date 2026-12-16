import unittest,copy,json,sys,pathlib,math,tempfile,random
import camera as C
import film as F
ROOT=pathlib.Path(sys.argv.pop(1)).resolve()
P=ROOT/'projects'
A=F.read(P/'camera-A.json');B=F.read(P/'camera-B.json');D=F.read(P/'camera-C.json')
film=F.read(P/'film.timeline.json')
class Tests(unittest.TestCase):
 def test_easing(self):
  for kind in ('linear','smoothstep','smootherstep'):
   s=[C.easing(i/100,kind) for i in range(101)]
   self.assertEqual((s[0],s[-1]),(0,1));self.assertTrue(all(a<=b for a,b in zip(s,s[1:])))
  self.assertLess(C.easing(.001,'smootherstep'),C.easing(.001,'smoothstep'))
 def test_easing_unknown(self):
  with self.assertRaises(ValueError):C.easing(.5,'magic')
 def test_all_tracks(self):
  for x in ('A','B','C'):F.prepare(P/'film.timeline.json',P/f'camera-{x}.json')
 def test_gap(self):
  q=copy.deepcopy(B);q['segments'][1]['start']+=1
  with self.assertRaises(ValueError):C.validate(q,576)
 def test_silent_cut(self):
  q=copy.deepcopy(B);q['segments'][2]['camera']['centerX']+=1
  with self.assertRaises(ValueError):C.validate(q,576)
 def test_bounds(self):
  q=copy.deepcopy(B);q['segments'][1]['to']['zoom']=2
  with self.assertRaises(ValueError):C.validate(q,576)
 def test_wrong_clock(self):
  q=copy.deepcopy(B);q['fps']=30
  with self.assertRaises(ValueError):C.validate(q,576)
 def test_bad_target(self):
  with self.assertRaises(ValueError):C.sample(D,180,{'other':320})
 def test_follow(self):
  self.assertEqual(C.sample(D,132,{'apressado':200,'calmo':400}),D['segments'][2]['camera'])
  a=C.sample(D,180,{'apressado':400,'calmo':440})
  self.assertEqual(a['centerX'],335)
 def test_exact_endpoint(self):
  self.assertEqual(C.sample(B,132),B['segments'][1]['to'])
 def test_explicit_cut(self):
  self.assertNotEqual(C.sample(D,287),C.sample(D,288))
 def test_frame_outside(self):
  with self.assertRaises(ValueError):C.sample(B,576)
 def test_determinism_reverse(self):
  frames=list(range(576));target={'apressado':200,'calmo':350}
  a={f:C.sample(D,f,target) for f in frames};random.Random(42).shuffle(frames)
  self.assertEqual(a,{f:C.sample(D,f,target) for f in frames})
 def test_actor_and_object_parity(self):
  for s in film['shots']:
   q=F.read(P/s['project'])
   for g,i in zip(range(s['globalStart'],s['globalEndExclusive']),range(s['localStart'],s['localEndExclusive'])):
    a=C.snapshot(q,i,A,g)
    for t in (B,D):
     b=C.snapshot(q,i,t,g)
     self.assertEqual(a['layers'][0]['children'],b['layers'][0]['children'])
 def test_static_exact_snapshot(self):
  for s in film['shots']:
   q=F.read(P/s['project']);i=s['localStart'];g=s['globalStart']
   with C.R.installed():a=C.T.snapshot(q,i)
   self.assertEqual(a,C.snapshot(q,i,A,g))
 def test_no_audio_shift(self):
  for s in film['shots']:
   for g,i in zip(range(s['globalStart'],s['globalEndExclusive']),range(s['localStart'],s['localEndExclusive'])):
    self.assertEqual(g*2000,(i+s['globalStart']-s['localStart'])*2000)
 def test_actual_render_and_resume(self):
  s=film['shots'][1];project=P/s['project'];i=120
  with tempfile.TemporaryDirectory() as path:
   p=pathlib.Path(path);a=C.render(project,p,[i],B);b=C.render(project,p,[i],B)
   self.assertEqual(a,b)
   q=copy.deepcopy(B);q['title']='changed signature'
   with self.assertRaises(ValueError):C.render(project,p,[i],q)
   (p/f'{i:04}.png').write_bytes(b'corrupt')
   with self.assertRaises(ValueError):C.render(project,p,[i],B)
if __name__=='__main__':unittest.main(verbosity=2)
