"""Sheet order in a fixed rectangular prism around the 401 near-contact.

Run after display.py. Non-intersection is required separately: otherwise
the four sheets of the projection could pass through one another.
"""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np

# Centres of the two material marks at frame 401, in the world frame.
PROBE = json.loads(Path("src/physics/contactWindow.json").read_text())
CENTRES = np.array(PROBE["centres"])
MARKS = np.array(PROBE["uv"])
HALF = np.array(PROBE["half"])
MARGIN = 1e-6


def unit(v):
    return v / np.linalg.norm(v)


def cross(a, b):
    return a[..., 0] * b[..., 1] - a[..., 1] * b[..., 0]


def reference(p, ids, labels):
    """Intersect the central line once. Fail closed near an edge."""
    t = p[ids]
    u, v = t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]
    weights = np.linalg.solve(
        np.stack([u[:, :2], v[:, :2]], axis=2), -t[:, 0, :2, None]
    ).squeeze(2)
    bary = np.column_stack([1 - weights.sum(axis=1), weights])
    nearest = bary.min(axis=1)
    if np.min(abs(nearest)) < MARGIN:
        raise ValueError("ambiguous reference line")
    mask = nearest > 0
    hits = (t[mask, :, 2] * bary[mask]).sum(axis=1)
    order = hits.argsort()
    if (
        not np.array_equal(labels[mask][order], [0, 1, 3, 2])
        or np.min(np.diff(hits[order])) < MARGIN
    ):
        raise ValueError("unexpected reference order")
    return hits[order]


def window(pos, faces, gpu, start, *, depth=None):
    bounds = HALF.copy()
    if depth is not None:
        if not np.isfinite(depth) or depth < HALF[2]:
            raise ValueError("can only extend the prism")
        bounds[2] = depth
    z = unit(CENTRES[1] - CENTRES[0])
    y = unit(np.cross(z, [1, 0, 0]))
    matrix = np.array([np.cross(y, z), y, z]).T

    def local(k):
        raw = pos[k]
        if gpu:
            raw = raw.astype("<f4").astype("<f8")
        return (raw - CENTRES.mean(axis=0)) @ matrix

    half = pos.shape[1] // 2
    m = int(np.sqrt(half))
    if m != 225 or m * m != half:
        raise ValueError("mesh changed")
    r = np.arange(2 * half) % half
    uv = np.column_stack([r % m, r // m]) * 150 / (m - 1)
    dist = np.linalg.norm(uv[:, None, :] - MARKS[None, :, :], axis=2)
    labels = dist.argmin(axis=1) * 2 + np.arange(2 * half) // half
    radius = dist.min(axis=1)
    p = local(start)
    det = np.inf
    max_radius = max_depth = total = 0
    for k in range(start, len(pos) - 1):
        q = local(k + 1)
        # A triangle at any intermediate time is in the convex hull
        # of these six endpoints. Include every possible prism contact.
        lo = np.minimum(p, q)[faces].min(axis=1)
        hi = np.maximum(p, q)[faces].max(axis=1)
        ids = faces[((lo <= bounds + MARGIN) & (hi >= -bounds - MARGIN)).all(axis=1)]
        total += len(ids)
        tags = labels[ids]
        if not np.all(tags == tags[:, 0, None]) or set(tags[:, 0]) != {0, 1, 2, 3}:
            raise ValueError("additional patch or free edge")
        max_radius = max(max_radius, radius[ids].max())
        a, b = p[ids], q[ids]
        max_depth = max(max_depth, abs(a[:, :, 2]).max(), abs(b[:, :, 2]).max())
        if max_depth >= bounds[2] - MARGIN or max_radius >= 8:
            raise ValueError("prism cap or material boundary")
        # Bernstein coefficients of the signed projected double area.
        e, f = a[:, 1] - a[:, 0], a[:, 2] - a[:, 0]
        g, h = b[:, 1] - b[:, 0], b[:, 2] - b[:, 0]
        sign = np.array([-1, 1, 1, -1])[tags[:, 0]]
        det = min(
            det,
            (
                sign
                * np.array(
                    [cross(e, f), (cross(e, h) + cross(g, f)) * 0.5, cross(g, h)]
                )
            ).min(),
        )
        if not det > MARGIN:
            raise ValueError("ambiguous projected orientation")
        if k == start:
            print("reference crossings", reference(p, ids, tags[:, 0]))
        if k == start + 1:
            hits = reference(p, ids, tags[:, 0])
            print("central gap after first interval", hits[2] - hits[1])
        p = q
    print(
        "float32" if gpu else "float64",
        "face spans",
        total,
        "projection",
        det,
        "radius",
        max_radius,
        "depth",
        max_depth,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--kami", action="store_true")
    name = "kami" if parser.parse_args().kami else "relieve"
    file = Path(f".work/petal/{name}.grid")
    report = json.loads(Path(f"src/physics/{name}.json").read_text())
    with file.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != report["gridHash"]:
            raise ValueError("run the petal audit first")
    n, m, count = map(int, np.fromfile(file, "<u4", 3))
    if count != report["count"] or n != 101250 or m != 202496:
        raise ValueError("wrong trajectory")
    faces = np.memmap(file, dtype="<u4", mode="r", shape=(m, 3), offset=12)
    pos = np.memmap(
        file, dtype="<f8", mode="r", shape=(count + 1, n, 3), offset=12 + m * 12
    )
    for gpu in (False, True):
        window(pos, faces, gpu, report["fork"])
