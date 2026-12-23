# Finished films as one sheet to look at: look.py out.jpg frames id id …
import subprocess, sys
import imageio_ffmpeg, numpy as np
from PIL import Image
out, n, *ids = sys.argv[1:]; n = int(n); ff = imageio_ffmpeg.get_ffmpeg_exe(); W, H, w, h = 640, 360, 480, 270; cols = 4; rows = -(-n // cols)
sheet = Image.new('RGB', (w * cols, h * rows * len(ids)))
for r, i in enumerate(ids):
    raw = subprocess.run([ff, '-v', 'error', '-i', f'public/clips/{i}.webm', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], capture_output=True).stdout
    a = np.frombuffer(raw, np.uint8).reshape(-1, H, W, 3)
    for k in range(n): sheet.paste(Image.fromarray(a[int((k + .5) / n * len(a))]).resize((w, h)), (k % cols * w, (r * rows + k // cols) * h))
sheet.save(out, quality=90); print(sheet.size)
