"""Puts the finished build into release/snowball-mage.zip, index.html at the top, the way itch.io wants it.
    npm run pack"""
import os, sys, zipfile

here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
dist, out = os.path.join(here, 'dist'), os.path.join(here, 'release', 'snowball-mage.zip')
if not os.path.isfile(os.path.join(dist, 'index.html')):
    sys.exit('nothing built yet: npm run build')
os.makedirs(os.path.dirname(out), exist_ok=True)
files = sorted(os.path.join(d, f) for d, _, l in os.walk(dist) for f in l)
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for f in files:
        z.write(f, os.path.relpath(f, dist).replace(os.sep, '/'))
size, full = os.path.getsize(out), sum(map(os.path.getsize, files))
# itch.io takes at most 1000 files, 200 MB each and 500 MB together.
assert len(files) <= 1000 and full < 500e6 and max(map(os.path.getsize, files)) < 200e6
print(f'{out}: {len(files)} files, {size / 1048576:.1f} MB packed, {full / 1048576:.1f} MB unpacked')
