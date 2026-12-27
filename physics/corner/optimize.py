"""Propose a path in the material chart. All lengths are millimetres.

The objective and its sampled barriers do not certify feasibility. Test
every chord of the quantized output with the independent interval code.
"""

import struct
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy import sparse as sp
from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "square"))
from collapse import solver
from fit import chart
from platen import Platen
from press import Squeeze
from projection import projector

J = Path(".work/corner")
n = 24
length = n * 150 / 112
root = np.sqrt(2.0)
a0, b0, _, _, sample, *_ = chart(n, corner=True)
a, b, (S, *_) = sample(1)
checkcut = projector(n, q=5, corner=True)


class Crop:
    solve = staticmethod(Squeeze.solve)
    descend = staticmethod(Platen.descend)

    def __init__(self, samples, first=False):
        self.samples = samples
        self.first = first
        self.weight = 1.6 if first else 0.06

    def separation(self, sample):
        # Work in the mean normal of each near pair. Fall back to point
        # distance at free edges where the closest point can be tangential.
        a, b, (Sx, Ux, Vx, *_) = sample(3)

        def avoid(Q, w):
            z = Sx @ Q
            i, j = cKDTree(z).query_pairs(2.1, output_type="ndarray").T
            keep = np.hypot(a[j] - a[i], b[j] - b[i]) > 3.95
            i, j = i[keep], j[keep]
            e = z[j] - z[i]
            if len(e):
                v = np.cross(Ux @ Q, Vx @ Q)
                v /= np.linalg.norm(v, axis=1)[:, None]
                sign = np.sign((v[i] * v[j]).sum(1))
                d = v[i] + v[j] * sign[:, None]
                d /= np.linalg.norm(d, axis=1)[:, None]
                d *= np.sign((d * e).sum(1))[:, None]
                e /= np.linalg.norm(e, axis=1)[:, None]
                r = (e * d).sum(1)
                edge = (a == 0) | (b == 0) | (a == length) | (b == length)
                ok = (r > 0.23) | edge[i] | edge[j]
                d[r < 0.23] = e[r < 0.23]
                e = d[ok]
                i, j = i[ok], j[ok]
            D = Sx[j] - Sx[i]
            gap = sp.hstack([D.multiply(f[:, None]) for f in e.T], format="csr")
            return gap, 0.38 if self.first else np.minimum(
                0.225, np.maximum(0.1, gap @ w + 0.005)
            )

        return avoid


def inside(*series):
    data = np.stack(series).astype("<f8").tobytes()
    output = subprocess.check_output([J / "check"], input=data)
    return np.fromstring(output.decode(), sep=" ").reshape(len(series) - 1, 9)


def checked(rows):
    return np.all(rows[:, 1] == 0) and np.all(rows[:, 5:7] == 1)


def connected(q, p, depth=0):
    rows = inside(q, p)
    if checked(rows):
        return [p]
    if not np.all(rows[:, 5:7] == 1) or depth >= 5:
        raise ValueError(rows)
    m = checkcut(
        (q + p) / 2, g=0.0181, margin=0.00042, mu=0.00003, imax=60, count=8, step=0.58
    )
    return connected(q, m, depth + 1) + connected(m, p, depth + 1)


def candidate(q, p, count=7):
    if not checked(inside(p, p)):
        p = checkcut(p, g=0.018, margin=0.0005, count=count, step=0.52, imax=65)
    if not checked(inside(p, p)):
        return None
    try:
        return connected(q, p)
    except ValueError:
        return None


def transfer(u, t, a, b):
    uv = (u[:, :2] + [150 / root, 0]) @ np.array([[1, 1], [-1, 1]]) / root
    pix = np.c_[a, b]
    atlas = np.zeros((len(pix), 3))
    ids = np.full(len(a), -1)
    T = uv[t]
    for j in np.where(np.all(T.min(axis=1) <= pix.max(axis=0) + 1e-8, axis=1))[0]:
        q = T[j]
        h = np.where(
            np.all((pix >= q.min(0) - 1e-8) & (pix <= q.max(0) + 1e-8), axis=1)
        )[0]
        if not len(h):
            continue
        al = (pix[h] - q[0]) @ np.linalg.inv(q[1:] - q[0])
        xy = np.c_[1 - al.sum(1), al]
        ok = xy.min(1) > -1e-7
        ids[h[ok]] = j
        atlas[h[ok]] = xy[ok]
    assert ids.min() >= 0
    M = sp.coo_matrix(
        (atlas.ravel(), (np.repeat(np.arange(len(ids)), 3), t[ids].ravel())),
        shape=(len(a), len(u)),
    ).tocsr()
    assert np.max(abs(M @ uv - pix)) < 1e-6
    return M


