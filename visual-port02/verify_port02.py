from pathlib import Path
import hashlib
r=Path(__file__).resolve().parent;rows=(r/'PORT02_SHA256SUMS.txt').read_text().splitlines()
for line in rows:
 h,p=line.split('  ',1)
 if hashlib.sha256((r/p).read_bytes()).hexdigest()!=h:raise SystemExit('FAIL '+p)
print('PASS',len(rows),'files')
