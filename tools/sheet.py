# Puts several pictures from shots/game on one sheet: python tools/sheet.py out.jpg cols width name1 name2 ...
import sys
from PIL import Image
out, cols, w, names = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4:]
im = [Image.open(f"shots/game/{n}.jpg") for n in names]
h = round(im[0].height * w / im[0].width)
rows = -(-len(im) // cols)
s = Image.new('RGB', (cols * w, rows * h))
for k, i in enumerate(im):
    s.paste(i.resize((w, h), Image.LANCZOS), (k % cols * w, k // cols * h))
s.save(f'shots/game/{out}', quality=90)
print(s.size)
