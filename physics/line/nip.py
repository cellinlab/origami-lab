"""Opposed pairs of crowned rollers, rolling in the Y direction (mm).
Compute contact on the actual closed 72 µm shell, including triangle interiors.
The truncated spheres of radius 2.50 mm have a soft outer tenth of a millimetre.
"""

import json
from pathlib import Path

import numpy as np

start = 219
x, y, travel_radius = 8.5, -10.15, 2.46
root = Path(".work/line")


def high(v, tri, sign, X=x, Y=y, r=travel_radius):
    """Highest centre along a vertical ray. Reflect z for the lower tool."""
    origin = np.array([X, Y, 0])
    # A long edge can straddle the disk without a vertex in it. Reject
    # only triangles separated by an axis-aligned plane.
    for axis, c in enumerate((X, Y)):
        a = v[:, axis]
        if axis == 0:
            broad = np.ones(len(tri), dtype=bool)
        broad &= ~((a < c - r)[tri].all(1) | (a > c + r)[tri].all(1))
    ids = tri[broad]
    p = (v[ids] - origin) * [1, 1, sign]
    candidates = []

    def add(a, ix):
        rad = r * r - (a[:, :2] ** 2).sum(axis=1)
        if not np.any(rad >= 0):
            return
        h = a[:, 2] + np.sqrt(np.maximum(rad, 0))
        i = np.argmax(np.where(rad >= 0, h, -np.inf))
        candidates.append((float(h[i]), a[i], ids[ix[i]]))

    # On each edge, the full-ball support lies at the vertical tangent
    # to the swept tube. Clamping to the segment includes the vertices.
    for k in range(3):
        a = p[:, k]
        d = p[:, (k + 1) % 3] - a
        w = np.maximum((d[:, :2] ** 2).sum(1), 1e-24)
        t = -(a[:, :2] * d[:, :2]).sum(1) / w
        h2 = r * r - ((a[:, :2] + t[:, None] * d[:, :2]) ** 2).sum(1)
        t += d[:, 2] * np.sqrt(np.maximum(0, h2) / (w * (w + d[:, 2] ** 2)))
        t = np.where(w <= 1e-22, d[:, 2] > 0, t)
        add(a + d * np.clip(t, 0, 1)[:, None], np.arange(len(p)))
    a = p[:, 0]
    u = p[:, 1] - a
    w = p[:, 2] - a
    n = np.cross(u, w)
    n *= np.sign(n[:, 2, None]) / np.linalg.norm(n, axis=1)[:, None]
    delta = -r * n - a
    det = u[:, 0] * w[:, 1] - u[:, 1] * w[:, 0]
    denom = np.where(abs(det) < 1e-14, 1, det)
    s = (delta[:, 0] * w[:, 1] - delta[:, 1] * w[:, 0]) / denom
    t = (u[:, 0] * delta[:, 1] - u[:, 1] * delta[:, 0]) / denom
    keep = np.where((abs(det) >= 1e-14) & (s >= 0) & (t >= 0) & (s + t <= 1))[0]
    add((a + s[:, None] * u + t[:, None] * w)[keep], keep)
    z, pt, ids = max(candidates, key=lambda value: value[0])
    normal = (pt - [0, 0, z]) * [1, 1, sign] / r
    return z * sign, normal, ids


def read():
    name = root / "B09-close.grid"
    assert np.fromfile(name, "<u4", 3).tolist() == [101250, 202496, 382]
    f = np.memmap(name, mode="r", dtype="<u4", offset=12, shape=(202496, 3))
    g = np.memmap(
        name, mode="r", dtype="<f8", offset=12 + f.nbytes, shape=(383, 101250, 3)
    )
    return g, f


def feed(k):
    # Start in the region already folded over, then advance towards
    # the arch. Match the old endpoint for the independent elastic test.
    if not start <= k <= 382:
        raise ValueError("rolling stroke")
    u = (k - start) / (382 - start)
    return round(y - 26 * (1 - u * u * (3 - 2 * u)), 6)


def centres(v, f, k, compression):
    row = []
    records = []
    for sign, loss in zip([-1, 1], compression, strict=True):
        radius = travel_radius - loss
        z, n, ids = high(v, f, sign, x, feed(k), radius)
        assert np.all(ids % 225 > 1) and np.all((ids % 50625) // 225 > 1)
        assert abs(n[0] * radius) < 1.8
        records.append([z, *n])
        row.append(round(120 + z, 6))
    return records, [*row, feed(k)]


def track():
    g, f = read()
    table = []
    records = []
    loads = json.loads(Path("src/line/rollingLoad.json").read_text())
    for i, cmd in zip(range(start, len(g)), loads["rows"], strict=True):
        response, position = centres(
            g[i], f, i, np.array(cmd[:2]) / (1000 * loads["pad"])
        )
        records.append(response)
        table.append(position)
    return np.array(records), np.array(table)


if __name__ == "__main__":
    p, d = track()
    print(
        d[0],
        d[-1],
        d.min(0),
        d.max(0),
        np.diff(d, axis=0).min(0),
        np.diff(d, axis=0).max(0),
    )
    print(np.abs(p[:, :, 3]).min(0))

    Path("src/line/nip.json").write_text(
        json.dumps(d.tolist(), separators=(",", ":")) + "\n"
    )
