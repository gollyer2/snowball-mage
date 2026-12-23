"""Paste stills side by side: python boss_sheet.py out.png cols cell file file ..."""
import sys
from PIL import Image, ImageDraw
out, cols, cell = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
fs = sys.argv[4:]
ims = []
for f in fs:
    im = Image.open(f).convert("RGB")
    k = cell / max(im.size)
    im = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
    ims.append((f, im))
h = max(i.height for _, i in ims)
rows = (len(ims) + cols - 1) // cols
S = Image.new("RGB", (cols * cell, rows * h), (20, 20, 24))
d = ImageDraw.Draw(S)
for k, (f, im) in enumerate(ims):
    x, y = (k % cols) * cell, (k // cols) * h
    S.paste(im, (x, y))
    d.text((x + 5, y + 4), f.replace("\\", "/").split("/")[-1].rsplit(".", 1)[0], fill=(255, 255, 255))
S.save(out)
print(S.size)
