"""Exact flat or cylindrical chart for the step 17 sleeve in mm.
Independent of the browser implementation. See specs/FEED.md.
"""

from math import pi

import numpy as np
from scipy import sparse as sp

u = pi / 16
N = np.array([[1.0, 0], [-np.cos(u), np.sin(u)]])
A = np.array([3.5, 0.5, 1.5, 2.5])
c = np.hypot(1, 1.38)
B = 150 * 0.39 / (2 * np.sqrt(2))


def pos(y):
    q = [np.array([-pi * A[0] / 2, y])]
    for j in range(1, 4):
        n = N[j % 2]
        v = q[-1]
        q.append(v - (2 * v @ n + pi * abs(A[j] - A[j - 1]) / 2) * n)
    return np.array(q)


p0 = pos(0)[-1, 0]
Q = pos(p0 / (p0 - pos(1)[-1, 0]))
PITCH = 0.084
WIDTH = 18.35
RAMP = 1.1
ROWS = 100
PARTS = 8
LOW, HIGH = 3, 63
HALF = 0.0355


def atlas():
    """Straight material triangles split exactly on every cylinder generator."""
    p, n, f, l = PITCH, ROWS, PARTS, PARTS
    r = np.linspace(LOW, HIGH, n + 1)
    coords = []
    for j in range(4):
        i = j % 2
        z = p * A[j]
        prev = p * A[j - 1] if j else -z
        rho = (z - prev) / 2
        lo = 0 if not j else -pi * abs(rho)
        for arc, k in [(True, l), (False, f)]:
            t = np.arange(k) / k
            if arc:
                h = lo * (1 - t)
                if not j:
                    h = -pi * rho * 0.5 * (1 - t)
                angle = j * u + np.arcsin((h - p * Q[j] @ N[i]) / r[:, None])
            else:
                start = j * u - np.arcsin(p * Q[j] @ N[i] / r)
                stop = (
                    (j + 1) * u + np.arcsin(p * Q[j] @ N[1 - i] / r)
                    if j < 3
                    else np.full_like(start, pi / 4)
                )
                assert np.min(stop - start) > 0
                angle = start[:, None] + (stop - start)[:, None] * t
            coords.append(angle)
    coords.append(np.full((n + 1, 1), pi / 4))
    t = np.column_stack(coords)
    t = np.column_stack((-t[:, 1:][:, ::-1], t))
    w = t.shape[1]
    x = np.stack([r[:, None] * np.cos(t), r[:, None] * np.sin(t)], -1).reshape(-1, 2)
    ix = np.arange(w * (n + 1)).reshape(-1, w)
    a, b, d, e = (
        ix[:-1, :-1].ravel(),
        ix[1:, :-1].ravel(),
        ix[:-1, 1:].ravel(),
        ix[1:, 1:].ravel(),
    )
    tri = np.vstack([np.stack([a, b, d], 1), np.stack([b, e, d], 1)])
    return x, tri, ix


def surf(x, p=PITCH):
    """z, oblique transverse coordinate, its planar gradient and return ID."""
    t = np.abs(np.arctan2(x[:, 1], x[:, 0]))
    sign = np.where(x[:, 1] < 0, -1, 1)
    r = np.linalg.norm(x, axis=1)
    n = len(x)
    z = np.zeros(n)
    y = np.zeros_like(x)
    calc = np.zeros(n, dtype=int)
    fold = np.zeros(n, dtype=int)
    U = np.zeros((n, 3, 2))
    for j in range(4):
        i = j % 2
        s = 1 - 2 * i
        side = N[i]
        h = r * np.sin(t - j * u) + p * Q[j] @ side
        rest = r * np.sin((j + 1) * u - t) + p * Q[j] @ N[1 - i]
        ok = (h >= -1e-10) & ((rest >= -1e-10) | (j == 3))
        rot = np.array(
            [
                [np.cos((j + i) * u), np.sin((j + i) * u)],
                [-s * np.sin((j + i) * u), s * np.cos((j + i) * u)],
            ]
        )[::-1]
        v = x * np.c_[np.ones(n), sign]
        y[ok] = v[ok] @ rot.T + p * Q[j]
        U[ok, :2] = rot
        z[ok] = p * A[j]
        calc[ok] = 1
        lo = p * A[j]
        prev = p * A[j - 1] if j else -lo
        rho = (lo - prev) / 2
        act = (h < -1e-10) & (h > -pi * abs(rho) + 1e-10)
        if not j:
            act = h < -1e-10
        phi = h[act] / rho
        y[act] = (
            v[act] @ rot.T + p * Q[j] + (np.sin(phi) * rho - h[act])[:, None] * side
        )
        z[act] = (lo + prev) / 2 + rho * np.cos(phi)
        U[act, :2] = rot + (np.cos(phi) - 1)[:, None, None] * (
            np.outer(side, side) @ rot
        )
        U[act, 2] = -np.sin(phi)[:, None] * (side @ rot)
        calc[act] = 1
        fold[act] = j + 1
    if not calc.min():
        raise ValueError("unassigned crease coordinate")
    U[:, :, 1] *= sign[:, None]
    U[:, 2] *= sign[:, None]
    z *= sign
    b = (p * Q[0, 1] + B - y[:, 1] - 1.38 * (y[:, 0] + 3.5 * p)) / c
    g = (-U[:, 1] - 1.38 * U[:, 0]) / c
    return z, b, g, fold


def operators(x, tri):
    m = len(tri)
    X = x[tri]
    mat = X[:, 1:] - X[:, :1]
    area = np.linalg.det(mat) / 2
    if np.min(area) <= 0:
        raise ValueError("inverted material triangle")
    D = np.linalg.inv(mat) @ np.array([[-1.0, 1, 0], [-1.0, 0, 1]])
    return area, *[
        sp.csr_matrix((v.ravel(), tri.ravel(), np.arange(m + 1) * 3), shape=(m, len(x)))
        for v in D.transpose(1, 0, 2)
    ]


def clamps(ix):
    mask = np.zeros(ix.size)
    mask[ix[[0, 1, -2, -1]].ravel()] = 1
    j = np.searchsorted(np.linspace(LOW, HIGH, ROWS + 1), B)
    mask[ix[[j - 1, j], ix.shape[1] // 2]] = 1
    return mask.astype(bool)


def curvature(b):
    return pi / WIDTH * np.clip((WIDTH / 2 + RAMP - abs(b)) / (2 * RAMP), 0.0, 1.0)