def initial(wing):
    data = Path(".work/guide/expanded.bin").read_bytes()
    _, N, _, ang = struct.unpack("<3id", data[:20])
    m = N + 3
    p = np.frombuffer(data[20:], "<i4").reshape(-1, m, m, 3)[-1]
    c = p[: n + 3, ::-1][:, : n + 3].transpose(1, 0, 2).reshape(-1, 3) / 2**22
    c += np.c_[(a0 + b0 - 150) / root, (b0 - a0) / root, np.zeros_like(a0)]
    if wing:
        c = (
            p[: n + 3, : n + 3].reshape(-1, 3) / 2**22
            + np.c_[(a0 - b0) / root, (a0 + b0 - 150) / root, np.zeros_like(a0)]
        )
    v, w = np.cos(ang), np.sin(ang)
    return c @ np.array([[1, 0, 0], [0, v, -w], [0, w, v]])


def fit(before, after):
    a0, b0 = before.mean(0), after.mean(0)
    r = Rotation.align_vectors(after - b0, before - a0)[0]
    return lambda p: r.apply(p - a0) + b0


def route(wing):
    t0 = 6
    steps = [
        (6, 16),
        (7, 28),
        (8, 1),
        (8 + 1 / 3, 24),
        (9, 24),
        (9.25, 18),
        (9.5, 18),
        (10, 24),
        (11, 28),
        (12, 28),
        (14, 1),
        (15, 24),
        (16, 45),
        (16.2, 24),
        (16.4, 24),
        (17, 50),
    ]
    if wing:
        steps = steps[:5]
    for t, c in steps:
        yield from np.linspace(t0, t, c + 1)[1:]
        t0 = t


def guide(wing):
    tri = np.fromfile(J / "tri.dat").reshape(-1, 3).astype("i")
    rest = np.fromfile(J / "uv.dat").reshape(-1, 2)
    poses = np.fromfile(J / "xyz.dat").reshape(-1, len(rest), 3)
    M = transfer(np.c_[rest[:, 1], -rest[:, 0]] if wing else rest, tri, a, b)
    return lambda t: M @ poses[round((t - 5) * 180)]


def propose(wing):
    step = solver(n, corner=Crop(3))[1]
    fine = solver(n, corner=Crop(4))[1]
    goal = guide(wing)
    q = initial(wing)
    t0 = 6
    for k, t in enumerate(route(wing)):
        # The return stroke reuses the exact reversed precrease. Restore
        # the unquantized state before proposing the new reverse fold.
        if k == 279:
            neck = q
        if 303 <= k < 327:
            q = neck
            t0 = 16.4
            continue
        y = goal(t)
        prev = goal(t0)
        rigid = fit(prev, y)
        target = fit(y, prev)(y)
        if k == 0:
            start = solver(n, corner=Crop(4, first=not wing))[1]
            local = 0.11**2 * (S @ q) if wing else (0.11**2 * S) @ q
            p = start(
                q,
                (local + 0.006**2 * y) / (0.11**2 + 0.006**2),
                np.hypot(0.11, 0.006),
                0.011,
                0.015,
                20,
                13,
            )
            knots = connected(q, p)
        else:
            for scale, mul, fn, count in [
                (1, 1, step, 6),
                (0.9, 1.15, fine, 8),
                (0.75, 1.55, fine, 11),
                (0.5, 1.95, fine, 12),
            ]:
                if k >= 279:
                    g, drag, reg = (
                        (0.018, 0.082, 0.01) if k < 303 else (0.022, 0.08, 0.01)
                    )
                    force = scale * g * (1 + 3 * np.exp(-(a * a + b * b) / 95))
                    f2 = force[:, None] ** 2
                else:
                    drag, reg = 0.086, 0.009
                    force = scale * 0.028 * min(1.0, 0.15 + 0.12 * k)
                    f2 = force**2
                damp = drag * mul
                new = (damp**2 * (S @ q) + f2 * target) / (damp**2 + f2)
                p = fn(q, new, np.hypot(force, damp), reg, 0.014, 24, count)
                knots = candidate(q, p)
                if knots:
                    break
            else:
                for j in range(6 if k >= 279 else 9):
                    p = (p + q) / 2
                    if checked(inside(q, p)):
                        knots = [p]
                        break
                else:
                    raise ValueError(f"failed target {t}")
        world = np.stack([rigid(v) for v in knots])
        q = world[-1]
        t0 = t
        yield k, t, world


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("name", choices=["wing", "neck"])
    name = parser.parse_args().name
    blocks = {}
    for k, t, z in propose(name == "wing"):
        blocks[str(k)] = z
        if k % 10 == 0:
            print(name, k, t, len(z), flush=True)
    np.savez(J / (name + ".npz"), **blocks)
