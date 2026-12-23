# Distance field of a boulder, compiled: tilted beds, each a many-sided slab, cut by a few big planes.
import math

import numpy as np
from numba import njit, prange

from kit_treefield import vn


@njit(cache=True, fastmath=True)
def _sx(a, b, k):
    h = max(k - abs(a - b), 0.0) / k
    return max(a, b) + h * h * k * 0.25


@njit(cache=True, parallel=True, fastmath=True)
def rockfield(P, LY, PL, BIG, CR, d, k_in, k_cut, k_un, rough):
    """LY: lower and upper bound of each bed along d. PL: nx ny nz r bed. BIG: nx ny nz r.
    CR: nx ny nz offset width depth of the cracks."""
    out = np.empty(len(P))
    for i in prange(len(P)):
        x, y, z = P[i, 0], P[i, 1], P[i, 2]
        s = x * d[0] + y * d[1] + z * d[2] + 0.012 * vn(x * 2.3, y * 0.7, z * 2.3, 9)
        f = 9.0
        j = 0
        for q in range(len(LY)):
            g = _sx(s - LY[q, 1], LY[q, 0] - s, k_in)
            while j < len(PL) and PL[j, 4] == q:
                g = _sx(g, x * PL[j, 0] + y * PL[j, 1] + z * PL[j, 2] - PL[j, 3], k_in)
                j += 1
            h = max(k_un - abs(f - g), 0.0) / k_un
            f = min(f, g) - h * h * k_un * 0.25
        for j in range(len(BIG)):
            f = _sx(f, x * BIG[j, 0] + y * BIG[j, 1] + z * BIG[j, 2] - BIG[j, 3], k_cut)
        for j in range(len(CR)):
            q = abs(x * CR[j, 0] + y * CR[j, 1] + z * CR[j, 2] - CR[j, 3] - 0.03 * vn(x * 3.1, y * 3.1, z * 3.1, 21 + j))
            w = CR[j, 4] * (0.6 + 0.4 * min(max(1 + f / CR[j, 5], 0.0), 1.0))
            f = _sx(f, min(w - q, f + CR[j, 5]), 0.01)      # a groove with a blunt bottom
        out[i] = f + rough * (vn(x * 6.0, y * 6.0, z * 6.0, 3) + 0.6 * vn(x * 13.0, y * 13.0, z * 13.0, 4))
    return out
