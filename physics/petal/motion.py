"""Intact sheet with a single mirror across the front flap's bisector.

Use material distances from the wing tip, along the two adjacent edges.
All solver weights are numerical choices. No measured constitutive law.
"""

import struct
import sys
from ctypes import CDLL, c_int, c_void_p
from pathlib import Path

import numpy as np
from scipy import sparse as sp
from scipy.ndimage import maximum_filter
from scipy.spatial import cKDTree

physics = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(physics / "corner"), str(physics / "square")]
import itertools

from collapse import solver
from optimize import J, transfer
from press import Squeeze
from projection import projector

D = Path(".work/petal")
lib = CDLL(str(D / "scan.so"))
lib.scan.argtypes = [c_void_p, c_int, c_void_p]
lib.scan.restype = None


def scan(q, sub):
    v = np.ascontiguousarray(q, dtype="d")
    a = np.zeros((sub * 112 + 1,) * 2)
    lib.scan(v.ctypes.data, sub, a.ctypes.data)
    return a


def basis(i, j, q, shape=115):
    I, K = np.minimum(shape - 4, i // q), np.minimum(111, j // q)
    unit = 150 / 112

    def f(t):
        t = t[:, None]
        p = 1 - t
        return [
            np.hstack([p**3, 3 * t**3 - 6 * t**2 + 4, 3 * p**3 - 6 * p**2 + 4, t**3])
            / 6,
            np.hstack([-(p**2), 3 * t**2 - 4 * t, 4 * p - 3 * p**2, t**2]) / (2 * unit),
            np.hstack([p, 3 * t - 2, 3 * p - 2, t]) / unit**2,
        ]

    A, B = f(i / q - I), f(j / q - K)
    h, k = np.indices((4, 4)).reshape(2, -1)
    cols = ((I[:, None] + h) * 115 + K[:, None] + k).ravel()
    indptr = np.arange(len(i) + 1) * 16

    def mat(p, r):
        return sp.csr_matrix(
            ((A[p][:, h] * B[r][:, k]).ravel(), cols, indptr),
            shape=(len(i), shape * 115),
        )

    return mat(0, 0), mat(1, 0), mat(0, 1), mat(2, 0), mat(1, 1), mat(0, 2)


def grid():
    n = 112
    m = 115
    i, j = np.indices((m, m)).reshape(2, -1)
    x0, y0 = (i - j), (i + j - 2 - n)
    _, inv = np.unique(np.maximum(i, j) * m + np.minimum(i, j), return_inverse=True)
    maps = []
    for sign in [np.sign(x0.astype(float)), np.ones(len(x0)), np.ones(len(x0))]:
        M = sp.coo_matrix((sign, (np.arange(len(inv)), inv))).tocsc()
        M = M[:, np.asarray(np.abs(M).sum(0)).flatten() > 0]
        maps.append(M.tocsr())
    P = sp.block_diag(maps, format="csr")

    def sample(q, *, all=False):
        i, j = (
            np.triu_indices(n * q + 1)
            if not all
            else np.indices((n * q + 1, n * q + 1)).reshape(2, -1)
        )
        return i * (150 / n) / q, j * (150 / n) / q, basis(i, j, q)

    def pos(w):
        return (P @ w).reshape(3, -1).T

    def project(Q):
        return (P.T @ Q.T.ravel()) / np.asarray(P.multiply(P).sum(0)).ravel()

    return x0, y0, maps, P, sample, pos, project


def start():
    data = Path(".work/guide/expanded.bin").read_bytes()
    _, N, _, ang = struct.unpack("<3id", data[:20])
    m = N + 3
    p = np.frombuffer(data[20:], "<i4").reshape(-1, m, m, 3)[0]
    a, b = (np.indices((m, m)).reshape(2, -1) - 1) * (150 / 112)
    x, y = (a - b) / np.sqrt(2), (a + b - 150) / np.sqrt(2)
    c = p.reshape(-1, 3) / 2**22 + np.c_[x, y, np.zeros_like(x)]
    v, w = np.cos(ang), np.sin(ang)
    return c @ np.array([[1, 0, 0], [0, v, -w], [0, w, v]])


def goals(a, b):
    tri = np.fromfile(J / "tri.dat").reshape(-1, 3).astype("i")
    rest = np.fromfile(J / "uv.dat").reshape(-1, 2)
    poses = np.fromfile(J / "xyz.dat").reshape(-1, len(rest), 3)
    M = transfer(np.c_[rest[:, 1], -rest[:, 0]], tri, a, b)
    return lambda t: M @ poses[round((t - 5) * 180)]


class Petal:
    samples = 1
    weight = 0.4
    soft = 0.00055
    solve = staticmethod(Squeeze.solve)
    reference = staticmethod(Squeeze.reference)

    def active(self, Q, threshold):
        r = scan(Q, self.sub)
        i, j = np.nonzero(r > threshold)
        return basis(i, j, self.sub)[1:]

    def peaks(self, Q, limit, margin):
        sub, density = 12, 6
        r = scan(Q, sub)
        if r.max() < limit:
            return None
        size = 1 + 2 * (sub // density)
        # strongest local excess and regular coarse sampling
        i, j = np.nonzero(r > limit - margin)
        z = (i % (sub // density) == 0) & (j % (sub // density) == 0)
        maxima = maximum_filter(r, size=size)
        z |= r[i, j] == maxima[i, j]
        i, j = i[z], j[z]
        return basis(i, j, sub)[1:]

    def __init__(self, sub):
        self.sub = sub
        self.grid = grid()
        self.a, self.b, (self.S, *_) = self.grid[4](1)
        self.goal = goals(self.a, self.b)
        self.zone = np.hypot(self.a - 75, self.b - 75)
        self.advance = solver(112, petal=self)[1]
        self.fix = projector(petal=self)
        self.ex = 0

    def separation(self, sample):
        a, b, (S, U, V, *_) = sample(2, all=True)
        moments = self.grid[3]

        def avoid(Q, w):
            z = S @ Q
            v = np.cross(U @ Q, V @ Q)
            v /= np.linalg.norm(v, axis=1)[:, None]
            i, j = cKDTree(z).query_pairs(1.34, output_type="ndarray").T
            keep = (np.hypot(a[j] - a[i], b[j] - b[i]) > 3.95) & (a[i] <= b[i])
            i, j = i[keep], j[keep]
            e = z[j] - z[i]
            if len(e):
                sign = np.sign((v[i] * v[j]).sum(1))
                d = v[i] + v[j] * sign[:, None]
                d /= np.linalg.norm(d, axis=1)[:, None]
                d *= np.sign((d * e).sum(1))[:, None]
                e /= np.linalg.norm(e, axis=1)[:, None]
                r = (e * d).sum(1)
                edge = (a == 0) | (b == 0) | (a == 150) | (b == 150)
                ok = (r > 0.2) | edge[i] | edge[j]
                d[r < 0.2] = e[r < 0.2]
                e = d[ok]
                i, j = i[ok], j[ok]
            B = S[j] - S[i]
            gap = (
                sp.hstack([B.multiply(f[:, None]) for f in e.T], format="csr") @ moments
            )

            return gap, np.minimum(0.3, np.maximum(0.15, gap @ w + 0.007))

        return avoid

    def cost(self, f, k):
        u = self.soft
        r = f / u
        return 0.5 * k * (f * f * r * r).sum(), f * r * r, 3 * r * r

    def descend(self, w, fn, solve, damp, it):
        eye = sp.eye(len(w), format="csc")
        w = w + self.ex
        for _ in range(it):
            f, g, B = fn(w, True)
            d = solve(B + eye * damp, -g)
            alpha = 1.0
            slope = d @ g
            for j in range(14):
                l = fn(w + alpha * d)
                if l < f + alpha * 0.1 * slope:
                    break
                alpha *= 0.5

            w += alpha * d
        return w


def plan(L, how, dist):
    startt, end = {"lift": (8 + 1 / 3, 9), "flap": (6, 7), "top": (7, 7.5)}[how]
    times = np.arange(round(startt * 180), round(end * 180) + 1) / 180
    y = np.array([L.goal(t) for t in times])
    arc = np.r_[0, np.cumsum(np.linalg.norm(np.diff(y, axis=0), axis=2).max(1))]
    for u in np.linspace(0, arc[-1], 1 + int(np.ceil(arc[-1] / dist))):
        r = min(len(times) - 2, np.searchsorted(arc, u, side="right") - 1)
        frac = (u - arc[r]) / (arc[r + 1] - arc[r])
        yield times[r] + frac / 180, y[r] + frac * (y[r + 1] - y[r])


def propose(
    how, Q, count, dist, damp, mom, power, it, sub, limit, pull, *, retained=False
):
    L = Petal(sub)
    q = Q
    prev = q.copy()
    fix = L.fix
    program = list(plan(L, how, dist))
    init = L.S @ q
    for k, ((_, old), (t, y)) in enumerate(itertools.pairwise(program)):
        if k >= count:
            break
        if how == "lift" and k == 120:
            # Ease off where the middle of the flap pulls the underlying packet.
            damp, mom, power, limit, pull = (
                (0.009, 0.61, 12, 0.019, 0.009)
                if retained
                else (0.012, 0.625, 14, 0.019, 0.012)
            )
        if retained and k < 120:
            prev = q
            q = np.load(D / f"lift{k}.npy")
            continue
        z = L.S @ q
        delta = y - old
        # feedback to compensate lost motion
        missed = old - program[0][1] - (z - init)
        corr = missed * pull
        velocity = q - prev
        y1 = z + mom * (L.S @ velocity) + (1 - mom) * (delta + corr)
        w = damp * (1 + 2 * np.maximum(0, 1 - L.zone / 18))
        if retained:
            # The mirror applies the same soft target at the tail corner.
            anchor = np.exp(-(L.a**2 + (150 - L.b) ** 2) / 80)
            y1 += (init - y1) * anchor[:, None] * 0.1
            w *= 1 + 4 * anchor
        L.ex = 0
        p = L.advance(q, y1, w, 0.060, limit, power, int(it))
        r = scan(p, 12)
        mx = r.max()
        if mx > 0.01952:
            p = fix(p, g=0.01933, margin=0.00024, count=8, step=0.49, imax=90)
        m1 = scan(p, 14).max()
        if m1 > 0.01973:
            L.ex = L.grid[-1](p - q)
            p = L.advance(q, y1, w, 0.060, limit, power, 6)
            p = fix(p, g=0.01933, margin=0.00024, count=9, step=0.49, imax=90)
            m1 = scan(p, 14).max()

        print(how, k + 1, t, m1, flush=True)
        np.save(D / (("retained" if retained else how) + str(k) + ".npy"), p)
        prev = q
        q = p
    return q
