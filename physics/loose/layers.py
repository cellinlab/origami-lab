"""Trace through-lines back to the four original 22.5 degree sectors."""

import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "sequence"))
from check import load

m = 1.38
c = np.hypot(1, m)


def frame(p):
    a, b, u = p.astype(float).T
    return np.stack(
        [0.39 * 150 / (2 * np.sqrt(2)) - (m * a + b) / c, (m * b - a) / c, u], axis=1
    )


def probe(faces, poses):
    raw = frame(poses[0])[:, [0, 2]]
    step = 0.01
    q = np.array(
        [[40 + step * i, 12 + step * j] for i in range(-5, 6) for j in range(-5, 6)]
    )
    for k in [48, *range(72, 265)]:
        p = frame(poses[k])
        tri = p[faces]
        inside = (np.max(tri[:, :, :2], axis=1) >= q.min(axis=0)) & (
            np.min(tri[:, :, :2], axis=1) <= q.max(axis=0)
        )
        ids = faces[inside.all(axis=1)]
        a, b, d = p[ids].transpose(1, 0, 2)
        u, v = b - a, d - a
        normal = np.cross(u, v)
        det = normal[:, 2]
        near = q[:, None, :] - a[:, :2]
        with np.errstate(divide="ignore", invalid="ignore"):
            s = (near[:, :, 0] * v[:, 1] - near[:, :, 1] * v[:, 0]) / det
            t = (u[:, 0] * near[:, :, 1] - u[:, 1] * near[:, :, 0]) / det
        weights = np.stack([1 - s - t, s, t], axis=-1)
        j, i = np.where(weights.min(axis=2) >= 0)
        w = weights[j, i]
        if np.min(w) < 1e-9:
            raise ValueError("ambiguous edge hit")
        expected = [2, 3, 4] if k == 48 else [1, 2, 3, 4]
        n = 2 * len(expected)
        if not np.all(np.bincount(j, minlength=len(q)) == n):
            raise ValueError(("count", k))
        z = (p[ids[i], 2] * w).sum(axis=1)
        order = np.lexsort((z, j))
        along = z[order].reshape(-1, n)
        x, y = np.einsum("ij,ijk->ik", w, raw[ids[i]])[order].T
        marks = (3 + np.floor(8 * np.arctan2(y, x) / np.pi)).astype(int).reshape(-1, n)
        if not np.all(marks == np.repeat(expected, 2)):
            raise ValueError(("sector", k, marks[60]))
        # The (X, Z, U) coordinates reverse orientation.
        if not np.all(-np.sign(det[i[order]]).reshape(-1, 2) == [-1, 1]):
            raise ValueError(("entry", k))
        gap = np.min(along[:, 2::2] - along[:, 1:-1:2])
        if not gap > 0:
            raise ValueError(("gap", k, gap))
        wall = along[:, 1::2] - along[:, ::2]
        if not np.max(abs(wall - 0.071)) < 1e-5:
            raise ValueError(("section thickness", k, wall.min(), wall.max()))
        print(k, expected, gap, wall.min(), wall.max())


if __name__ == "__main__":
    probe(*load("loose"))
