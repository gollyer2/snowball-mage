# Several drafts on one sheet, one after the other: pack.py out.jpg step columns names…
import sys
from PIL import Image
out, step, C, *names = sys.argv[1:]; step, C = int(step), int(C); W, H = 1920 // C, 1080 // C; rows = []
for n in names:
    s = Image.open(f'shots/clips/sheet_{n}.jpg'); k = []
    for r in range(s.height // 180):
        for c in range(6):
            t = s.crop((c * 320, r * 180, c * 320 + 320, r * 180 + 180))
            if t.resize((8, 8)).convert('L').getextrema()[1] > 12: k.append(t)
    k = k[::step]; h = (len(k) + C - 1) // C; o = Image.new('RGB', (C * W, h * H + 6))
    for i, t in enumerate(k): o.paste(t.resize((W, H), Image.LANCZOS), ((i % C) * W, (i // C) * H))
    rows.append(o)
o = Image.new('RGB', (C * W, sum(r.height for r in rows))); y = 0
for r in rows: o.paste(r, (0, y)); y += r.height
o.save(out, quality=90); print(out, o.size)
