import unittest, tempfile, pathlib, copy, random, json, subprocess
from api import Production, read, digest, ROOT, C
P=ROOT/'examples';ref=read(P/'reference-C.json');meeting=read(P/'meeting.json')
class Tests(unittest.TestCase):
 def bad(self,fn):
  q=copy.deepcopy(meeting);fn(q)
  with self.assertRaises((ValueError,KeyError,__import__('jsonschema').ValidationError)):Production(q)
 def test_reference(self):
  p=Production(ref);self.assertEqual(p.frames,576);self.assertEqual(p.events['samplesPerChannel'],1152000)
 def test_camera_ledger(self):
  p=Production(ref);old=read(ROOT/'fixtures/C-approved-ledger.json');self.assertEqual(p.cameras,[x['camera'] for x in old]);self.assertEqual([i for s,i in p.mapping],[x['localFrame'] for x in old])
 def test_world_parity(self):
  p=Production(ref);f=read(ROOT/'projects/film.timeline.json');track=read(ROOT/'projects/camera-C.json')
  for s in f['shots']:
   q=read(ROOT/'projects'/s['project'])
   for g,i in zip(range(s['globalStart'],s['globalEndExclusive']),range(s['localStart'],s['localEndExclusive'])):
    a=C.snapshot(q,i,track,g);b=p.snapshot(g);self.assertEqual(a['layers'],b['layers']);self.assertEqual(a['background'],b['background'])
 def test_events(self):
  p=Production(ref);orig=read(ROOT/'projects/future_audio_timeline.original.json')
  for e in orig['events']:
   if e['event']=='cut':continue
   rows=p.events['actionStarts'] if e['event']=='action_start' else p.events['editorial']
   self.assertTrue(any(all(r.get(k)==e.get(k) for k in ('frame','sample','actor','event','target','action')) for r in rows),e)
  self.assertEqual([s['frame'] for s in p.events['cameraEvents'] if s['mode']=='cut'],[288])
 def test_random(self):
  p=Production(meeting);fs=list(range(96));a={i:digest(p.snapshot(i)) for i in fs};random.Random(1).shuffle(fs);self.assertEqual(a,{i:digest(p.snapshot(i)) for i in fs})
 def test_gap(self):self.bad(lambda q:q['shots'][1].update(start=49))
 def test_overlap(self):self.bad(lambda q:q['shots'][1].update(start=47))
 def test_duplicate_shot(self):self.bad(lambda q:q['shots'][1].update(id='first'))
 def test_bad_scene(self):self.bad(lambda q:q['shots'][1].update(scene='missing'))
 def test_local_overflow(self):self.bad(lambda q:q['shots'][1].update(localStart=90))
 def test_path_id(self):self.bad(lambda q:q['shots'][0].update(id='../bad'))
 def test_unknown_object(self):self.bad(lambda q:q['scenes']['meeting']['objects'][0].update(kind='bolt'))
 def test_unknown_operator(self):self.bad(lambda q:q['scenes']['meeting']['actors'][0]['actions'][0].update(type='wave'))
 def test_action_gap(self):self.bad(lambda q:q['scenes']['meeting']['actors'][0]['actions'][1].update(start=2.75))
 def test_unaligned_action(self):
  def m(q):q['scenes']['meeting']['actors'][0]['actions'][0]['end']=2.51;q['scenes']['meeting']['actors'][0]['actions'][1]['start']=2.51
  self.bad(m)
 def test_follow_target(self):
  def m(q):q['camera']['segments'][1].update(mode='follow',targets=['missing'],blendFrames=12)
  self.bad(m)
 def test_event_outside(self):self.bad(lambda q:q.update(editorialEvents=[dict(frame=96,event='cue',source='author')]))
 def test_event_bad_actor(self):self.bad(lambda q:q.update(editorialEvents=[dict(frame=20,event='cue',source='author',actor='missing')]))
 def test_audio_disabled(self):self.bad(lambda q:q.update(audio={'enabled':True}))
 def test_out_of_range(self):
  p=Production(meeting)
  for i in (-1,96,True):
   with self.assertRaises(ValueError):p.snapshot(i)
 def test_compile_immutable(self):
  p=Production(meeting)
  with tempfile.TemporaryDirectory() as d:
   c=p.compile(d);p.compile(d);(c/'camera.json').write_text('{}')
   with self.assertRaises(ValueError):p.compile(d)
 def test_render_resume(self):
  p=Production(meeting)
  with tempfile.TemporaryDirectory() as d,tempfile.TemporaryDirectory() as e:
   a=p.render(d,[0,47,48,95]);b=p.render(d,[95,0,48,47]);self.assertEqual(a,b)
   c=p.render(e,[48,95]);c=p.render(e,[0,47])+c;self.assertEqual([r['sha256'] for r in a],[r['sha256'] for r in c]);r=pathlib.Path(d)/'frames/first/0000.json';j=read(r);j['frame']=1;r.write_text(json.dumps(j))
   with self.assertRaises(ValueError):p.render(d,[0])
   j['frame']=0;r.write_text(json.dumps(j));r.with_suffix('.png').write_bytes(b'bad')
   with self.assertRaises(ValueError):p.render(d,[0])
   r.unlink();r.with_suffix('.png').unlink();self.assertEqual(p.render(d,[0])[0]['sha256'],a[0]['sha256'])
 def test_export_missing(self):
  p=Production(meeting)
  with tempfile.TemporaryDirectory() as d:
   p.render(d,[0]);
   with self.assertRaises((FileNotFoundError,ValueError)):p.export(d,pathlib.Path(d)/'bad.mp4')
if __name__=='__main__':unittest.main(verbosity=2)
