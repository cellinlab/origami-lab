"""Fit an invertible slip trial to the step-17 midsurface metrics.

Run plyTargets.ts first. Inputs and outputs are little-endian.
This minimizes a geometric penalty, it does not solve force balance.
"""

import hashlib
import json
import sys
from pathlib import Path

import numpy as np
from scipy import sparse as sp
from scipy.sparse.linalg import splu

root = Path(".work/sequence/ply")


def basis(x, y, pitch):
    # Tie all reflected coefficients. Suppress full supports near the circular cuts.
    lo = int(np.ceil(3 / pitch) + 2)
    hi = int(np.floor(63 / pitch) - 2)

    def w(t):
        v = t / pitch
        i = np.floor(v).astype(int)
        u = v - i
        b = 1 - u
        return (
            i[:, None] + np.arange(-1, 3),
            np.stack([b**3, 3 * u**3 - 6 * u**2 + 4, 3 * b**3 - 6 * b * b + 4, u**3], 1)
            / 6,
            np.stack([-b * b, 3 * u * u - 4 * u, 4 * b - 3 * b * b, u * u], 1)
            / (2 * pitch),
        )

    i, a, da = w(x)
    j, b, db = w(y)
    ix = i[:, :, None]
    jy = j[:, None, :]
    u = np.maximum(abs(ix), abs(jy))
    v = np.minimum(abs(ix), abs(jy))
    ok = (u >= lo) & (u <= hi) & (np.hypot(u + 2, v + 2) * pitch < 62.8)
    rr = np.nonzero(ok)[0]
    C = lo * (lo - 1)
    n = hi * (hi + 1) - C

    def mat(axis):
        big = (abs(ix) < abs(jy)) == axis
        c = (
            u * (u - 1)
            + np.where(big, np.maximum(0, 2 * v - 1), np.minimum(2 * v, 2 * u - 1))
            - C
        )
        s = np.sign(np.where(axis, jy, ix))

        def M(aa, bb):
            vals = (s * aa[:, :, None] * bb[:, None, :])[ok]
            return sp.csr_matrix((vals, (rr, c[ok])), shape=(len(x), n))

        return M(a, b), M(da, b), M(a, db)

    return *mat(0), *mat(1)


def adaptive(ds, k):
    return np.fromfile(root / f"adaptive{ds}_{k}.dat", "<f8").reshape(-1, 7).T


