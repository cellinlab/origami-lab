"""Continue the 98-control solution while encouraging clearance and a smaller envelope.

The penalties here propose displacements. Only the separate full space-time
test on the serialized trajectory can rule out interpenetration.
"""

from dataclasses import dataclass

import numpy as np
from fit import chart, shape
from projection import projector
from scipy import sparse as sp
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree


def separation(Q, maps, S, U, V, x, y, sep):
    # Pair likely opposing flaps in the previous configuration in the XZ
    # projection. Linearize their separation on the outer flap normal.
    p = S @ Q
    ids = np.flatnonzero((x >= y + 3) & (x > 9))
    outer = np.flatnonzero((y > x + 2) & (y > 8))
    near = cKDTree(p[outer, ::2])
    d, k = near.query(p[ids, ::2])
    i, j = ids[d < 2], outer[k[d < 2]]
    a, b = U[j] @ Q, V[j] @ Q
    no = np.cross(a, b)
    no /= np.linalg.norm(no, axis=1)[:, None]
    no = np.where(no[:, 1:2] < 0, -no, no)
    c = (no * (p[j] - p[i])).sum(1)
    act = (no[:, 1] > 0.5) & (c < sep + 1.7)
    j, i, no = j[act], i[act], no[act]
    D = S[j] - S[i]
    rows = [
        sp.hstack(
            [D.multiply(no[:, z, None]) @ m for z, m in enumerate(maps)], format="csr"
        )
    ]
    # Symmetric partners across either coordinate plane.
    for z, mask in enumerate([x, y]):
        sel = (mask > 1.8) & (p[:, z] < sep + 1.7)
        H = S[sel]
        rows.append(
            sp.hstack(
                [
                    H @ m if r == z else sp.csr_matrix((H.shape[0], m.shape[1]))
                    for r, m in enumerate(maps)
                ],
                format="csr",
            )
        )
    return sp.vstack(rows, format="csr")


@dataclass(frozen=True)
class Band:
    end: int
    samples: int
    window: int
    radius: int
    density: int
    repair: int
    sep: float
    limit: float
    penalty: float
    iterations: int
    momentum: float
    guide: float
    squeeze: float
    seed: float | None = None
    tip: float = 2


bands = (
    Band(108, 2, 10, 18, 5, 16, 0.28, 0.0155, 50, 5, 0.86, 0.016, 0.09),
    Band(118, 2, 15, 26, 5, 19, 0.44, 0.015, 40, 5, 0.86, 0.015, 0.1),
    Band(125, 3, 15, 26, 4, 27, 0.29, 0.0155, 36, 7, 0.85, 0.015, 0.1, 0.75),
)


def blur(q, r):
    return gaussian_filter(q.reshape(115, 115, 3), (r, r, 0), mode="nearest").reshape(
        -1, 3
    )


def continue_fold(start, solver):
    x, y, *_ = chart(112)
    rest = np.c_[x, y, np.zeros_like(x)]
    assert len(start) == 98
    # Continue from the exact previously published poles, after rounding.
    result = list(rest + np.rint((start - rest) * 2**22) / 2**22)
    Q = result[-1]
    prev = Q - blur((Q - result[-7]) / 6, 1.5)
    for band in bands:
        _, fit = solver(112, carry=True, band=band)
        fix = projector(112, band.repair, 6)
        for j in range(len(result) + 1, band.end + 1):
            target = shape(x, y, 0.0125 * j)
            inc = target - shape(x, y, 0.0125 * (j - 1))
            pred = Q + band.momentum * (Q - prev) + (1 - band.momentum) * blur(inc, 3)
            seed = pred.copy() if band.seed is None else Q + band.seed * (pred - Q)
            pred += band.guide * blur(target - pred, 6)
            a = abs(Q[:, 1])
            if band is bands[0]:
                taper = np.clip((a - 8) / 20, 0, 1)
                edge = np.clip(1 - abs(y) / 90, 0, 1)
            else:
                # Concentrate the closing motion on the protruding region.
                taper = np.clip((a - 0.6 * np.max(a)) / (0.4 * np.max(a)), 0, 1)
                edge = np.clip((90 - abs(y)) / 25, 0, 1)
            pred[:, 1] -= band.squeeze * taper * np.sign(Q[:, 1]) * edge
            trial = fit(
                seed,
                0.016,
                band.limit,
                band.penalty,
                band.iterations,
                desired=pred,
                previous=Q,
            )
            late = band.seed is not None
            prev, Q = (
                Q,
                fix(
                    trial,
                    g=0.019,
                    margin=0.0006,
                    mu=1e-5,
                    imax=240 if late else 180,
                    count=14 if late else 12,
                    step=0.35 if late else 0.4,
                ),
            )
            result.append(Q)
            print("closing control", j, flush=True)
    # An interior time still exceeded the screen between two good knots.
    # Apply the minimum-norm correction to the four incident time poles.
    q = np.asarray(result)
    u = 108.4 - 108
    v = 1 - u
    w = np.array(
        [
            (v**3) / 6,
            (3 * u**3 - 6 * u * u + 4) / 6,
            (3 * v**3 - 6 * v * v + 4) / 6,
            (u**3) / 6,
        ]
    )
    chunk = q[106:110]
    z = np.einsum("i,ijk->jk", w, chunk)
    fix = projector(112, 20, 6)
    dz = fix(z, g=0.019, margin=0.0006, mu=1e-5, imax=180, count=14, step=0.4) - z
    chunk += (w / (w @ w))[:, None, None] * dz
    return q
