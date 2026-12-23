# The rock of the cliffs: broken in facets, laid in beds. Seamless, 1024 px, for about nine metres.
# python tools/tex/rock.py    -> public/tex/rock_n.jpg (normal, cavity) and rock_c.jpg (brightness, hue, height)
import numpy as np
from PIL import Image
from scipy.interpolate import LinearNDInterpolator
from scipy.ndimage import gaussian_filter, map_coordinates
N = 1024
rs = np.random.RandomState(11)
yy, xx = np.mgrid[0:N, 0:N] / N

def noise(f, seed, fy=None):          # smooth periodic noise, about -1..1
    fy = fy or f
    g = np.random.RandomState(seed).randn(fy, f)
    return np.clip(map_coordinates(g, [yy * fy, xx * f], order=3, mode='grid-wrap') * 0.8, -1.6, 1.6)

def facets(nx, ny, seed, amp, warp):  # a crumpled sheet: random points, flat triangles between them
    r = np.random.RandomState(seed)
    i, j = np.meshgrid(np.arange(nx), np.arange(ny))
    p = np.stack([(i + 0.5 * (j % 2) + r.uniform(-.46, .46, i.shape)) / nx, (j + r.uniform(-.46, .46, i.shape)) / ny], -1).reshape(-1, 2) % 1
    h = r.uniform(-1, 1, len(p))
    P = np.concatenate([p + [a, b] for a in (-1, 0, 1) for b in (-1, 0, 1)]); H = np.tile(h, 9)
    k = np.all((P > -.35) & (P < 1.35), axis=1)
    f = LinearNDInterpolator(P[k], H[k])
    X, Y = xx + warp * noise(5, seed + 1), yy + warp * noise(5, seed + 2)
    return amp * f(X, Y)

beds = yy + 0.030 * noise(3, 3) + 0.010 * noise(9, 4)
steps = 7
b = beds * steps + 0.32 * np.sin(2 * np.pi * beds) + 0.14 * np.sin(4 * np.pi * beds + 1); fr = b - np.floor(b)   # thick beds and thin ones
off = np.random.RandomState(8).uniform(-1, 1, steps)
here = np.clip(0.35 + 0.9 * noise(3, 71) + 0.5 * noise(7, 72), 0, 1)              # where the beds can be seen at all
ledge = gaussian_filter(off[np.floor(b).astype(int) % steps], 2.2, mode='wrap') * 0.022   # each bed stands out or back a little
ledge = ledge - 0.011 * np.exp(-(np.minimum(fr, 1 - fr) / 0.05) ** 2)    # and is worn away at the joint
h = facets(5, 7, 21, 0.115, .012) + facets(13, 20, 22, 0.034, .006) + facets(38, 60, 23, 0.0095, .003) + ledge * here
# a few long cracks, not a net of them
cr = np.abs(noise(4, 31, 2) + 0.35 * noise(11, 32)); crack = np.exp(-(cr / 0.022) ** 2) * np.clip(noise(3, 33) + 0.2, 0, 1)
h = gaussian_filter(h, 1.1, mode='wrap') - 0.020 * gaussian_filter(crack, 0.8, mode='wrap') + 0.0016 * noise(120, 41) + 0.0010 * noise(256, 42)
k = 0.60 * N
gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / 2 * k; gy = -(np.roll(h, -1, 0) - np.roll(h, 1, 0)) / 2 * k
n = np.stack([-gx, -gy, np.ones_like(h)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
cav = np.clip(1 - 9 * np.clip(gaussian_filter(h, 22, mode='wrap') - h, 0, None) - 30 * np.clip(gaussian_filter(h, 4, mode='wrap') - h, 0, None), 0.25, 1)
edge = np.clip((h - gaussian_filter(h, 3, mode='wrap')) * 34, -0.12, 0.16)
tone = 0.5 + 0.10 * noise(6, 51) + 0.06 * noise(23, 52) + 0.06 * off[(np.floor(b).astype(int) * 3 + 1) % steps] * here + edge + 0.10 * (n[..., 1])
tone *= 0.55 + 0.45 * cav
hue = np.clip(0.5 + 0.30 * noise(4, 61) + 0.25 * off[np.floor(b).astype(int) % steps] + 0.10 * noise(31, 62), 0, 1)
hh = (h - h.min()) / (h.max() - h.min())
u8 = lambda a: np.clip(a * 255 + .5, 0, 255).astype(np.uint8)
Image.fromarray(np.stack([u8(n[..., 0] * .5 + .5), u8(n[..., 1] * .5 + .5), u8(cav)], -1)).save('public/tex/rock_n.jpg', quality=93, subsampling=0)
Image.fromarray(np.stack([u8(np.clip(tone, .06, .95)), u8(hue), u8(hh)], -1)).save('public/tex/rock_c.jpg', quality=90, subsampling=0)
# a look at it, lit from the upper left
L = np.array([-.5, .55, .67]); sh = np.clip((n * L).sum(-1), 0, 1) * tone * 1.7
Image.fromarray(np.tile(u8(np.clip(sh, 0, 1)), (2, 2))).resize((1200, 1200)).save('shots/game/s_rock.jpg', quality=88)
print('ok', gx.std(), gy.std())
