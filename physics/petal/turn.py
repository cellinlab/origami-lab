"""Carry the turn across the innermost probe, resolving peaks between poses.

Only the independent whole-volume and mesh checks decide acceptance.
"""

from pathlib import Path

import numpy as np
from closure import pack
from generate import quantize
from infeed import Feed, getq
from kami import scan72
from motion import D, basis
from scipy import sparse as sp
from scipy.ndimage import maximum_filter


def levels(q, n):
    v = np.ascontiguousarray(q, "d")
    r = np.zeros((112 * n + 1,) * 2)
    scan72.scan(v.ctypes.data, n, r.ctypes.data)
    return r


# Strain gradient of the exact offsets. The two tangent directions in the
# flat reference chart are orthonormal.
def active(model, q, limit=0.01982, margin=0.00012, sub=9):
    # search neighborhoods of all local maxima on the approximate map
    r = levels(q, sub)
    a, b = np.nonzero(
        (r > limit - margin - 0.00035)
        & ((r >= maximum_filter(r, size=3)) | (r > limit + 0.0001))
    )
    if len(a) == 0:
        return None, None
    # Include nearby locations, keep tight peaks and isolated violations
    i, j = (
        u.reshape(-1)
        for u in np.broadcast_arrays(
            a[:, None] * 2 + np.repeat([-1, 0, 1], 3),
            b[:, None] * 2 + np.tile([-1, 0, 1], 3),
        )
    )
    sub *= 2
    keep = (i >= 0) & (j >= i) & (j <= 112 * sub)
    places = np.unique((112 * sub + 1) * i[keep] + j[keep])
    i, j = np.divmod(places, 112 * sub + 1)
    U, V, E, F, L = basis(i, j, sub)[1:]
    u, v, h, l, g = [A @ q for A in (U, V, E, F, L)]
    dot = lambda x, y: np.sum(x * y, axis=1)
    a, b, c = dot(u, u), dot(u, v), dot(v, v)
    normal = np.cross(u, v)
    det = dot(normal, normal)
    normal /= np.sqrt(det)[:, None]
    e, f, k = [0.036 * dot(x, normal) for x in (h, l, g)]
    # M = G - 2 z B + z^2 B G^-1 B. Differentiate d^T M d with
    # d held at the current unit principal direction.
    parts = []
    for z in (-1, 1):
        A = a - 2 * z * e + (c * e * e - 2 * b * e * f + a * f * f) / det
        B = b - 2 * z * f + (c * e * f - b * (e * k + f * f) + a * f * k) / det
        C = c - 2 * z * k + (c * f * f - 2 * b * f * k + a * k * k) / det
        R = np.hypot((A - C) * 0.5, B)
        for sign in (-1, 1):
            lam = np.sqrt((A + C) * 0.5 + sign * R)
            val = sign * (lam - 1) - limit
            I = np.where(val > -margin)[0]
            if not len(I):
                continue
            theta = np.arctan2(2 * B[I], (A - C)[I]) / 2
            x, y = np.cos(theta), np.sin(theta)
            if sign < 0:
                x, y = -y, x
            t1 = e[I] * x + f[I] * y
            t2 = f[I] * x + k[I] * y
            w1, w2 = (c[I] * t1 - b[I] * t2) / det[I], (a[I] * t2 - b[I] * t1) / det[I]
            # coefficients for tangent changes and for curvature changes
            d1, d2, d3 = x * x - w1 * w1, x * y - w1 * w2, y * y - w2 * w2
            r1, r2 = -z * 0.036 * (x - z * w1), -z * 0.036 * (y - z * w2)
            parts.append(
                (I, val[I], sign / lam[I], d1, d2, d3, r1 * x, r1 * y + r2 * x, r2 * y)
            )
    if not parts:
        return None, None
    I, res, weight, d1, d2, d3, r1, r2, r3 = (np.concatenate(v) for v in zip(*parts))
    # Normal variation from orthogonality to both tangents
    D = r1[:, None] * h[I] + r2[:, None] * l[I] + r3[:, None] * g[I]
    p, t = dot(D, u[I]), dot(D, v[I])
    w = (c[I] * p - b[I] * t) / det[I]
    m = (a[I] * t - b[I] * p) / det[I]
    du = weight[:, None] * (
        d1[:, None] * u[I] + d2[:, None] * v[I] - w[:, None] * normal[I]
    )
    dv = weight[:, None] * (
        d2[:, None] * u[I] + d3[:, None] * v[I] - m[:, None] * normal[I]
    )
    # reuse the 4x4 B-spline support for each partial
    coef = normal[I] * (weight[:, None])

    def values(M):
        return M.data.reshape(-1, 16)[I]

    dR = values(E) * r1[:, None] + values(F) * r2[:, None] + values(L) * r3[:, None]
    A = values(U)
    B = values(V)
    cols = U.indices.reshape(-1, 16)[I].ravel()
    ptr = np.arange(len(I) + 1) * 16
    return sp.hstack(
        [
            sp.csr_matrix(
                (
                    (
                        A * du[:, j, None] + B * dv[:, j, None] + dR * coef[:, j, None]
                    ).ravel(),
                    cols,
                    ptr,
                ),
                shape=(len(I), 115**2),
            )
            @ model.maps[j]
            for j in range(3)
        ],
        format="csr",
    ), res


