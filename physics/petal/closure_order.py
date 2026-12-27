"""Certify fixed viewing columns through the extension of the petal fold.

Requires the separate IPC checks. Material labels and projected orientation
are proved on entire swept triangles. Only the return's free edge can
change the intersection count. Isolate its edge events on both skins.
"""

import json
import sys
from pathlib import Path

import numpy as np
from closure_check import read
from window import cross

M = 225
N = M**2
tol = 1e-6
station_y = -10.15
xs = [3.17, 11.47, 15.1, 16.53]


def coeff(a, b):
    return np.stack(
        [
            cross(a[:-1], b[:-1]),
            (cross(a[:-1], b[1:]) + cross(a[1:], b[:-1])) * 0.5,
            cross(a[1:], b[1:]),
        ],
        axis=-1,
    )


def events(p, f):
    # The only possible boundary among the four groups is a = 0.
    boundary = f[np.ptp(f // N, axis=1) > 0]
    if not len(boundary):
        return []
    if np.any(boundary % M != 0):
        raise ValueError("unclassified edge")
    result = []
    for skin in [0, 1]:
        q = p[:, skin * N + np.arange(M) * M]
        a, b = q[:, :-1], q[:, 1:]
        h = np.stack([a[:-1], b[:-1], a[1:], b[1:]])
        det = coeff(a, b)
        test = (
            (h.min(0) <= tol).all(2)
            & (h.max(0) >= -tol).all(2)
            & (det.min(2) <= tol)
            & (det.max(2) >= -tol)
        )
        for k, i in zip(*test.nonzero(), strict=True):
            u, v, w = det[k, i]
            if not (
                u > tol
                and w < -tol
                and u > v > w
                and min(h[[0, 2], k, i, 1]) > tol
                and max(h[[1, 3], k, i, 1]) < -tol
            ):
                raise ValueError("ambiguous rim crossing")
            # Strictly decreasing Bernstein coefficients. The endpoints
            # straddle y=0, so the unique root lies on the actual edge.
            root = u / (u - v + np.sqrt(v * v - u * w))
            result.append((float(k + root), skin, int(i)))
    return sorted(result)


def cuts(p, f, z, t):
    # Initial, intermediate and final reference counts. Never rely on
    # tie-breaking an intersection on an edge of the triangulation.
    tri = p[f]
    area = cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    b = cross(tri[:, [1, 2, 0]], tri[:, [2, 0, 1]]) / area[:, None]
    if np.min(abs(b.min(1))) < tol:
        raise ValueError("reference on edge")
    use = b.min(1) > 0
    depths = (b[use] * z[f[use]]).sum(1)
    order = np.argsort(-depths)
    if not np.all(np.diff(depths[order]) < -tol):
        raise ValueError("ambiguous stack")
    return t[use][order].tolist()


def audit(faces, xyz, more=False):
    r = np.arange(2 * N)
    a, b = (r % M) * 150 / 224, (r % N // M) * 150 / 224
    # Left-hand packet, front to back. The rear petal is not lifted yet.
    group = np.select(
        [
            (b <= 75 + tol) | (a >= b - tol),
            a > 75 + tol,
            a + b > 150 + tol,
            a < (150 - b) * (np.sqrt(2) - 1) - tol,
        ],
        [0, 4, 3, 1],
        2,
    )
    close = np.minimum.reduce(
        [abs(a - 75), abs(a + b - 150), abs(a - (150 - b) * (np.sqrt(2) - 1))]
    )
    group[close < tol] = 0
    bands = []
    for j, x in enumerate(xs):
        p = xyz[:, :, :2] - [-x, station_y]
        hit = (p.min(0)[faces].min(1) <= tol).all(1) & (
            p.max(0)[faces].max(1) >= -tol
        ).all(1)
        f = faces[hit]
        g = group[f]
        if not (np.all(g == g[:, 0, None]) and np.all(g)):
            raise ValueError("material seam inside candidate")
        skin = np.where(np.ptp(f // N, axis=1), 2, f[:, 0] // N)
        if np.any((skin == 2) & (g[:, 0] != 1)):
            raise ValueError("unexpected rim")
        tri = p[:, f]
        area = coeff(tri[:, :, 1] - tri[:, :, 0], tri[:, :, 2] - tri[:, :, 0])
        sign = np.where(((g[:, 0] % 2) == 1) ^ (skin == 1), 1, -1)
        lower = np.min(area * sign[None, :, None])
        if not lower > tol:
            raise ValueError("ambiguous orientation")
        labels = 10 * g[:, 0] + skin
        roots = events(p, f)
        rest = [21, 20, 30, 31, 41, 40]
        top = [10, 11] + rest
        expected = [[41, 40], rest, top if more else rest, top][j]
        change = j == (1 if more else 2)
        checks = [(0, expected), (-1, top if change else expected)]
        if change:
            edge, lo, hi = (157, 33, 34) if more else (155, 5, 7)
            if [(s, i) for _, s, i in roots] != [(1, edge), (0, edge)] or not (
                lo < roots[0][0] < lo + 1 and hi < roots[1][0] < hi + 1
            ):
                raise ValueError("missing edge transition")
            checks.append((lo, rest))
            checks.extend((k, [12, 11] + rest) for k in range(lo + 1, hi + 1))
            checks.append((hi + 1, top))
        elif roots:
            raise ValueError("unexpected edge transition")
        for k, expected in checks:
            if cuts(p[k], f, xyz[k, :, 2], labels) != expected:
                raise ValueError("layer order")
        print(x, len(f), "triangles, signed area x2 >=", lower, "edge events", roots)
        bands.append({"x": x, "faces": np.column_stack([f, labels]).tolist()})
    return bands


if __name__ == "__main__":
    more = "--infeed" in sys.argv
    name = "infeed" if more else "closure"
    data, faces, xyz = read(name)
    chosen = audit(faces, xyz, more)
    rounded = audit(faces, xyz.astype("<f4").astype("<f8"), more)
    if chosen != rounded:
        raise ValueError("changed candidates")
    result = {"y": station_y, "bands": chosen}
    if more:
        # A conservative strip for the entire cross-section on both paths.
        # Includes rim triangles. Store indices only, no precomputed contours.
        _, original, before = read()
        if not np.array_equal(original, faces) or not np.array_equal(
            before[-1], xyz[0]
        ):
            raise ValueError("discontinuous mesh")
        xy = np.concatenate((before[:-1, :, :2], xyz[:, :, :2]))
        lo, hi = xy.min(0)[faces].min(1), xy.max(0)[faces].max(1)
        hit = (
            (lo[:, 0] <= tol)
            & (hi[:, 0] >= -24 - tol)
            & (lo[:, 1] <= station_y + tol)
            & (hi[:, 1] >= station_y - tol)
        )
        result["section"] = faces[hit].tolist()
        print("section", hit.sum(), "triangles")
    out = Path(f"src/physics/{name}Rays.json")
    if "--record" in sys.argv:
        out.write_text(json.dumps(result, separators=(",", ":")) + "\n")
    elif json.loads(out.read_text()) != result:
        raise ValueError("review candidates")
