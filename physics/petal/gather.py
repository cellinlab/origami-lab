"""Hold the step-9 target while correcting both skins of the entire sheet.

All gains and the cutoff are numerical search parameters. Re-audit the
decoded result independently of the collocation points and this solver.
"""

import gzip
import subprocess
import struct

import numpy as np
from generate import quantize, scale
from motion import D, Petal, basis, grid, scan
from projection import projector
from scipy import sparse as sp
from scipy.ndimage import maximum_filter

held = 367


def seed(frame):
    return np.fromfile(D / f"seed-{frame}.dat", "<f8").reshape(115 * 115, 3)


class Repair:
    def __init__(self):
        self.grid = grid()
        _, _, self.maps, P, sample, self.pos, self.project = self.grid
        self.evaluate = projector(petal=self, linearize_only=True)
        a, b, (S, self.U, self.V, E, G, H) = sample(1)
        fix = np.exp(-(a * a + (150 - b) ** 2) / 140) + np.exp(
            -((150 - a) ** 2 + (150 - b) ** 2) / 140
        )
        w = 0.01 * (1 + np.exp(-a * a / 145) + 6 * fix)
        fit = sp.block_diag([S.multiply(w[:, None])] * 3, format="csr") @ P
        bend = 0.16 * (
            sp.block_diag([sp.vstack([E, G * np.sqrt(2), H])] * 3, format="csr") @ P
        )
        self.B = bend.T @ bend + fit.T @ fit + sp.eye(P.shape[1]) * 2e-6
        self.Ud = [self.U @ m for m in self.maps]
        self.Vd = [self.V @ m for m in self.maps]

    def peaks(self, Q, limit, margin):
        r = scan(Q, 12)
        self.maximum = r.max()
        i, j = np.nonzero(r > limit - margin)
        if len(i) == 0:
            return None
        peaks = maximum_filter(r, size=3)
        use = ((i % 2 == 0) & (j % 2 == 0)) | (r[i, j] >= peaks[i, j])
        return basis(i[use], j[use], 12)[1:]

    def membrane(self, x):
        # Jacobian of the in-plane metric at the proposed position.
        u, v = self.U @ x, self.V @ x

        def mul(A, b):
            return A.multiply(b[:, None])

        return sp.bmat(
            [
                [mul(A, u[:, j]) for j, A in enumerate(self.Ud)],
                [mul(A, v[:, j]) for j, A in enumerate(self.Vd)],
                [
                    (mul(A, v[:, j]) + mul(B, u[:, j])) / np.sqrt(2)
                    for j, (A, B) in enumerate(zip(self.Ud, self.Vd, strict=True))
                ],
            ],
            format="csr",
        )

    def repair(self, x, step, damping, stiffness):
        w = self.project(x)
        J = self.membrane(x)
        R = self.B + stiffness * (J.T @ J)
        for _ in range(10):
            A, e = self.evaluate(w, 0.01926, 0.00037)
            if A is None or self.maximum < 0.019415:
                break
            # A control displacement affects neighboring tangent vectors.
            # Solve for their support as well, not just the offending rows.
            active = abs(A).sum(0).A1 > 0
            i = np.flatnonzero(abs(R) @ active.astype(float) > 0)
            A = A[:, i]
            M = R[i][:, i] * damping
            weight = 1 / (1 + np.exp(np.minimum(18, -e / 0.000039)))
            g = A.T @ (e.clip(min=-0.00002) * weight)
            H = A.T @ A.multiply(weight[:, None])
            w[i] -= Petal.solve(H + M, g) * step
        return self.pos(w)


