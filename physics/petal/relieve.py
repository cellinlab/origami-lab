"""Re-aim an intact petal while protecting both spacing and strain.

Only proposes motion. Recheck the quantized path with the solid checker
and both precisions of the independent IPC mesh before using it.
"""

import argparse
import gzip
import struct

import numpy as np
from bend import steering
from gather import Repair, check, seed
from generate import quantize, scale
from motion import D, Petal, basis, scan
from scipy import sparse as sp
from scipy.spatial import cKDTree

fork = 400


class Relief(Petal):
    weight = 1.6

    @staticmethod
    def reference(u, v):
        # Increase the drive toward zero membrane strain. This is a search
        # gain, not the measured fraction of plastic or elastic response.
        return tuple(x * (1 - 0.12) / 0.985 for x in Petal.reference(u, v))

    def separation(self, sample):
        x, y, (S, *_) = sample(2, all=True)
        P = self.grid[3]

        def pairs(q, w):
            p = S @ q
            i, j = cKDTree(p).query_pairs(0.83, output_type="ndarray").T
            i, j = np.r_[i, j], np.r_[j, i]
            keep = (x[i] <= y[i]) & (np.hypot(x[j] - x[i], y[j] - y[i]) > 4)
            i, j = i[keep], j[keep]
            if not len(i):
                return sp.csr_matrix((0, len(w))), np.empty(0)
            d0 = np.sum((p[j] - p[i]) ** 2, axis=1)
            # Keep separate seeds for different patches of original paper.
            tag = (i * 11 + (x[j] // 15).astype(int)) * 11 + (y[j] // 15).astype(int)
            z = np.lexsort((d0, tag))
            use = z[np.r_[True, np.diff(tag[z]) != 0]]
            i, j = i[use], j[use]
            a, b = x[j].copy(), y[j].copy()

            def dot(u, v):
                return np.einsum("ij,ij->i", u, v)

            # Project the second sample onto its smooth patch, including
            # the box constraints at the four free edges.
            for r in range(5):
                A, B, C, *_ = basis(
                    np.rint(a * 112 / 150 * 1e7).astype("i8"),
                    np.rint(b * 112 / 150 * 1e7).astype("i8"),
                    10000000,
                )
                e = A @ q - p[i]
                if r == 4:
                    break
                u, v = B @ q, C @ q
                h = dot(u, v)
                m, n = dot(u, u), dot(v, v)
                d, t = dot(e, u), dot(e, v)
                da = np.clip((n * d - h * t) / (m * n - h * h), a - 150, a)
                db = np.clip((t - h * da) / n, b - 150, b)
                a -= np.clip((d - h * db) / m, a - 150, a)
                b -= db
            length = np.linalg.norm(e, axis=1)
            if not np.all(np.isfinite(length) & (length > 1e-9)):
                raise ValueError("lost contact direction")
            use = length < 0.55
            delta = A[use] - S[i[use]]
            normal = e[use] / length[use, None]
            G = (
                sp.hstack([delta.multiply(k[:, None]) for k in normal.T], format="csr")
                @ P
            )
            return G, np.minimum(0.16, np.maximum(0.117, G @ w + 0.003))

        return pairs

    def descend(self, w, fn, solve, damp, it):
        eye = sp.eye(len(w), format="csc")
        for _ in range(it):
            f, g, B = fn(w, True)
            d = solve(B + eye * damp, -g)
            h = min(1, 0.48 / np.max(abs(d)))
            for _ in range(16):
                if fn(w + h * d) < f + 0.1 * h * (d @ g):
                    break
                h *= 0.5
            w = w + h * d
        return w


class Protect(Repair):
    def __init__(self, sheet):
        super().__init__()
        self.pairs = sheet.separation(self.grid[4])

    def correct(self, x):
        w = self.project(x)
        J = self.membrane(x)
        R = self.B + 2 * (J.T @ J)
        C, _ = self.pairs(x, w)
        C = C[C @ w < 0.22]
        for _ in range(13):
            A, e = self.evaluate(w, 0.01920, 0.00033)
            gaps = C @ w
            if (A is None or self.maximum < 0.019385) and np.all(gaps > 0.110):
                break
            if A is None:
                A = sp.csr_matrix((0, len(w)))
                e = np.array([])
            weight = 1 / (1 + np.exp(np.minimum(18, -e / 0.000039)))
            g = A.T @ (e.clip(min=-0.00002) * weight)
            H = A.T @ A.multiply(weight[:, None]) + R * 0.0018
            # A strain correction can close a gap that was clear when
            # motion was first proposed. Keep it in the same linear solve.
            active = gaps < 0.123
            G = C[active]
            g += 0.02 * (G.T @ (gaps[active] - 0.116).clip(max=0))
            H += 0.02 * (G.T @ G)
            w -= Petal.solve(H, g) * 0.62
        return self.pos(w)


def propose(sheet, start, count, *, step=0.36, pressure=0, turn=False, arc=0):
    a, b, S = sheet.a, sheet.b, sheet.S
    ideal = sheet.goal(9)
    initial = S @ seed(0)
    anchor = np.exp(-(a**2 + (150 - b) ** 2) / 160) + np.exp(
        -((150 - a) ** 2 + (150 - b) ** 2) / 160
    )
    tip = np.exp(-(a * a + b * b) / 150)
    side = np.exp(-(a * a + (b - 75) ** 2) / 150)
    hub = np.exp(-(sheet.zone**2) / 150)
    patch, guide = steering(a, b, turn)
    w = 0.008 * (1 + 6 * (side + hub + tip) + 12 * anchor + pressure * patch)
    tilt = np.exp(-(sheet.zone**2) / 750) - np.exp(-(a * a + b * b) / 500)
    center = np.flatnonzero((a == 75) & (b == 75))[0]
    prev = v = start
    for _ in range(count):
        z = S @ v
        diff = ideal - z
        dist = np.linalg.norm(diff, axis=1)
        delta = diff / np.maximum(26, dist[:, None])
        rate = np.clip((dist[0] - dist[center] - 0.3) * 0.8, -0.85, 0.85)
        y = z + step * delta * (1 - rate * tilt[:, None]) + 0.36 * (S @ (v - prev))
        y += (initial - y) * anchor[:, None] * 0.09
        if arc:
            guide(y, z, v, arc)
        trial = sheet.advance(v, y, w, 0.062, 0.01894, 14, 5)
        prev, v = v, (yield trial)


def connect(model, a, b, depth=0):
    if check(a, b):
        return [b]
    if depth >= 5 or (depth == 0 and not check(b, b)):
        raise ValueError("unresolved relief interval")
    mid = quantize(model.correct((a + b) / 2))
    return connect(model, a, mid, depth + 1) + connect(model, mid, b, depth + 1)


def encode(poses, rejected):
    idx = np.triu_indices(115)

    def ints(q):
        raw = q.reshape(115, 115, 3)
        if not np.array_equal(
            raw, raw.transpose(1, 0, 2) * [-1, 1, 1]
        ) or not np.array_equal(q, quantize(q)):
            raise ValueError("invalid control net")
        return np.rint(raw[idx] * scale).astype("i8")

    prev = ints(poses[0])
    data = bytearray(struct.pack("<4s3I", b"RLS1", fork, len(poses) - 1, prev.size))
    data += prev.astype("<i4").tobytes()
    # An isolated negative control. Never insert this into the motion.
    data += ints(rejected).astype("<i4").tobytes()
    for q in poses[1:]:
        cur = ints(q)
        if np.max(abs(cur - prev)) >= 2**31:
            raise ValueError("relief overflow")
        data += (cur - prev).astype("<i4").tobytes()
        prev = cur
    (D / "relieve.bin").write_bytes(gzip.compress(data, compresslevel=6, mtime=0))


def refold(poses):
    # First roll the two flanks toward one another. Then use a local
    # normal displacement on both sides to avoid opening the crease.
    for turn, step, pressure, arc, release in (
        (True, 0.24, 28, -0.18, 0.18),
        (False, 0.04, 32, -0.36, 0.04),
    ):
        sheet = Relief(5)

        def reference(u, v, amount=release):
            return tuple(x * (1 - amount) / 0.985 for x in Petal.reference(u, v))

        sheet.reference = reference
        model = Protect(sheet)
        trials = propose(
            sheet, poses[-1], 7, step=step, pressure=pressure, turn=turn, arc=arc
        )
        proposal = next(trials)
        for j in range(7):
            q = quantize(model.correct(proposal))
            if scan(q, 14).max() > 0.01959:
                q = quantize(model.correct(q))
            poses.extend(connect(model, poses[-1], q))
            print("roll" if turn else "bend", j + 1, fork + len(poses) - 1, flush=True)
            if j < 6:
                proposal = trials.send(q)


def generate(count):
    sheet = Relief(5)
    model = Protect(sheet)
    poses = [seed(fork)]
    trials = propose(sheet, poses[0], count)
    p = next(trials)
    rejected = quantize(model.repair(p, 0.62, 0.0018, 2))
    if check(rejected, rejected):
        raise ValueError("lost the control intersection")
    for j in range(count):
        q = quantize(model.correct(p))
        if j >= 16 and scan(q, 14).max() > 0.01959:
            q = quantize(model.correct(q))
        print(j + 1, flush=True)
        poses.extend(connect(model, poses[-1], q))
        # Carry the actual position but drop velocity feedback here.
        # Keeping the momentum violates the skin limit at proposal 18.
        if j + 1 == 16 and count > 16:
            trials = propose(sheet, q, count - 16)
            p = next(trials)
        elif j + 1 < count:
            p = trials.send(q)
    if count == 38:
        refold(poses)
    encode(poses, rejected)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--steps", type=int, default=38)
    opts = parser.parse_args()
    if opts.steps < 1 or opts.steps > 200:
        parser.error("invalid proposal count")
    generate(opts.steps)
