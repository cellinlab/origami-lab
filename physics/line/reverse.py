"""B10 reverse-side test pick. A displacement guide, not a pressure law.

Keep the first fold and both side grips fixed. Spread the proposal over the
corner and remove the mean fore-aft penalty so the cup can follow the paper.
Acceptance is on the decoded trajectory in scripts/reverse.ts.
"""

import gzip
import hashlib
import json
import struct

from pathlib import Path
import numpy as np
from scipy import sparse as sp
from scipy.ndimage import maximum_filter
from kami import Midpoints, scan72
from gather import quantize, Petal, basis, scale

root = Path(".work/reverse")


class Reverse(Midpoints):
    def __init__(self):
        super().__init__()
        P = self.grid[3]
        mask = (np.indices((115, 115)).sum(0) >= 180).ravel()
        self.ids = np.flatnonzero(abs(P.T) @ np.tile(mask, 3) > 0)
        a, b, (S, *_) = self.grid[4](1)
        # Center the displacement on exposed paper near the tip.
        z = (a - 108 * 150 / 112) ** 2 + (b - 108 * 150 / 112) ** 2
        self.pull = np.asarray((np.exp(-z / 6) @ S) @ self.maps[2]).ravel()
        self.pull = np.pad(
            self.pull / self.pull.sum(), (P.shape[1] - self.pull.size, 0)
        )[self.ids]
        patch = sp.block_diag([S[z <= 10**2]] * 3, format="csr") @ P[:, self.ids]
        self.slide = np.repeat([0.0, 0.0, 1.0], patch.shape[0] // 3)
        w = patch.shape[0] // 3
        shift = np.repeat([0, 1, 0], w)[:, None]
        self.patch = (
            patch - sp.csr_matrix(shift) @ sp.csr_matrix((shift.T @ patch) / w) * 0.9999
        )
        self.smooth = self.B[self.ids][:, self.ids]

    def peaks(self, Q, limit, margin):
        n = 14
        raw = np.ascontiguousarray(Q, dtype="d")
        r = np.zeros((n * 112 + 1,) * 2)
        scan72.scan(raw.ctypes.data, n, r.ctypes.data)
        r[np.add.outer(np.arange(len(r)), np.arange(len(r))) < 158 * n] = 0
        self.peak = r.max()
        i, j = np.nonzero(r > limit - margin)
        if not len(i):
            return None
        keep = (r[i, j] >= maximum_filter(r, size=3)[i, j]) | (
            (i % 3 == 0) & (j % 3 == 0)
        )
        return basis(i[keep], j[keep], n)[1:]

    def step(self, q):
        w = self.project(q)
        ids = self.ids
        J = self.membrane(q)[:, ids]
        R = J.T @ J + self.smooth * 1.3 + 0.35 * (self.patch.T @ self.patch)
        A, e = self.evaluate(w, 0.017, 0)
        A = A[:, ids]
        weight = (
            np.clip(0.00075 / np.maximum(0.0198 - 0.017 - e, 0.00001), 0, 2) ** 2 * 16
        )
        d = Petal.solve(
            R + A.T @ A.multiply(weight[:, None]), -self.patch.T @ self.slide
        )
        d *= 0.45 / (-self.pull @ d)
        # Linearize active strain constraints on both skins.
        for _ in range(12):
            u = w.copy()
            u[ids] += d
            v = quantize(self.pos(u))
            A, e = self.evaluate(self.project(v), 0.01895, 0.00023)
            if self.peak < 0.01927:
                break
            A = A[:, ids]
            W = np.clip((e + 0.00023) / 0.0004, 0.03, 1.0) ** 2
            d -= 0.74 * Petal.solve(
                0.008 * R + A.T @ A.multiply(W[:, None]), A.T @ (W * np.maximum(0, e))
            )
        return v


def generate():
    solver = Reverse()
    seed = (root / "seed").read_bytes()
    q = np.frombuffer(seed, dtype="<f8").reshape(115**2, 3)
    i, j = np.triu_indices(115)
    keep = i + j >= 180
    ix = i[keep] * 115 + j[keep]
    data = bytearray(struct.pack("<4I", 0x314B4350, 20, 180, len(ix)))
    for _ in range(20):
        v = solver.step(q)
        delta = (v - q) * scale
        if not np.array_equal(delta, delta.astype("<i4")):
            raise ValueError("nonintegral shift")
        data += delta[ix].astype("<i4").tobytes()
        q = v
    data = gzip.compress(data, mtime=0)
    (root / "reverse.bin").write_bytes(data)
    report = {
        "seed": hashlib.sha256(seed).hexdigest(),
        "hash": hashlib.sha256(data).hexdigest(),
    }
    (root / "reverse-source.json").write_text(json.dumps(report, indent=2) + "\n")
    print(report)


if __name__ == "__main__":
    generate()
