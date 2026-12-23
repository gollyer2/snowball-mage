# A loop out of single pictures, 30 a second: encode.py out.webm folder width height names…
import sys, subprocess
import imageio_ffmpeg
from PIL import Image
out, d, w, h, *names = sys.argv[1:]; w, h = int(w), int(h)
cmd = [imageio_ffmpeg.get_ffmpeg_exe(), '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{w}x{h}', '-r', '30', '-i', '-', '-an',
       '-vf', 'scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
       '-c:v', 'libvpx-vp9', '-crf', '35', '-b:v', '0', '-g', '240', '-row-mt', '1', '-deadline', 'good', '-cpu-used', '2', out]
p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
for n in names: p.stdin.write(Image.open(f'{d}/{n}').convert('RGB').resize((w, h), Image.LANCZOS).tobytes())
p.stdin.close(); sys.exit(p.wait())
