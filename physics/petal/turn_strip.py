"""Bound the continuous strip of four-layer coverage, including the moving rim.

Run after turn_order and the closed-shell self-intersection checks. The outer
ray anchors depth order. Check every triangle that can meet the strip, so
sweeping the ray inward changes its stack only at the two free-edge curves.
"""

import sys

import numpy as np
from closure_check import read
from closure_order import M, N, coeff, station_y, xs

EPS = 1e-8


def hull(p):
    # The swept triangle lies in the convex hull of its six corners.
    # Extreme x at fixed y is attained on one of the 15 segments.
    x, y = -p[..., 0], p[..., 1] - station_y
    if (abs(y) < EPS).any():
        raise ValueError("vertex on the section at a knot")
    i, j = np.triu_indices(y.shape[-1], 1)
    a, b = y[:, :, i], y[:, :, j]
    use = (a > 0) != (b > 0)
    v = x[:, :, i] + (x[:, :, j] - x[:, :, i]) * a / np.where(use, a - b, 1)
    return np.where(use, v, np.inf).min(2), np.where(use, v, -np.inf).max(2)


def through(edge):
    return hull(np.concatenate([edge[:-1], edge[1:]], axis=2))


def edges(q, start, stop=xs[-1]):
    # Restrict the rim to the rows which can actually meet the plane.
    p = q[:, np.array([0, N])[:, None] + M * np.arange(M), :2] - [0, station_y]
    y = p[..., 1]
    crossings = (y > 0).sum(-1)
    lo, hi = int(crossings.min()) - 1, int(crossings.max())
    if not (
        0 <= lo < hi < M
        and (y[:, :, : lo + 1] > EPS).all()
        and (y[:, :, hi:] < -EPS).all()
        and (np.diff(y[:, :, lo : hi + 1], axis=-1) < -EPS).all()
    ):
        raise ValueError("rim not monotone across section")
    # Split whenever the triangle owning a rim hit changes.
    r = p[:, :, lo : hi + 1]
    dy = np.diff(r[..., 1], axis=0)
    inside = r[:-1, ..., 1] * r[1:, ..., 1] < 0
    k, i, j = inside.nonzero()
    t = -r[k, i, j, 1] / dy[k, i, j]
    times = np.sort(np.r_[np.arange(len(q)), k + t])
    if np.diff(times).min() < EPS:
        raise ValueError("coincident rim crossings")
    k = np.minimum(np.floor(times).astype(int), len(q) - 2)
    split = r[k] + (times - k)[:, None, None, None] * (r[k + 1] - r[k])
    mid = (split[1:] + split[:-1]) / 2
    data = []
    for i in range(2):
        # At each skin the distance to the axis is A(t)/B(t), B>0.
        idx = (mid[:, i, :, 1] > 0).sum(1) - 1
        h = np.arange(len(idx))
        a, b = (
            np.stack([split[h, i, idx + m], split[h + 1, i, idx + m]]) for m in (0, 1)
        )
        A = coeff(a, b)[0]
        B = a[..., 1] - b[..., 1]
        B = np.stack([B[0], (B[0] + B[1]) / 2, B[1]], axis=-1)
        if (
            (B <= EPS).any()
            or (A / B).min() < start + EPS
            or (A / B).max() > stop - EPS
        ):
            raise ValueError("rim crossed strip endpoint")
        data.append((A, B))

    # Bound difference of the two rational functions. Use the products
    # of degree-two Bernstein polynomials before taking coefficient ratios.
    def product(a, b):
        u, v = a * np.array([1, 2, 1]), b * np.array([1, 2, 1])
        return np.stack([np.convolve(i, j) for i, j in zip(u, v, strict=True)])

    (a, b), (c, d) = data
    delta = (product(a, d) - product(c, b)) / product(b, d)
    if delta.min() <= EPS:
        raise ValueError("rim inverted")
    print(
        "front edge bounds",
        (a / b).min(),
        (a / b).max(),
        "rim width",
        delta.min(),
        delta.max(),
    )


