"""Refine the rolling crease mesh at the two crane checkpoints (mm)."""

from hashlib import sha256
from pathlib import Path

import numpy as np
from scipy.spatial import Delaunay


def verify(path, digest):
    if sha256(Path(path).read_bytes()).hexdigest() != digest:
        raise ValueError(f"Unexpected reference {path}. Run the rolling audit first.")


verify(
    ".work/rolling/guide.bin",
    "d34681b8656062e0c964b717868b388534c134d24c2a1b15342b15070a6af21e",
)
verify(
    "public/physics/rolling-071.bin",
    "09bbb59c6bc44de9257685efb8b9fede953a9db499c80d56efd43636c2834af7",
)
with open(".work/rolling/guide.bin", "rb") as f:
    n, m, z = np.fromfile(f, np.int32, 3)
    F = np.fromfile(f, np.int32, 3 * m).reshape(-1, 3)
    guide = np.fromfile(f, np.dtype([("t", "<f8"), ("x", "<f8", (n, 3))]))
raw = np.fromfile(
    "public/physics/rolling-071.bin",
    np.dtype([("x", "<f4", (n, 3)), ("u", "<f8", (n, 2))]),
)
X = raw["x"].astype(float)
U = raw["u"]
Time = guide["t"]


def norm(x):
    return np.linalg.norm(x, axis=-1)


def unit(x):
    return x / norm(x)[..., None]


def normals(x):
    a = x[F[:, 0]]
    b = x[F[:, 1]]
    c = x[F[:, 2]]
    return unit(np.cross(b - a, c - a))


E = {}
for i, f in enumerate(F):
    for k, a in enumerate(f):
        E.setdefault(tuple(sorted([a, f[(k + 1) % 3]])), []).append(i)
H = np.array([[*e, *fs] for e, fs in E.items() if len(fs) == 2])


def ang(x):
    N = normals(x)
    return np.rad2deg(np.arccos((N[H[:, 2]] * N[H[:, 3]]).sum(axis=-1).clip(-1, 1)))


def save(path, faces, coords):
    with open(path, "wb") as out:
        np.array([len(coords[0]), len(faces)], "<i4").tofile(out)
        np.asarray(faces, "<i4").tofile(out)
        np.asarray(coords, "<f8").tofile(out)


def load(path):
    with open(path, "rb") as f:
        n, m = np.fromfile(f, "<i4", 2)
        faces = np.fromfile(f, "<i4", m * 3).reshape(-1, 3)
        return faces, np.fromfile(f, "<f8").reshape(4, n, 3)


