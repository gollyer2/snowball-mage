# One sheet out of the pictures of a draft: sheet.py out.jpg folder names…
import sys
from PIL import Image
out, d, *names = sys.argv[1:]; W, H, C = 320, 180, 6
rows = (len(names) + C - 1) // C; im = Image.new('RGB', (W * C, H * rows))
for i, n in enumerate(names): im.paste(Image.open(f'{d}/{n}').resize((W, H), Image.LANCZOS), ((i % C) * W, (i // C) * H))
im.save(out, quality=88)
