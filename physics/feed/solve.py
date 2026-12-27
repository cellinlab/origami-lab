"""Propose a slip field. The separate analytic check must still pass."""

from pathlib import Path

import numpy as np
from chart import HALF, atlas, clamps, curvature, operators, surf, u
from cvxopt import cholmod, matrix, spmatrix
from scipy import sparse as sp


def traces(x, tri):
    """Penalize motion across the two sector boundaries limiting common overlap.
    In each half, evaluate displacement at every crossed mesh edge.
    """
    a, b = np.unique(
        np.sort(tri[:, [[0, 1], [1, 2], [2, 0]]].reshape(-1, 2), axis=1), axis=0
    ).T
    pieces = []
    radii = []
    for j in [-2, -1, 1, 2]:
        v = np.sign(j) * np.array([-np.sin(j * u), np.cos(j * u)])
        w = x @ v
        m = (w[a] * w[b] <= 0) & (abs(w[a] - w[b]) > 1e-10)
        i, k = a[m], b[m]
        f = w[i] / (w[i] - w[k])
        r = np.linalg.norm(x[i] * (1 - f[:, None]) + x[k] * f[:, None], axis=1)
        cols = np.stack([i, k, i + len(x), k + len(x)], 1)
        M = np.stack([(1 - f) * v[0], f * v[0], (1 - f) * v[1], f * v[1]], 1)
        pieces.append(
            sp.csr_matrix(
                (M.ravel(), cols.ravel(), np.arange(len(i) + 1) * 4),
                shape=(len(i), 2 * len(x)),
            )
        )
        radii.append(r)
    r = np.concatenate(radii)
    return sp.vstack(pieces)[(r > 4.9) & (r < 15.1)]


def solve(M, b):
    H = sp.tril(M, format="coo")
    c = matrix(b)
    cholmod.linsolve(spmatrix(H.data, H.row, H.col, M.shape), c)
    return np.array(c).ravel()


def linear():
    """IRLS seed for the inverse material displacement."""
    x, tri, ix = atlas()
    X = x[tri].mean(1)
    z, b, g, _ = surf(X)
    area, U, V = operators(x, tri)
    E = sp.vstack(
        [sp.hstack([U, U * 0]), sp.hstack([U * 0, V]), sp.hstack([V, U]) / np.sqrt(2)]
    ).tocsr()
    a = z * curvature(b)
    h = a[None] * np.stack([g[:, 0] ** 2, g[:, 1] ** 2, np.sqrt(2) * g[:, 0] * g[:, 1]])
    base = np.tile(area, 3)
    vals = np.ones_like(base)
    edge = ix[:, [0, -1]].ravel()
    C = sp.csr_matrix(
        (
            np.column_stack([np.sign(x[edge, 1]), -np.ones(len(edge))]).ravel(),
            np.column_stack([edge, edge + len(x)]).ravel(),
            np.arange(len(edge) + 1) * 2,
        ),
        shape=(len(edge), 2 * len(x)),
    )
    T = traces(x, tri)
    M = (T.T @ T) * 5 + C.T @ C * 1e4 + sp.eye(len(x) * 2) * 0.0000001
    mask = np.zeros(len(x))
    mask[ix[[0, -1]].ravel()] = 1
    M += sp.diags(np.tile(mask, 2) * 1e4)
    A = E.T
    b = h.ravel()
    for _ in range(14):
        weights = base * vals
        AA = A.multiply(weights)
        w = solve(AA @ E + M, AA @ b)
        d = w.reshape(2, -1).T
        xx = (E @ w - b).reshape(3, -1)
        y = 0.5 * np.abs(xx[0] + xx[1]) + np.hypot(
            0.5 * (xx[0] - xx[1]), xx[2] / np.sqrt(2)
        )
        vals = np.clip(vals**0.65 * np.tile(y / 0.015, 3) ** 1.1, 0.05, 120.0)
    return x, tri, ix, d, T