def encode(poses):
    idx = np.triu_indices(115)

    def integers(q):
        raw = q.reshape(115, 115, 3)
        if not np.array_equal(raw, raw.transpose(1, 0, 2) * [-1, 1, 1]):
            raise ValueError("lost mirror")
        return np.rint(raw[idx] * scale).astype("i8")

    prev = integers(poses[0])
    if not np.array_equal(poses[0], seed(held)):
        raise ValueError("discontinuous handoff")
    out = bytearray(struct.pack("<4s3I", b"GTH1", held, len(poses) - 1, prev.size))
    out += prev.astype("<i4").tobytes()
    for pose in poses[1:]:
        cur = integers(pose)
        delta = cur - prev
        if np.max(np.abs(delta)) >= 2**31 or not np.array_equal(quantize(pose), pose):
            raise ValueError("bad delta")
        out += delta.astype("<i4").tobytes()
        prev = cur
    (D / "gather.bin").write_bytes(gzip.compress(out, compresslevel=6, mtime=0))


def propose(count, model):
    sheet = Petal(5)
    prev = v = seed(held)
    a, b, S = sheet.a, sheet.b, sheet.S
    initial = S @ seed(0)
    ideal = sheet.goal(9)
    anchor = np.exp(-(a**2 + (150 - b) ** 2) / 95) + np.exp(
        -((150 - a) ** 2 + (150 - b) ** 2) / 95
    )
    taper = np.exp(-a * a / 128)
    for i in range(count):
        # Start gently. Then increase the edge and retention objectives
        # together, to reduce the pull on the buried neck and tail.
        if i < 30:
            edge, ret, reg, extr, step, mu = 1, 0.036, 0.066, 0.5, 0.65, 0.002
        else:
            edge, ret, reg, extr, step, mu = 2.1, 0.064, 0.070, 0.46, 0.62, 0.003
        w = 0.008 * (1 + edge * taper + 8 * anchor)
        z = S @ v
        y = z + 0.01 * (ideal - z) + 0.57 * (S @ (v - prev))
        y += (initial - y) * anchor[:, None] * ret
        sheet.ex = sheet.grid[-1](v - prev) * extr
        p = sheet.advance(v, y, w, reg, 0.019, 14, 5)
        if scan(p, 12).max() > 0.01955:
            p = model.repair(p, step, mu, 3)
        prev, v = v, quantize(p)
        yield v


def check(a, b):

    result = subprocess.check_output(
        [D / "check", "--whole"], input=np.stack([a, b]).astype("<f8").tobytes()
    )
    row = np.fromstring(result, sep=" ")
    if row.shape != (9,) or not np.all(np.isfinite(row)):
        raise ValueError("invalid audit")
    return (
        row[1] == 0
        and row[3] >= 0.98
        and row[4] <= 1.02
        and row[5] == 1
        and row[6] == 1
    )


def connect(model, a, b, depth=0):
    if check(a, b):
        return [b]
    if depth >= 5 or (depth == 0 and not check(b, b)):
        raise ValueError("unresolved gather interval")
    middle = quantize(model.repair((a + b) / 2, 0.65, 0.002, 3))
    return connect(model, a, middle, depth + 1) + connect(model, middle, b, depth + 1)


def discrepancy(x, landmarks):
    tip, left, hub = landmarks @ x
    ridge = 75 / np.sqrt(2)
    return max(
        np.linalg.norm(tip - [0, 150 - ridge, 0]),
        abs(left[0]),
        np.linalg.norm(hub - [0, ridge, 0]),
    )


def generate():
    model = Repair()
    a, b, (S, *_) = model.grid[4](1)
    landmarks = S[((a == 0) & ((b == 0) | (b == 75))) | ((a == 75) & (b == 75))]
    poses = [seed(held)]
    initial = discrepancy(poses[0], landmarks)
    for j, p in enumerate(propose(100, model), 1):
        worst = discrepancy(p, landmarks)
        print(j, worst, flush=True)
        # A better tip can't justify an even larger miss at the hub.
        # Stop BEFORE the first proposal worse than the starting maximum.
        if worst > initial:
            if len(poses) == 1:
                raise ValueError("no progress")
            encode(poses)
            return
        group = connect(model, poses[-1], p)
        if any(discrepancy(q, landmarks) > initial for q in group):
            raise ValueError("intermediate pose outside target envelope")
        poses.extend(group)
    raise ValueError("search cutoff not reproduced")


if __name__ == "__main__":
    generate()
