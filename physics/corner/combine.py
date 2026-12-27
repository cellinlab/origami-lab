"""Synchronize the two free crops and serialize replayable controls."""

import struct

import numpy as np
from optimize import J, checked, guide, initial, inside, route, sample
from scipy.interpolate import interp1d
from scipy.ndimage import gaussian_filter1d, maximum_filter1d
from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation


def enough(series):
    return checked(inside(*series))


def rounded(p):
    return np.rint(p * 2**22) / 2**22


def assemble(name):
    wing = name == "wing"
    goal = guide(wing)
    blocks = np.load(J / (name + ".npz"))
    path = [(6.0, initial(wing))]
    prev = 6.0
    for k, t in enumerate(route(wing)):
        if 303 <= k < 327:
            if k == 303:
                span = [
                    (16.4 - (tt - 16), qq)
                    for tt, qq in path
                    if 16.0 - 1e-12 <= tt < 16.1999999
                ][::-1]
                path.extend(span)
                prev = 16.4
            continue
        block = blocks[str(k)]
        start = path[-1][1]
        first = block[0]
        seq = [rounded(first)]
        if not enough([start, *seq]):
            a, b = goal(prev), goal(t)
            ma, mb = a.mean(0), b.mean(0)
            rot = Rotation.align_vectors(b - mb, a - ma)[0]
            end = rot.inv().apply(first - mb)
            for j in [2, 4, 8, 16, 32]:
                seq = []
                for s in np.arange(1, j + 1) / j:
                    rs = Rotation.from_rotvec(rot.as_rotvec() * s)
                    ps = (
                        rs.apply((start - ma) * (1 - s) + end * s)
                        + ma * (1 - s)
                        + mb * s
                    )
                    seq.append(rounded(ps))
                if enough([start, *seq]):
                    break
            else:
                raise ValueError(f"failed turn at {t}")
        seq += list(rounded(block[1:]))
        for m, q in enumerate(seq):
            path.append((prev + (t - prev) * (m + 1) / len(seq), q))
        prev = t
    T = np.array([t for t, q in path])
    k = (T == 6).sum()
    T[:k] = np.linspace(5.9, 6.0, k)
    return T, np.stack([q for t, q in path])


def pair(U, V):
    t, a = U
    v, b = V
    grid = np.unique(np.r_[t, v[v <= t[-1]]])
    P = np.stack([interp1d(t, a, axis=0)(grid), interp1d(v, b, axis=0)(grid)], axis=1)
    return grid, P


def proposal(P, angle):
    _, _, (S, *_) = sample(3)
    # bound in projected plane at mesh samples with a small allowance
    plane = np.array(
        [
            [np.cos(angle), 0, np.sin(angle)],
            [0, 1, 0],
            [-np.sin(angle), 0, np.cos(angle)],
        ]
    )
    req = []
    for A, B in P:
        W = S @ A @ plane
        N = S @ B @ plane
        u, v = cKDTree(W[:, :2]), cKDTree(N[:, :2])
        pairs = u.sparse_distance_matrix(v, 0.45, output_type="coo_matrix")
        req.append(np.max(N[pairs.col, 2] - W[pairs.row, 2], initial=-0.36) + 0.36)
    dist = np.array(req)
    return dist


def smooth(g):
    s = np.maximum(g + 0.08, gaussian_filter1d(maximum_filter1d(g, size=7), 2))
    s[:5] = np.maximum(g[:5] + 0.08, s[:5] * np.arange(5) * 0.2)
    s[0] = 0
    s[112:] = 0
    return s


def delta(angle, s):
    return s[:, None] * np.array([np.sin(angle), 0, np.cos(angle)])


def adjust(P, d):
    return P + np.array([0.5, -0.5])[None, :, None, None] * d[:, None, None, :]


def setback(W, N):
    """Share the necessary reduction in reach while either crop rests.

    The neck is stationary during wing settling and the wing must reach
    its original endpoint. Shift by whole encoding units so rounding
    cannot perturb internal strains during this rigid translation.
    """

    def ease(k, a, b):
        v = np.clip((k - a) / (b - a), 0, 1)
        return v * v * (3 - 2 * v)

    i = np.arange(len(W))
    j = np.arange(len(N))
    W[:, :, 1] -= (rounded(5.8 * ease(i, 110, 135) * (1 - ease(i, 145, 222))))[:, None]
    N[:, :, 1] += (rounded(6.6 * ease(j, 110, 135) * (1 - ease(j, 357, 390))))[:, None]


def save(tag, T, Q):
    p = np.rint(Q[1:] * 2**22).astype("<i4")
    h = struct.pack("<4I", 0x314E524F, 24, len(T), 2**22)
    (J / f"{tag}.bin").write_bytes(
        h + T.astype("<f8").tobytes() + Q[0].astype("<f8").tobytes() + p.tobytes()
    )


if __name__ == "__main__":
    T, N = assemble("neck")
    t, P = pair(assemble("wing"), (T, N))
    if len(t) != 144:
        raise ValueError("recheck join index and separation schedule")
    angle = 0.9
    s = smooth(proposal(P, angle))
    print("max offset per crop", s.max() / 2)
    R = adjust(P, delta(angle, s))
    W = np.concatenate([R[:, 0], np.load(J / "wing-end.npy")])
    U = np.r_[t, np.full(len(W) - len(t), 9.0)]
    N = np.concatenate([R[:, 1], N[T > 9], np.load(J / "neck-end.npy")])
    V = np.r_[t, T[T > 9], np.full(len(N) - len(t) - sum(T > 9), 17.0)]
    W[1:] = rounded(W[1:])
    N[1:] = rounded(N[1:])
    setback(W, N)
    save("wing", U, W)
    save("neck", V, N)
    print(
        "Inspect and verify these candidates independently before replacing public files."
    )
