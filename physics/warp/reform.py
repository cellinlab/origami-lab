"""Rebuild the in-plane displacement coefficients for the 72 µm crop.

Lengths in mm. This is a kinematic least-squares fit. Slip and lift
are prescribed, not a solution of force or frictional equilibrium.
"""

import hashlib
import sys
from pathlib import Path

import numpy as np
from scipy import sparse as sp
from scipy.sparse.linalg import spsolve

factor = 0.75
m = 1.38
c = np.hypot(m, 1)
offset = 0.04
X0 = 0.39 * 150 / np.sqrt(8)
R = 0.65
h0 = np.pi / 2


# Vectorized form of spine.ts with the reduced cross-fold lift.
def bend(U, L, V, h=h0):
    if h == 0:
        return np.stack([-V, L, U], axis=-1)
    co, s = np.cos(h), np.sin(h)
    n = np.arctan2(s, m)
    sn, cn = np.sin(n), np.cos(n)
    g, k = sn * c, co * cn
    d = np.arctan2(g, k)
    jz = co / c
    jd = np.sqrt(1 - jz * jz)
    corr = R * (np.sin(d) - d * np.cos(d))
    bot = jd * h / (np.sin(h) - h * np.cos(h))
    sign = np.where(L < 0, -1, 1)
    start = (sign + 1) * 0.5
    span = sign * 6 - start
    t = np.clip((L - start) / span, 0, 1)
    w = t * t * (3 - 2 * t)
    wl = 6 * t * (1 - t) / span
    C = w * (sign + offset) * corr
    Cl = wl * (sign + offset) * corr
    W = 4.62 - bot * C
    Wl = -bot * Cl
    # Reduce the crown at the neck without disturbing distant tangents.
    u0 = np.clip((L + 1.2) / 2.9, -1, 1)
    amplitude = 0.77 / (1 - ((1.2 - 0.3) / 2.9) ** 2) ** 2
    C = C - amplitude * corr * (1 - u0 * u0) ** 2
    Cl = Cl + 4 * amplitude * corr * u0 * (1 - u0 * u0) / 2.9
    u = abs(U)
    r = W / h
    a = np.minimum(u / r, h)
    tail = np.maximum(u - W, 0)
    xu = np.sin(a)
    zu = np.cos(a)
    x = r * (1 - zu) + s * tail
    b = (L - m * x / s) / c
    phi = np.clip(b / R, -d, d)
    extra = b - R * phi
    sp, cp = np.sin(phi), np.cos(phi)
    E = R * (g * d + k - cp) + extra * sp
    F = R * sp + extra * cp - k * b + offset * corr
    v = np.minimum(1, u / W) * h0
    q = np.clip((L - 0.25) / (3.3 - 0.25), 0, 1)
    mult = factor + (1 - factor) * q**2 * (3 - 2 * q)
    dl = (1 - factor) * 6 * q * (1 - q) / (3.3 - 0.25)
    H = np.sin(v) * mult
    z = r * xu + co * tail - jd * H * (F - C)
    y = cn * L + sn * x + jz * F
    Hu = mult * np.cos(v) * h0 / W
    Hl = -Hu * u * Wl / W + dl * np.sin(v)
    rl = Wl / h
    xl = rl * (1 - zu - a * xu)
    zl = rl * (xu - a * zu)
    bu = -m * xu / (c * s)
    bl = (1 - m * xl / s) / c
    Fu = bu * (cp - k)
    Fl = bl * (cp - k)
    Eu = bu * sp
    Yu = sn * xu + jz * Fu
    Zu = zu - jd * (Hu * (F - C) + H * Fu)
    El = bl * sp
    Yl = cn + sn * xl + jz * Fl
    Zl = zl - jd * (Hl * (F - C) + H * (Fl - Cl))
    ne = Yu * Zl - Zu * Yl
    ny = Zu * El - Eu * Zl
    nz = Eu * Yl - Yu * El
    weight = V / np.sqrt(ne**2 + ny**2 + nz**2)
    ex = E + weight * ne
    ey = y + weight * ny
    return np.stack(
        [ex * cn + ey * sn, ey * cn - ex * sn, np.sign(U) * (z + weight * nz)], axis=-1
    )


def wall(u, x):
    return (X0 - x) * np.tan(np.pi / 16) + 0.2027008607913683 / np.cos(np.pi / 16)


# Tensor cubic splines, odd in u for the first field, even for the second.
def basis(u, x, dim, res):
    def spline(t):
        v = t / res
        i = np.floor(v).astype(int)
        a = v - i
        b = 1 - a
        return (
            i[:, None] + [-1, 0, 1, 2],
            np.stack([b**3, 3 * a**3 - 6 * a**2 + 4, 3 * b**3 - 6 * b**2 + 4, a**3], 1)
            / 6,
        )

    i, r = spline(u)
    j, t = spline(x)
    m = dim + 1
    w = 2 * dim + 1
    ix = abs(i)[:, :, None] * w + (j[:, None, :] + dim)

    vals = r[:, :, None] * t[:, None, :]
    mask = (abs(i)[:, :, None] <= dim) & (abs(j)[:, None, :] <= dim)
    row, _, _ = np.nonzero(mask)

    def mat(a):
        return sp.csr_matrix((a[mask], (row, ix[mask])), shape=(len(u), m * w))

    return mat(vals * np.sign(i)[:, :, None]), mat(vals)