def extrema(x, tri):
    m = len(tri)
    _area, U, V = operators(x, tri)
    Z, b, G, _ = surf(x)
    fold = surf(x[tri].mean(1))[3]
    t = np.arange(m)
    tri0 = tri[fold == 0]
    ids = np.r_[t.repeat(3), t[fold == 0].repeat(3)]
    z = Z[tri].ravel()
    z = np.r_[z + np.repeat(fold == 0, 3) * HALF, Z[tri0].ravel() - HALF]
    jj = np.r_[tri.ravel(), tri0.ravel()]
    g = G[jj]
    b = b[jj]
    k = curvature(b)
    h = (1 - z * k) ** 2 - 1
    Gram = np.eye(2) + h[:, None, None] * (g[:, :, None] * g[:, None, :])
    return Gram, ids, fold, U, V


def relax():
    """Re-linearize violated principal stretches, including both flat skins."""
    lim = 0.019
    x, tri, ix, d, T = linear()
    Gram, ids, fold, U, V = extrema(x, tri)
    E = sp.vstack(
        [sp.hstack([U, U * 0]), sp.hstack([U * 0, V]), sp.hstack([V, U]) / np.sqrt(2)]
    ).tocsr()
    edge = ix[:, [0, -1]].ravel()
    C = sp.csr_matrix(
        (
            np.column_stack([np.sign(x[edge, 1]), -np.ones(len(edge))]).ravel(),
            np.column_stack([edge, edge + len(x)]).ravel(),
            np.arange(len(edge) + 1) * 2,
        ),
        shape=(len(edge), 2 * len(x)),
    )
    mask = clamps(ix)
    M = (
        C.T @ C * 1.0e6
        + sp.diags(np.tile(mask, 2) * 1.0e6)
        + sp.eye(len(x) * 2) * 0.000001
    )
    reg = E.T @ E
    # Encourage 3 micrometres of clearance at full turn. This is a
    # fitting target, not the independently checked overlap margin.
    T = T * 1.5

    def pen(d):
        return np.minimum(T @ d.T.ravel() - 0.0045, 0)

    e = np.where(fold[ids] == 0, lim, lim - 0.00025)
    I = np.eye(2)[None]

    def grad(q):
        return np.stack([U @ q, V @ q], 2)

    def cost(DD, build=False):
        F = I - DD
        G = (F.transpose(0, 2, 1) @ F)[ids]
        cost = 0.0
        size = 0
        peak = 0
        for s in [1, -1]:
            tol = (1 + s * e) ** 2
            R = (Gram - tol[:, None, None] * G) * s * 0.5
            a = R[:, 0, 0]
            b = R[:, 1, 1]
            c = R[:, 0, 1]
            v = (a + b) * 0.5 + np.hypot((a - b) * 0.5, c)
            idx = np.where(v > 0)[0]
            peak = max(peak, v.max())
            size += len(idx)
            cost += v[idx] @ v[idx]
            if not build:
                continue
            r = R[idx]
            angle = 0.5 * np.arctan2(2 * r[:, 0, 1], r[:, 0, 0] - r[:, 1, 1])
            j = ids[idx]
            z = np.stack([np.cos(angle), np.sin(angle)], -1)
            y = np.einsum("kij,kj->ki", F[j], z) * (s * tol[idx])[:, None]
            D = U[j].multiply(z[:, 0, None]) + V[j].multiply(z[:, 1, None])
            A = sp.hstack([D.multiply(w[:, None]) for w in y.T], format="csr")
            if s == 1:
                M = A.T @ A
                g = A.T @ v[idx]
            else:
                M = M + A.T @ A
                g += A.T @ v[idx]
        if build:
            return M, g, cost, size, peak
        return cost

    for j in range(84):
        DD = grad(d)
        L, g, f0, active, _peak = cost(DD, True)
        v = pen(d)
        sub = T[v < 0]
        L = L + sub.T @ sub
        g += T.T @ v
        f0 += v @ v
        if not active and not np.any(v):
            break
        w = d.T.ravel()
        damp = max(0.00005, 0.04 * 0.55**j)
        delta = solve(L + M + reg * damp, -g - M @ w).reshape(2, -1).T
        fac = 1
        dgrad = grad(delta)
        for k in range(8):
            v = pen(d + fac * delta)
            if cost(DD + fac * dgrad) + v @ v <= f0:
                break
            fac *= 0.5
        d += fac * delta
    d[mask] = 0
    d[edge, 0] = np.sign(x[edge, 1]) * d[edge, 1]
    return d


if __name__ == "__main__":
    path = Path(".work/feed")
    path.mkdir(exist_ok=True, parents=True)
    np.rint(relax() * 2**24).astype("<i4").tofile(path / "feed.bin")
