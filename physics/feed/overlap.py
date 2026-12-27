"""Clip all chart triangles to the registered ray region, without a sampling grid."""

import numpy as np
from chart import PITCH, N, Q, u


def coverage(x, tri, d):
    # Enclose all eligible eight-ply rays with the wedge clipped to
    # a conservative longitudinal range, independently of sampling.
    origins = Q * PITCH
    offsets = origins @ N.T
    low, high = 4.6, 12.72
    target = np.max(offsets, 0)
    area = (
        (high - low)
        * (((high + low) / 2) * np.sin(u) - target[1] - target[0] * np.cos(u))
        / np.cos(u)
    )
    if not low < origins[0, 1] + 6 * np.cos(0.9 * u) or not high > origins[0, 1] + 14:
        raise ValueError("probe range not covered")
    margins = []
    err = []
    for j in range(4):
        angle = (j + j % 2) * u
        s = (-1) ** j
        R = np.array(
            [[-s * np.sin(angle), s * np.cos(angle)], [np.cos(angle), np.sin(angle)]]
        )
        for side in [-1, 1]:
            A = R @ np.diag([1, side])
            # A maps developed coordinates to the flat packet, up to
            # translation. Both components of N @ A @ q must be positive
            # for a point labelled q to belong to this material sector.
            coords = x @ A.T + origins[j]
            vals = np.column_stack(
                [coords @ N.T - target, coords[:, 1] - low, high - coords[:, 1]]
            )
            end = (x - d) @ A.T @ N.T
            pts = np.column_stack([coords, vals, end])
            active = np.all(vals[tri].max(1) >= -1e-10, axis=1)
            total = 0.0
            closest = np.inf
            for t in tri[active]:
                # Clip while interpolating signed distances to the two
                # angular boundaries evaluated at the end of motion.
                v = pts[t]
                for k in range(2, 6):
                    if not len(v):
                        break
                    p = v[-1]
                    out = []
                    for q in v:
                        if (p[k] < 0) != (q[k] < 0):
                            out.append(p + p[k] / (p[k] - q[k]) * (q - p))
                        if q[k] >= 0:
                            out.append(q)
                        p = q
                    v = out
                if len(v) < 3:
                    continue
                v = np.array(v)
                m, n = v[:, :2].T
                total += abs(m @ np.roll(n, 1) - n @ np.roll(m, 1)) / 2
                closest = min(closest, v[:, 6:].min())
            margins.append(float(closest))
            err.append(abs(total - area))

    if not (max(err) < 1e-8 and min(margins) >= -1e-10 and np.isfinite(margins).all()):
        raise ValueError(f"material leaves its original sector: {margins}")
    return float(area), min(margins)