def strip(q, faces, left, *, rim_limit=None, secured=False):
    right = xs[-1]
    lo, hi = q[:, :, :2].min(0)[faces].min(1), q[:, :, :2].max(0)[faces].max(1)
    ids = faces[
        (
            (lo <= [-left + EPS, station_y + EPS])
            & (hi >= [-right - EPS, station_y - EPS])
        ).all(1)
    ]
    tri = q[:, ids, :2]
    x, y = through(tri)
    use = (x <= right + EPS) & (y >= left - EPS)
    ids = ids[use.any(0)]
    use = use[:, use.any(0)]
    tri = q[:, ids, :2]
    a, b = (ids % M) * 150 / 224, (ids % N // M) * 150 / 224
    if not ((a < b - EPS) & (b > 75 + EPS)).all():
        raise ValueError("different sector")
    lines = [a - 75, a + b - 150, a - (150 - b) * (np.sqrt(2) - 1)]
    for r in lines:
        for i in np.flatnonzero((r.min(1) < -EPS) & (r.max(1) > EPS)):
            # Clip the material triangle on each side of the seam.
            # A triangle touching the strip need not bring the seam into it.
            # Permit only a single side to reach the strip throughout motion.
            a, b = np.triu_indices(3, 1)
            split = r[i, a] * r[i, b] < 0
            a, b = a[split], b[split]
            if len(a) != 2 or abs(r[i]).min() <= EPS:
                raise ValueError("ambiguous seam clip")
            v = tri[:, i : i + 1]
            t = r[i, a] / (r[i, a] - r[i, b])
            seam = v[:, :, a] + t[:, None] * (v[:, :, b] - v[:, :, a])
            signs = []
            for side in (-1, 1):
                part = np.concatenate([v[:, :, r[i] * side > 0], seam], axis=2)
                low, high = through(part)
                if np.any((low <= right + EPS) & (high >= left - EPS)):
                    signs.append(side)
            if len(signs) != 1:
                raise ValueError("material boundary across strip")
            r[i] = signs[0]
        # Some triangles touch the original crease on an edge or vertex.
        # Prove that even these points cannot enter the strip.
        for i in np.where((abs(r) < EPS).any(1))[0]:
            on = tri[:, i : i + 1, abs(r[i]) < EPS]
            low, high = through(on)
            if np.any((low <= right + EPS) & (high >= left - EPS)):
                raise ValueError("crease in strip")
    u, v, w = [r.mean(1) for r in lines]
    group = np.select([u > 0, v > 0, w < 0], [4, 3, 1], 2)
    rim = np.ptp(ids // N, axis=1) > 0
    if rim.any() == secured or not ((ids[rim] % M) == 0).all():
        raise ValueError("unexpected cut edge")
    tags = 10 * group + np.where(rim, 2, ids[:, 0] // N)
    # The whole mesh is a closed oriented 2-manifold. Like signs on both
    # sides of an interior edge exclude a projected fold at that edge.
    areas = coeff(tri[:, :, 1] - tri[:, :, 0], tri[:, :, 2] - tri[:, :, 0])
    sign = np.where(np.isin(tags, [10, 12, 21, 30, 41]), 1, -1)
    low = (areas * sign[None, :, None])[use].min()
    if low <= EPS:
        raise ValueError(("projection folds inside strip", low))
    print("strip", left, right, len(ids), use.sum(), "area coefficient", low)
    # The rim may pass the innermost probe without crossing the centre.
    edges(q, left if rim_limit is None else rim_limit, left if secured else right)


if __name__ == "__main__":
    end = None
    for name, left in [("closure", 9.5), ("infeed", 9.0), ("turn", 8.0)]:
        _, f, xyz = read(name)
        if end is not None and not np.array_equal(xyz[0], end):
            raise ValueError("discontinuous section")
        end = xyz[-1].copy()
        for kind in ["<f8", "<f4"]:
            q = xyz.astype(kind).astype("<f8")
            print(name, kind)
            strip(q, f, left)
            if name == "turn":
                strip(np.stack([(q[-2] + q[-1]) / 2, q[-1]]), f, xs[0])
    if any(
        f in sys.argv
        for f in ("--reach", "--squeeze", "--settle", "--nest", "--recover")
    ):
        _, faces, xyz = read("reach")
        if not np.array_equal(xyz[0], end) or not np.array_equal(faces, f):
            raise ValueError("different mesh or seam")
        for kind in ["<f8", "<f4"]:
            print("reach", kind)
            strip(xyz.astype(kind).astype("<f8"), faces, xs[0], rim_limit=0)

        for name in (
            ["squeeze", "settle", "nest", "recover"]
            if "--recover" in sys.argv
            else ["squeeze", "settle", "nest"]
            if "--nest" in sys.argv
            else ["squeeze", "settle"]
            if "--settle" in sys.argv
            else ["squeeze"]
            if "--squeeze" in sys.argv
            else []
        ):
            _, g, more = read(name)
            if not np.array_equal(more[0], xyz[-1]) or not np.array_equal(g, faces):
                raise ValueError("different mesh or seam")
            for kind in ["<f8", "<f4"]:
                print(name, kind)
                strip(
                    more.astype(kind).astype("<f8"), g, xs[0], rim_limit=0, secured=True
                )
            xyz = more