def build(
    ds=0.2,
    pitch=0.34,
    reg=0.000004,
    guide=50,
    rays=14,
    margin=0.4,
    alpha=35,
    beta=18000,
    bias=6,
    wide=False,
):
    x, y, Q = adaptive(ds, 60)[:3]
    _, A, B, _, C, D = basis(x, y, pitch)
    n = A.shape[1]
    H = (B + C) * 0.5
    halo = 0
    for x0, y0, y1 in [(21, 0, 4), (20.1, 1.9, 2.9), (15, 3.6, 4.6)]:
        d = ((x - x0) ** 2 + np.maximum(y - y1, np.maximum(y0 - y, 0)) ** 2) / margin**2
        halo = halo + np.exp(-d)
    W = guide * halo
    R = sp.eye(n) * reg / ds**2
    # For the wider packet constrain the two actual sector boundaries.
    # Each signed distance is affine in the inverse displacement.
    if wide:
        pad, prec = 0.012, 0.08
        data = np.unique(np.array(json.loads((root / "near.json").read_text())), axis=0)
        x, y, j = data.T
        F, *_, G, _, _ = basis(x, y, pitch)
        t1, t2 = j * np.pi / 16, (j + 1) * np.pi / 16
        K = sp.vstack(
            [
                F.multiply(np.sin(t1)[:, None]) - G.multiply(np.cos(t1)[:, None]),
                G.multiply(np.cos(t2)[:, None]) - F.multiply(np.sin(t2)[:, None]),
            ]
        ).tocsr()
        limit = (
            np.r_[y * np.cos(t1) - x * np.sin(t1), x * np.sin(t2) - y * np.cos(t2)]
            - pad
        )
        keep = limit < 0.5
        K = K[keep]
        KT = K.T
        limit = limit[keep]
        extra = K.T @ K
        Aineq = K
    elif rays:
        data = np.array(json.loads((root / "near.json").read_text()))
        p, q, margin0 = data.T
        F, *_, G, _, _ = basis(p, q, pitch)
        K = F.multiply((q / np.hypot(p, q))[:, None]) - G.multiply(
            (p / np.hypot(p, q))[:, None]
        )
        R += K.T @ K.multiply(np.where(margin0 < 0.05, rays, 1.0)[:, None])
    K = (
        A.T @ A.multiply(Q[:, None])
        + D.T @ D.multiply(Q[:, None])
        + 2 * H.T @ H.multiply(Q[:, None])
    )
    M = splu(
        (
            K + (prec * extra if wide else 0) + D.T @ D.multiply((W * Q)[:, None]) + R
        ).tocsc(),
        permc_spec="MMD_AT_PLUS_A",
    )

    R = R.tocsr()
    AT, BT, CT, DT = (v.multiply(Q[:, None]).T.tocsr() for v in (A, B, C, D))

    def solve(k, iterations=250):
        aa, ab, bb = adaptive(ds, k)[-3:]

        def energy(w):
            a, b, c, d = 1 + A @ w, B @ w, C @ w, 1 + D @ w
            det = a * d - b * c
            if np.min(det) < 0.2:
                return np.inf, None
            ia, ib, ic, id = d / det, -b / det, -c / det, a / det
            # Pull back the midsurface metric by the inverse label Jacobian.
            L = aa * ia + ab * ic
            T = ab * ia + bb * ic
            f = L * ia + T * ic
            g = L * ib + T * id
            h = aa * ib**2 + 2 * ab * ib * id + bb * id**2
            gap = np.hypot(f - h, 2 * g)
            u = np.sqrt((f + h - gap) * 0.5)
            v = np.sqrt((f + h + gap) * 0.5)

            def loss(s):
                e = s - 1
                q = e * e
                a = np.maximum(e - 0.012, 0)
                return 0.5 * bias * a * a + q * (
                    0.5 + q * (alpha / 4 + q * beta / 6)
                ), bias * a * s + (e * s) * (1 + q * (alpha + beta * q))

            left, p = loss(u)
            right, t = loss(v)
            Y = R @ w
            z = np.sqrt(h)
            value = (left + right + 0.5 * W * (z - 1) ** 2) @ Q + 0.5 * w @ Y
            # Differentiate both principal stretches via spectral projectors.
            mid = 0.5 * (p + t)
            diff = (t - p) / np.maximum(gap, 1e-12)
            y = 0.5 * (f - h) * diff
            a0 = mid + y
            b0 = g * diff
            c0 = mid - y
            m = W * (z - 1) / z
            b1 = b0 + m * g
            c1 = c0 + m * h
            der = Y - (
                AT @ (a0 * ia + b1 * ib)
                + BT @ (a0 * ic + b1 * id)
                + CT @ (b0 * ia + c1 * ib)
                + DT @ (b0 * ic + c1 * id)
            )
            if wide:
                violation = np.maximum(Aineq @ w - limit - pad * (1 - k / 60), 0)
                value += 0.5 * rays * (violation @ violation)
                der += rays * (KT @ violation)
            return value, der

        w = np.zeros(n)
        # The guide contributes a non-symmetric term before multiplication
        # by the inverse Jacobian. Check at a non-identity Jacobian.
        rng = np.random.default_rng(k)
        probe = rng.normal(0, 0.002, n)
        _, slope = energy(probe)
        for _ in range(3):
            delta = rng.normal(0, 1, n)
            plus, minus = (energy(probe + eps * delta)[0] for eps in (1e-7, -1e-7))
            np.testing.assert_allclose(
                (plus - minus) / 2e-7, slope @ delta, atol=1e-5, rtol=1e-6
            )
        prev = []
        fx, g = energy(w)
        # Limited-memory BFGS with a factored linear membrane preconditioner.
        for _ in range(iterations):
            q = g.copy()
            co = []
            for s, y, r in reversed(prev):
                f = s @ q * r
                co.append(f)
                q -= y * f
            p = M.solve(q)
            for (s, y, r), t in zip(prev, reversed(co)):
                p += s * (t - r * (y @ p))
            length = 1
            for j in range(25):
                v = w - length * p
                fv, b = energy(v)
                if fv <= fx - 1e-4 * length * (g @ p):
                    break
                length *= 0.5
            else:
                if wide and np.linalg.norm(g) < 1e-4:
                    break
                raise ArithmeticError("line search failed")
            s = v - w
            y = b - g
            if s @ y > 1e-14:
                prev = (prev + [(s, y, 1 / (s @ y))])[-10:]
            w, fx, g = v, fv, b
            if np.linalg.norm(g) < 1e-5:
                break
        print("energy", k, fx, "residual", np.linalg.norm(g), flush=True)
        return w

    return solve


def space_step(k):
    global root
    root = Path(".work/sequence/space")
    solve = build(guide=5, rays=2400, alpha=20, beta=4000, bias=420, wide=True)
    return solve(k, 450)


if __name__ == "__main__":
    wide = "--space" in sys.argv
    carrier = "--carrier" in sys.argv
    if carrier:
        root = Path(".work/sequence/carrier")
    data = bytearray()
    if wide:
        from concurrent.futures import ProcessPoolExecutor

        with ProcessPoolExecutor(max_workers=6) as pool:
            values = list(pool.map(space_step, range(5, 61, 5)))
    else:
        solve = (
            build(guide=120, rays=65, alpha=20, beta=4000, bias=60)
            if carrier
            else build()
        )
        values = [solve(k, 410) if carrier else solve(k) for k in range(5, 61, 5)]
    for x in values:
        w = np.round(x * 2**15).astype("<i2")
        if not np.max(abs(x - w / 2**15)) <= 2**-16:
            raise ArithmeticError("quantization")
        data.extend(w.tobytes())
    path = Path("public/physics") / (
        "spaceSlip.bin" if wide else "carrierSlip.bin" if carrier else "interply.bin"
    )
    print(hashlib.sha256(data).hexdigest())
    if "--write" in sys.argv:
        path.write_bytes(data)
    elif data != path.read_bytes():
        raise SystemExit("interply coefficients differ")