def grid(j, target):
    """Shared edge samples keep the patch triangulations conforming."""
    w = 0.185
    s = 2
    nring = 3
    u = U[j]
    x = X[j]
    hard = {
        tuple(a[:2])
        for a in H[
            np.stack([ang(x) for x in X[520::10]] + [ang(X[1156]), ang(X[725])]).max(0)
            > 55
        ]
    }
    centers = {i for edge in hard for i in edge}
    uv = list(u)
    xx = list(x)
    faces = []

    def add(a, b):
        uv.append(a)
        xx.append(b)
        return len(uv) - 1

    edges = {}
    for a, b in E:
        ll = norm(u[a] - u[b])
        lst = []
        for i, k in [(a, b), (b, a)]:
            if i not in centers:
                continue
            for r in range(1, nring + 1):
                pos = min(0.36 / r * nring * ll, 0.205) * r / ll
                lst.append(
                    add((1 - pos) * u[i] + pos * u[k], (1 - pos) * x[i] + pos * x[k])
                )
        edges[a, b] = lst
    for f in F:
        ids = list(f)
        pts = []
        a, b, c = u[f]
        r = abs(np.linalg.det([b - a, c - a])) / (
            norm(b - a) + norm(c - a) + norm(c - b)
        )
        for k, i in enumerate(f):
            q, z = f[(k + 1) % 3], f[(k + 2) % 3]
            ed = tuple(sorted([i, q]))
            ids += edges[ed]
            if ed not in hard:
                continue
            for a, b in [(i, q), (q, i)]:
                L = norm(u[a] - u[b])
                e = (u[b] - u[a]) / L
                v = u[z] - u[a]
                position = e @ v
                h = norm(v - e * position)
                slope = position / h
                for m in range(1, s + 1):
                    width = min(w, r * 0.56) * m / s
                    t = 0.205 * nring + 0.085 + max(0.0, width * slope)
                    t = min(
                        t,
                        (L + width * (slope - (L - position) / h)) * 0.5 * 0.85
                        + 0.15 * width * slope,
                    )
                    ab = (t - width * slope) / L
                    az = width / h
                    if min(ab, az, 1 - ab - az) <= 0:
                        continue
                    pts.append(
                        (
                            (1 - ab - az) * u[a] + ab * u[b] + az * u[z],
                            (1 - ab - az) * x[a] + ab * x[b] + az * x[z],
                        )
                    )
        for p, y in pts:
            if norm(p - np.array([uv[i] for i in ids])).min() > w / s * 0.52:
                ids.append(add(p, y))
        if len(ids) == 3:
            faces.append(ids)
            continue
        ps = np.array([uv[i] for i in ids])
        for t in Delaunay(ps - ps[0]).simplices:
            a, b, c = ps[t]
            area = np.linalg.det([b - a, c - a])
            if abs(area) < 1.0e-9:
                continue
            faces.append([ids[i] for i in t])
    save(target, faces, [np.c_[uv, np.zeros(len(uv))], xx, xx, np.zeros_like(xx)])


def refine(file, target, cut, lim, biased=False):
    """Split all triangles incident to a marked edge, retaining the sheet."""
    g, coords = load(file)
    u, seed, x, dirs = coords
    normals = unit(np.cross(x[g[:, 1]] - x[g[:, 0]], x[g[:, 2]] - x[g[:, 0]]))
    gau = np.einsum("ijk,ik->ij", dirs[g], normals) / 0.0355
    worst = np.ones(len(x)) * 1e6
    np.minimum.at(worst, g, gau)
    hot = (worst < cut) | (norm(dirs) > lim * 0.0355)

    z = list(np.stack([u, seed, x, dirs], axis=1))
    split = {}
    tri = []
    for i, j, k in g:
        for a, b in [(i, j), (j, k), (k, i)]:
            if (a, b) in split:
                continue
            if not (hot[a] or hot[b]):
                continue
            L = norm(u[a] - u[b])
            if L < (0.085 if biased else 0.095):
                continue
            t = min(0.5, 0.17 / L) if biased else 0.5
            if hot[a] and hot[b]:
                t = 0.5
            elif hot[b]:
                t = 1 - t
            split[a, b] = split[b, a] = len(z)
            z.append((1 - t) * z[a] + t * z[b])
    for i, j, k in g:
        mid = [split.get((a, b), -1) for a, b in [(i, j), (j, k), (k, i)]]
        if mid.count(-1) == 3:
            tri.append([i, j, k])
            continue
        if mid.count(-1) == 0:
            a, b, c = mid
            tri.extend([[i, a, c], [j, b, a], [k, c, b], [a, b, c]])
            continue
        while mid[0] < 0 or mid[2] >= 0:
            i, j, k = j, k, i
            mid = mid[1:] + mid[:1]
        a, b, _ = mid
        if b < 0:
            tri.extend([[i, a, k], [a, j, k]])
        else:
            tri.append([a, j, b])
            if norm(z[i][0] - z[b][0]) < norm(z[k][0] - z[a][0]):
                tri.extend([[i, a, b], [b, k, i]])
            else:
                tri.extend([[i, a, k], [k, a, b]])
    z = np.array(z)
    save(target, tri, z.transpose(1, 0, 2))


def handles(j, file, target):
    # The handle displacements are soft constraints, not achieved travel.
    g, (u, _, x, dirs) = load(file)
    goal = x.copy()
    goal[:n] += X[j - 1] - X[j]
    save(target, g, [u, goal, x, dirs])
