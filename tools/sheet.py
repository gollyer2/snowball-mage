# Puts pictures side by side: sheet.py OUT COLUMNS WIDTH name name:FROM-TO[:STEP] ...  (names inside shots/game)
import os
import sys
from PIL import Image

out, cols, width, asked = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), []
for n in sys.argv[4:]:
    if ':' in n:
        n, span, *step = n.split(':')
        a, b = (int(v) for v in (span.split('-') * 2)[:2])
        asked += [f'{n}_{i:02d}' for i in range(a, b + 1, int(step[0]) if step else 1)]
    else:
        asked.append(n)
im = [Image.open(f'shots/game/{n}.jpg') for n in asked if os.path.exists(f'shots/game/{n}.jpg')]
h = round(width * im[0].height / im[0].width)
sheet = Image.new('RGB', (cols * width, -(-len(im) // cols) * h))
for i, p in enumerate(im):
    sheet.paste(p.convert('RGB').resize((width, h), Image.LANCZOS), (i % cols * width, i // cols * h))
sheet.save('shots/game/' + out, quality=90)
print(out, sheet.size, len(im), 'pictures')
