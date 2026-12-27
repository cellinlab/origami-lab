"""Local immersion of the carrier and its offset family over smooth time.

This does not bound the old return directors, the relabelled solid or
nonlocal collisions. The skin mesh is checked separately by two CCD runs.
"""

from pathlib import Path

import numpy as np

B = np.array([[1, 4, 1, 0], [0, 4, 2, 0], [0, 2, 4, 0], [0, 1, 4, 1]]) / 6
H = np.array([[8, 0, 0, 0], [4, 4, 0, 0], [2, 4, 2, 0], [1, 3, 3, 1]]) / 8


def time_matrix(i):
    # Derivatives of the four Lagrange polynomials at both interval ends.
    k = i - min(max(i - 1, 0), 9)
    rows = []
    for j in range(4):
        p = np.poly1d([1.0])
        for r in range(4):
            if r != j:
                p *= np.poly1d([1, -r]) / (j - r)
        dp = p.deriv()
        rows.append([p(k), p(k) + dp(k) / 3, p(k + 1) - dp(k + 1) / 3, p(k + 1)])
    return i - k, np.array(rows).T


def apply(c, q, j):
    return np.moveaxis(np.tensordot(c, q, axes=(1, j)), 0, j)


def radius(p):
    return np.sqrt(np.max(np.sum(p * p, axis=-1), axis=(1, 2, 3)))


def check(q, depth=0, offset=0.163):
    # Work in local unit-cell coordinates. Uniform subdivisions affect
    # both squared tangent lengths and second derivatives by the same factor.
    u, l = 3 * np.diff(q, axis=1), 3 * np.diff(q, axis=2)
    a = u.mean((1, 2, 3), keepdims=True)
    b = l.mean((1, 2, 3), keepdims=True)
    e = np.hypot(radius(u - a), radius(l - b))
    J = np.stack([a[:, 0, 0, 0], b[:, 0, 0, 0]], 1)
    lo = np.linalg.svd(J, compute_uv=False)[:, 1] - e
    uu = radius(2 * np.diff(u, axis=1))
    ul = radius(3 * np.diff(u, axis=2))
    ll = radius(2 * np.diff(l, axis=2))
    # ||II||_2 <= ||Hessian||_F. The shape operator's eigenvalues
    # are bounded by the quotient with the least metric eigenvalue.
    num = offset * np.sqrt(uu * uu + 2 * ul * ul + ll * ll)
    ok = (lo > 1e-6) & (num < 0.99 * lo**2)
    upper = np.max(num[ok] / lo[ok] ** 2, initial=0.0)
    count = int(ok.sum())
    if ok.all():
        return count, depth, upper
    if depth >= 5:
        raise ValueError(("unresolved offset cells", len(ok) - count))
    data = q[~ok]
    deepest = depth
    # Split in space and time by de Casteljau at one half.
    for chunk in np.array_split(data, 1 + len(data) // 400):
        for j in [1, 2, 3]:
            chunk = np.concatenate([apply(H, chunk, j), apply(H[::-1, ::-1], chunk, j)])
        n, level, r = check(chunk, depth + 1, offset)
        count += n
        deepest = max(deepest, level)
        upper = max(upper, r)
    return count, deepest, upper


def run(wide=False, balance=False):
    nets = np.empty((13, 29, 129, 3))
    nets[1:] = (
        np.fromfile(
            Path("public/physics")
            / ("balance.bin" if balance else "space.bin" if wide else "carrier.bin"),
            "<i4",
        ).reshape(12, 29, 129, 3)
        / 2**21
    )
    nets[0, :, :, 0] = 0.126 * (0.94 if wide else 1)
    nets[0, :, :, 1] = (np.arange(129) - 88) * 0.5
    nets[0, :, :, 2] = np.arange(29)[:, None] * 0.5
    if np.any(nets[:, 0, :, 2]):
        raise ValueError("asymmetric spine")
    x, y = np.mgrid[0:27, -86:38] if wide else np.mgrid[0:26, -85:37]
    take = x * 0.5 <= (20.682873349706515 - y * 0.5) * np.tan(np.pi / 16) + (
        0.68 if wide else 0.47
    )
    x = x[take]
    y = y[take]
    iu = x[:, None, None] + np.arange(-1, 3)[None, :, None]
    il = 88 + y[:, None, None] + np.arange(-1, 3)[None, None, :]
    for k in range(12):
        i, T = time_matrix(k)
        v = apply(T, nets[i : i + 4], 0)
        q = np.moveaxis(v[:, abs(iu), il], 0, 3)
        q[..., 2] *= np.sign(iu)[..., None]
        q = apply(B, apply(B, q, 1), 2)
        print(k, len(x), *check(q, offset=0.217 if wide else 0.163), flush=True)


if __name__ == "__main__":
    import sys

    run("--space" in sys.argv or "--balance" in sys.argv, "--balance" in sys.argv)
