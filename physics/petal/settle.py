"""Guide the first two air gaps at four fixed stations of the step-9 packet.

The rim guard follows the moving nearest points on the opposite skin.
The proposals must be checked on the quantized net independently.
"""

from pathlib import Path

import numpy as np
from closure import pack
from closure_check import read
from closure_order import cross, station_y, xs
from infeed import getq
from motion import D, basis
from scipy import sparse as sp
from scipy.spatial import cKDTree
from squeeze import Squeeze
from turn import middle


class Settle(Squeeze):
    def __init__(self, seed):
        super().__init__(seed)
        self.phase = 2
        j, i = np.indices((225, 225)).reshape(2, -1)
        self.skin, self.du, self.dv = basis(i, j, 2)[:3]
        self.faces = read("squeeze")[1].copy()

    def section(self, q, stations=xs, *, gaps=False):
        # Intersect the two skins at each fixed station. Use their mean material
        # coordinates only for the velocity estimate, never as layer evidence.
        p = self.skin @ q
        normal = np.cross(self.du @ q, self.dv @ q)
        normal *= 0.036 / np.linalg.norm(normal, axis=1)[:, None]
        p = np.r_[p + normal, p - normal]
        t = p[self.faces, 1]
        ids = self.faces[(t.min(1) <= station_y) & (t.max(1) >= station_y)]
        rows, heights = [], []
        for x in stations:
            ts = p[ids, :2] - [-x, station_y]
            area = cross(ts[:, 1] - ts[:, 0], ts[:, 2] - ts[:, 0])
            B = cross(ts[:, [1, 2, 0]], ts[:, [2, 0, 1]]) / area[:, None]
            use = B.min(1) > 0
            B, idx = B[use], ids[use]
            if len(idx) != 8:
                raise ValueError("lost the four-ply section")
            z = (B * p[idx, 2]).sum(1)
            a = (idx % 225 * B).sum(1) * 150 / 224
            b = (idx % (225**2) // 225 * B).sum(1) * 150 / 224
            order = (-z).argsort()
            rows.append(np.c_[a, b][order])
            heights.append(z[order])
        uv = np.stack(rows).reshape(len(stations), 4, 2, 2).mean(2) * 112 / 150
        if not gaps:
            return uv
        z = np.stack(heights)
        return uv, z[:, 1:6:2] - z[:, 2:7:2]

    def rim(self, q):
        # Linearize the normal separation at near contacts along the rim.
        ds = 0.05
        u = np.linspace(0, 112, int(np.ceil(150 / ds)) + 1)
        v = u * 0
        s, t = np.r_[u, v], np.r_[v + 112, u]
        S = basis(s, t, 1)[0]
        z = S @ q
        tr = cKDTree(self.skin @ q)
        neigh = tr.query_ball_point(z, 0.89, return_sorted=True)
        I = np.repeat(np.arange(len(z)), [len(h) for h in neigh])
        J = np.concatenate(neigh)
        i, j = J % 225 / 2, J // 225 / 2
        ok = np.hypot(i - s[I], j - t[I]) > 4
        I, i, j = I[ok], i[ok], j[ok]
        for it in range(6):
            T, U, V = basis(i, j, 1)[:3]
            y = T @ q
            N = np.stack([U @ q, V @ q], axis=1)
            if it == 5:
                break
            d = (N @ (z[I] - y)[:, :, None])[:, :, 0]
            i, j = np.clip(np.stack([i, j]) + d.T * 112 / 150, 0, 112)
        l = np.linalg.norm(z[I] - y, axis=1)
        use = np.flatnonzero(l < 0.137)
        use = use[np.argsort(l[use])]
        u = np.unique(I[use], return_index=True)[1]
        use = use[np.sort(u)]

        A = S[I[use]] - T[use]
        norm = (z[I[use]] - y[use]) / l[use, None]
        return (
            sp.hstack([A.multiply(c[:, None]) for c in norm.T], format="csr")
            @ self.grid[3]
        )

    def step(self, q):
        H, g, C, x = super().step(q)
        z = self.sheet.S @ q
        a, b = self.a, self.b
        n = len(a)
        X, Y, Z = self.T[:n], self.T[n : 2 * n], self.T[2 * n :]

        def patch(u, v, r, t):
            return np.exp(-(((a - u) / r) ** 2) - ((b - v) / t) ** 2)

        def add(A, w, v):
            nonlocal H, g
            K = A.T.multiply(w)
            H += K @ A
            g += K @ v

        w = 14 * patch(75, 75, 6, 6) + 16 * patch(0, 0, 6, 6) + 5 * patch(0, 75, 6, 6)
        d = self.goal - z
        v = d / np.maximum(16, np.linalg.norm(d, axis=1)[:, None])
        add(self.T, np.tile(w, 3), (0.18 * v).T.ravel())
        add(self.pin, np.full(6, 4500), (self.prev - z)[self.end].T.ravel() * 0.015)
        add(X + 0.30 * Y, patch(17, 109, 2, 5) * 110, np.full(n, 0.004))
        add(X + 0.10 * Y, patch(0, 106, 3, 8) * 125, np.full(n, 0.005))
        add(Z, patch(3, 106, 7, 10) * 7, np.full(n, -0.095))
        add(Z, patch(116, 127, 13, 13) * 3.5, np.full(n, 0.055))
        g *= 0.57
        R = self.rim(q)
        H += 2100 * R.T @ R
        g += 2100 * R.T @ np.clip(0.102 - R @ x, 0, 0.009)
        ids = [
            np.argmin(np.hypot(a - u, b - v)) for u, v in [(0, 0), (0, 75), (75, 75)]
        ]
        d = d[ids]
        B = self.T[[i + n * j for i in ids for j in range(3)]]
        v = (d / np.linalg.norm(d, axis=1)[:, None]) * 0.17
        H += 500 * B.T @ B
        g += 500 * B.T @ v.ravel()
        # Vertical speed at a fixed ray equals the normal velocity divided by n_z.
        uv = self.section(q)
        S, U, V = basis(*uv.reshape(-1, 2).T, 1)[:3]
        N = np.cross(U @ q, V @ q)
        N /= N[:, 2:]
        B = (
            sp.hstack([S.multiply(c[:, None]) for c in N.T], format="csr")
            @ self.grid[3]
        )
        ids = np.arange(16).reshape(4, 4)[:, :2].ravel()
        A = B[ids] - B[ids + 1]
        add(
            A,
            400 * np.array([3, 1, 0.35, 0.35, 0.34, 0.35, 0.33, 0.35]),
            -0.15 * np.array([1, 0.18, 0.45, 0.6, 0.32, 0.62, 0.22, 0.66]),
        )
        add(X + 0.32 * Y, 30 * patch(1, 106, 4, 12), np.full(n, 0.025))
        return H, g, C, x

    def advance(self, q):
        return self.move(
            q,
            iterations=32,
            tolerance=0.019749,
            projection=(0.43, 0.58, 0.04, 0.013, 0.91),
        )


def generate():
    seed = np.memmap(D / "kami.seed", dtype="<f8", mode="r", shape=(480, 115**2, 3))
    model = Settle(seed[0])
    path = [getq("squeeze", 760, 57)]
    for k in range(25):
        q = path[-1]
        p = model.advance(q)
        if k in (10, 23, 24):
            path.append(middle(model, q, p, quarter=(k == 10))[0])
        path.append(p)
        print(k, len(path) - 1, flush=True)
    return pack(path, 817)


if __name__ == "__main__":
    result = generate()
    (D / "settle.bin").write_bytes(result)
    if result != Path("public/physics/settle.bin").read_bytes():
        raise ValueError("different controls, repeat checks")