def middle(m, q, p, quarter=False):
    # The single tighter turn also constrains both quarter points.
    par = (
        (0.003, 0.15, 0.01983, 0.85, 0.00027, 2, 0.008, [0, -0.5, 0.5], 0.3)
        if quarter
        else (0.006, 0.15, 0.019827, 0.85, 0.00033, 2, 0.0001, [0], 0.6)
    )
    mid = (q + p) / 2
    J = m.membrane(mid)
    strength, mu, limit, omega, margin, slope, prior, times, coeff = par
    H = (J.T @ J + m.B + sp.eye(J.shape[1]) * mu) * strength
    start = m.project(mid)
    y = start.copy()
    for it in range(10):
        R = H
        g = H @ (y - start) * prior
        u = m.pos(y)
        worst = 0
        for t in times if it > 1 else [0]:
            v = (1 - abs(t)) * u + abs(t) * (q if t < 0 else p)
            A, e = active(m, v, limit, margin)
            if A is None:
                continue
            worst = max(worst, e.max())
            w = np.clip(1 + e / margin, 0.01, 1) ** slope
            if t != 0:
                w *= coeff
            R = R + A.T @ A.multiply((w * (1 - abs(t)) ** 2)[:, None])
            g += A.T @ (w * (1 - abs(t)) * np.maximum(e, 0))
        if worst < 0.000016 and it >= 2:
            break
        if worst > 0.005:
            break
        d = m.sheet.solve(R, g)
        y -= d * min(omega, 0.001 / max(abs(d).max(), 1e-15))
        H += 0.025 * (R - H)
    return quantize(m.pos(y)), worst


class Drive(Feed):
    def step(self, q):
        H, b, C, x = super().step(q)
        if not self.lifting:
            return H, b, C, x
        factor, tip, s, r, near, extra, anchor = 0.77, 1.5, 0.18, 0.26, 2.1, 0.16, 1700
        a, l = self.a, self.b
        u = self.goal - self.sheet.S @ q
        v = u / np.maximum(10, np.linalg.norm(u, axis=1))[:, None] * s
        # Guide wing and anchors
        w = tip * np.exp(-(a * a + l * l) / 220) + 0.35 * tip * np.exp(
            -(a * a + (l - 75) ** 2) / 85
        )
        w += tip * 0.08 * np.exp(-(a * a + (l - 34) ** 2) / 480)
        A = self.T.T.multiply(np.tile(w, 3))
        H += A @ self.T
        b += A @ v.T.ravel()
        G = anchor * self.pin.T
        H += G @ self.pin
        b += 0.012 * G @ (self.prev - self.sheet.S @ q)[self.end].T.ravel()
        # extra drive near crease
        g = near * np.exp(-((a - 28) ** 2 + (l - 115) ** 2) / 60)
        w = r * np.exp(-((a / 4) ** 2 + ((l - 105) / 15) ** 2))
        A = self.T.T.multiply(np.r_[g + w, a * 0, 0.25 * w])
        H += A @ self.T
        b += A @ np.r_[np.full(len(a), extra), a * 0, np.full(len(a), -extra * 0.45)]
        b *= factor
        # Hold the material just inside the old return, near (16.6,110).
        # Constrain motion across its projected crease while leaving z free.
        gain, strength, radius, speed, weight, rate = 0.82, 32, 7, -0.009, 1.5, 0.095
        w = np.exp(-((a - 16.6) ** 2 + (l - 110) ** 2) / radius) * strength
        hold = self.T[: len(a)] + 0.198 * self.T[len(a) : 2 * len(a)]
        A = hold.T.multiply(w)
        H += A @ hold
        b += A @ np.full(len(a), speed)
        w = np.exp(-((a / 4) ** 2 + ((l - 106) / 13) ** 2)) * weight
        A = self.T.T.multiply(np.r_[w, 0.02 * w, 0.18 * w])
        H += A @ self.T
        b += A @ np.r_[np.full(len(a), rate), a * 0, np.full(len(a), -rate * 0.3)]
        return H, b * gain, C, x


def generate(count, split):
    raw = np.memmap(D / "kami.seed", dtype="<f8", mode="r", shape=(480, 115**2, 3))
    m = Drive(raw[0])
    m.turn = m.recover = True
    nets = [getq("infeed", 534, 70)]
    for k in range(count):
        m.lifting = k >= 34
        q = nets[-1]
        p = m.move(q, iterations=37, tolerance=0.019711) if m.lifting else m.move(q)
        if k in split:
            nets.append(middle(m, q, p, quarter=k == 9)[0])
        nets.append(p)
        print(k + 1, len(nets) - 1, flush=True)
    return pack(nets, 604)


if __name__ == "__main__":
    split = [0, *range(3, 16), 24, 31, 33, 34]
    result = generate(58, split)
    (D / "turn.bin").write_bytes(result)
    if result != Path("public/physics/turn.bin").read_bytes():
        raise ValueError("regenerated path differs, repeat the independent checks")
