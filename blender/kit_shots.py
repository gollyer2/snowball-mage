# Contact sheets of the kit as the game shows it. Set SHOT before running.
import time


def sheet(names, name, mat='stone', size=(1, 1, 1), plain=False, yaw=0.5, step=1.4, lo=True, eye=None, wide=(1100, 560), pitch=0.0, row=1.8, lens=46, textured=True, az=-55, el=28, seedy=True, y=None):
    stage()
    lights(az=az, el=el, sun=3.6, fill=0.6)
    ground(14, -0.01)
    n = len(names)
    for i, k in enumerate(names):
        yy = size[1] / 2 if y is None else y
        place(k, size, (i * step - (n - 1) * step / 2, yy, 0), yaw=yaw, pitch=pitch, mat=mat, plain=plain, textured=textured, seed=i * 1.7 if seedy else 0)
        if lo:
            place(k + "_lo", size, (i * step - (n - 1) * step / 2, yy, -row), yaw=yaw, pitch=pitch, mat=mat, plain=plain, textured=textured, seed=i * 1.7)
    w = n * step
    eye = eye or (0, 0.55 * w + 0.6, 1.25 * w + 1.0)
    return shot(name, eye, (0, size[1] * 0.35, -row * 0.3 if lo else 0), wide, lens)
