"""Track the two moving sides over a fixed rectangular pad in X,U."""

import numpy as np

base = 1.36 - 0.5 * np.pi * 1.83
low = np.array([47, 6])
high = np.array([54, 8])


def clipped(p, low=low, high=high):
    # Clip a triangle together with its original labels. A triangle can
    # span tens of millimetres on either side of the observation window.
    poly = list(p)
    for j in (0, 1):
        for boundary, side in ((low[j], 1), (high[j], -1)):
            if not poly:
                return []
            result = []
            a = poly[-1]
            for b in poly:
                u = side * (a[j] - boundary)
                v = side * (b[j] - boundary)
                if u * v < 0:
                    result.append(a + u / (u - v) * (b - a))
                if v >= 0:
                    result.append(b)
                a = b
            poly = result
    return poly


def stack(faces, poses, k):
    pts = poses[k]
    heights = (
        base
        + np.array([-1.914, -1.83, 1.83, 1.914])[:, None]
        + np.array([-0.036, 0.036])
    ).ravel()
    levels = np.arange(*{24: (2, 6), 76: (2, 8), 128: (0, 8)}[k])
    tri = pts[faces][:, :, :2]
    ids = faces[((tri.max(1) >= low) & (tri.min(1) <= high)).all(1)]
    pieces = []
    keep = []
    for i, p in enumerate(pts[ids]):
        poly = clipped(np.column_stack([p, poses[0, ids[i]][:, [0, 2]]]))
        if len(poly):
            pieces.extend(poly)
            keep.append(i)
    ids = ids[keep]
    p = pts[ids]
    index = abs(p[:, 0, 2, None] - heights).argmin(1)
    if not np.array_equal(np.unique(index), levels):
        raise ValueError(("surfaces", k, np.unique(index)))
    err = abs(p[:, :, 2] - heights[index, None]).max()
    points = np.array(pieces)
    theta = (abs(points[:, 2, None] - heights).argmin(1) // 2 - 1.5) * np.pi / 8
    x, y = points[:, 3:5].T
    margin = min(
        (
            s
            * (y * np.cos(theta - s * np.pi / 16) - x * np.sin(theta - s * np.pi / 16))
        ).min()
        for s in (-1, 1)
    )
    a, b, c = p.transpose(1, 0, 2)
    u, v = b - a, c - a
    det = np.cross(u, v)[:, 2]
    if not (err < 1e-6 and margin > 0 and (det * (1 - 2 * (index % 2))).min() > 0):
        raise ValueError(("pad", k, err, margin, (det * (1 - 2 * (index % 2))).min()))
    # Same outward orientation and level within each uninterrupted
    # sheet. Fix its covering number using an interior point.
    h = [50.53, 7.012] - a[:, :2]
    s = (h[:, 0] * v[:, 1] - h[:, 1] * v[:, 0]) / det
    t = (u[:, 0] * h[:, 1] - u[:, 1] * h[:, 0]) / det
    edge = np.minimum.reduce([1 - s - t, s, t])
    if not (
        abs(edge).min() > 1e-9 and np.array_equal(np.sort(index[edge > 0]), levels)
    ):
        raise ValueError("ambiguous ray")
    print(
        k, len(ids), "err", err, "sector margin", margin, "layers", 1 + levels[::2] // 2
    )
    return ids


def outside(
    faces,
    poses,
    start,
    sign,
    fixed,
    *,
    low=low,
    high=high,
    base=base,
    radius=1.83,
    steps=52,
):
    count = 0
    gap = np.inf
    a = poses[start]
    for k in range(start, start + steps):
        b = poses[k + 1]
        moved = (a != b).any(1)
        if moved[fixed].any():
            raise ValueError(("stationary pad moved", k))
        lo = np.minimum(a[:, :2], b[:, :2])[faces].min(1)
        hi = np.maximum(a[:, :2], b[:, :2])[faces].max(1)
        ids = faces[((hi >= low) & (lo <= high)).all(1) & moved[faces].any(1)]
        if len(ids):
            # Each linearly swept triangle lies inside the convex hull of
            # its six endpoints. Certify separation using a support line of
            # that projected hull or a coordinate axis of the rectangle.
            p = np.concatenate([a[ids], b[ids]], axis=1)
            q = p[:, :, :2] - (low + high) * 0.5
            i, j = np.triu_indices(6, 1)
            d = q[:, i] - q[:, j]
            axes = d[:, :, [1, 0]] * [1, -1]
            dots = axes @ q.transpose(0, 2, 1)
            support = abs(axes) @ ((high - low) * 0.5)
            separate = (
                (dots.min(2) > support + 1e-8) | (dots.max(2) < -support - 1e-8)
            ).any(1)
            for r in p[~separate]:
                gap = min(gap, (sign * (r[:, 2] - base)).min() - radius - 0.036 - 1e-6)
                count += 1
        a = b
    if not (count and gap > 0.01199):
        raise ValueError(("entry", start, count, gap))
    print(start, start + steps, "swept", count, "gap", gap)


def check(faces, poses):
    frames = poses[:129, :, [0, 2, 1]].astype(float)
    for k, sign in [(24, 1), (76, -1)]:
        fixed = stack(faces, frames, k)
        outside(faces, frames, k, sign, fixed)
    stack(faces, frames, 128)