def dot(a, b):
    return (a * b).sum(-1)


def pts(u, along):
    return np.array(u).reshape(-1), np.array(along).reshape(-1)


def sample(ds):
    a, b = np.mgrid[0:8:ds, -11:11.1:ds]
    take = a <= wall(a, b) + ds * 0.4
    r = take.ravel()
    i = np.where(r)[0]
    u, along = pts(a[take], b[take])
    base = np.cumsum(r) - 1
    left = []
    right = []
    for d in [1, b.shape[1], b.shape[1] + 1, b.shape[1] - 1]:
        ix = i[i + d < len(r)]
        ok = ix[r[ix + d] & ((ix + d) % b.shape[1] > 0) & (ix % b.shape[1] != 0)]
        left.extend(base[ok])
        right.extend(base[ok + d])
    return u, along, np.array(left), np.array(right)


def dm(u, along, depth, h):
    step = 1e-5

    def f(a, b):
        return bend(a, b, depth, h)

    return (
        f(u, along),
        (f(u + step, along) - f(u - step, along)) / (2 * step),
        (f(u, along + step) - f(u, along - step)) / (2 * step),
    )


# One normal matrix and gradient for the current chord residuals.
def terms(X, h, A, B, u, along, v, a, b, weight, extra):
    n = A.shape[1]
    y, du, dl = dm(u + A @ X[:n], along + B @ X[n:], v, h)
    chord = y[b] - y[a]
    L = np.sqrt(dot(chord, chord))
    rest = np.hypot(u[b] - u[a], along[b] - along[a])
    e = L / rest - 1
    vec = chord / np.maximum(1e-10, L * rest)[:, None]

    def grad(t, F):
        return F[b].multiply(dot(vec, t[b])[:, None]) - F[a].multiply(
            dot(vec, t[a])[:, None]
        )

    J = sp.hstack([grad(du, A), grad(dl, B)], format="csr")
    wt = weight * (1 + extra * e**2)
    return J.T @ J.multiply(wt[:, None]), J.T @ (wt * e)


def fit(h):
    dim, res, ds = 16, 0.6, 0.16
    stop, span = 0.11, 1.85
    reg, pull, rim, lip = 0.004, 0.004, 1, 1.85
    mix, ad, ab = 0.04, 80, 0.35
    exp, low, steps = 45, 180, 12
    u, along, a, b = sample(ds)

    def spread(u, along):
        t = np.clip((wall(u, along) - abs(u) - stop) / span, 0, 1)
        z = t**2 * (3 - 2 * t)
        return [f.multiply(z[:, None]).tocsr() for f in basis(u, along, dim, res)]

    A, B = spread(u, along)
    n = A.shape[1]
    d = wall(u, along) - u
    # Limit drift near both arms at the material registration window.
    w = (
        pull
        + rim * np.exp(-((d - 0.38) ** 2 / 0.08 + (along - 0.9) ** 2 / 0.5))
        + lip * np.exp(-((u - 1.1) ** 2 / 0.55 + (along - 2.1) ** 2 / 0.4))
    )
    K = (
        sp.block_diag(
            [f.T @ f.multiply((w if f is B else w * 0.05)[:, None]) for f in (A, B)]
        )
        + sp.eye(2 * n) * reg
    )
    # Short transverse fibres over two strips around the long and short gauges.
    G1, L1 = pts(*np.mgrid[0.1:4.21:0.12, -1.08:1.34:0.115])
    A3, B3 = spread(np.r_[G1, G1 - 0.1], np.tile(L1, 2))
    a3 = np.arange(len(G1))
    b3 = a3 + len(G1)
    wt3 = ad * (
        np.exp(-((np.maximum(0, G1 - 4.0) / 0.16) ** 2 + ((L1 + 0.31) / ab) ** 2))
        + np.exp(
            -(
                (np.maximum(0, abs(G1 - 2.45) - 0.56) / 0.16) ** 2
                + ((L1 - 0.58) / ab) ** 2
            )
        )
    )
    X = np.zeros(2 * n)
    for i in range(steps):
        H = K.copy()
        g = K @ X
        for v, wt in [(0, 1), (-0.168, mix)]:
            M, D = terms(
                X, h, A, B, u, along, np.full(len(u), v), a, b, wt, exp * min(i / 4, 1)
            )
            H += M
            g += D
        U = np.r_[G1, G1 - 0.1]
        M, D = terms(
            X,
            h,
            A3,
            B3,
            U,
            np.tile(L1, 2),
            np.zeros_like(U),
            a3,
            b3,
            wt3,
            low * min(i / 5, 1),
        )
        H += M
        g += D
        X -= 0.78 * spsolve(H.tocsc(), g)

    return X.reshape(2, dim + 1, dim * 2 + 1)


if __name__ == "__main__":
    frames = [fit(h0 * i / 60) for i in range(5, 61, 5)]
    data = np.stack([np.zeros_like(frames[0]), *frames])
    quantized = np.round(data * 2**22)
    if not np.all(np.abs(quantized) < 2**31):
        raise ValueError("nonfinite or unencodable coefficient")
    blob = quantized.astype("<i4").tobytes()
    print(hashlib.sha256(blob).hexdigest())
    path = Path("public/physics/reform.bin")
    if sys.argv[1:] == ["--write"]:
        path.write_bytes(blob)
    elif path.read_bytes() != blob:
        raise ValueError("coefficients changed")
