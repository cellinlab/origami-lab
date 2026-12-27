"""Add small, symmetric midpoint displacements only on unverified 72 µm spans."""

import gzip
import struct
from ctypes import CDLL
from pathlib import Path

import numpy as np
from gather import D, Petal, Repair, basis, projector, quantize, scale
from motion import lib
from scipy.ndimage import maximum_filter

scan72 = CDLL(str(D / "scan72.so"))
scan72.scan.argtypes = lib.scan.argtypes
scan72.scan.restype = None


class Midpoints(Repair):
    def __init__(self):
        super().__init__()
        self.evaluate = projector(petal=self, linearize_only=True, half=0.036)

    def peaks(self, Q, limit, margin):
        n = 12
        v = np.ascontiguousarray(Q, dtype="d")
        r = np.zeros((n * 112 + 1,) * 2)
        scan72.scan(v.ctypes.data, n, r.ctypes.data)
        i, j = np.nonzero(r > limit - margin)
        if not len(i):
            return None
        local = maximum_filter(r, size=3)
        keep = (r[i, j] >= local[i, j]) | ((i % 3 == 0) & (j % 3 == 0))
        return basis(i[keep], j[keep], n)[1:]

    def middle(self, q, limit=0.01958):
        # Regularize in-plane distortion and curvature changes outside the
        # nearly active controls. These samples only propose a new path.
        w = self.project(q)
        J = self.membrane(q)
        H = J.T @ J + self.B
        for _ in range(5):
            A, e = self.evaluate(w, limit, 0.00014)
            if A is None or e.max() < 0.00001:
                break
            use = abs(A).sum(0).A1 > 0
            i = np.flatnonzero(abs(H) @ use.astype(float) > 0)
            A = A[:, i]
            weight = 1 / (1 + np.exp(-e / 0.000014))
            hess = A.T @ A.multiply(weight[:, None]) + 0.0015 * H[i][:, i]
            w[i] -= Petal.solve(hess, A.T @ (e.clip(min=-0.000003) * weight)) * 0.92
        return quantize(self.pos(w))


def generate():
    model = Midpoints()
    raw = np.memmap(D / "kami.seed", dtype="<f8", mode="r", shape=(480, 115**2, 3))
    ids = np.loadtxt(D / "kami.ids", dtype=int, ndmin=1)
    out = bytearray(struct.pack("<4I", 0x314D414B, 479, len(ids), 115**2 * 3))
    for k in ids:
        if 73 <= k < 146:
            raise ValueError("retrace is implicit")
        start = (raw[k] + raw[k + 1]) / 2
        q = model.middle(start)
        delta = (q - start) * (2 * scale)
        if not np.array_equal(delta, delta.astype("<i4")):
            raise ValueError("off lattice")
        out += struct.pack("<I", k) + delta.astype("<i4").tobytes()
        print(k, np.linalg.norm(q - start, axis=1).max(), flush=True)
    Path("public/physics/kami.bin").write_bytes(gzip.compress(out, mtime=0))


if __name__ == "__main__":
    generate()
