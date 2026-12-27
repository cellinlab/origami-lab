"""Check the handoff, surface orientation during CCD and the rejected visual mesh."""

from pathlib import Path

import ipctk as ipc
import numpy as np


def load(name):
    data = Path(f".work/sequence/{name}.grid").read_bytes()
    n, m, c = map(int, np.frombuffer(data, "<u4", 3))
    faces = np.frombuffer(data, "<u4", 3 * m, 12).reshape(-1, 3).astype(np.int32)
    points = np.frombuffer(data, "<f4", offset=12 + 12 * m).reshape(c + 1, n, 3)
    if not np.isfinite(points).all():
        raise ValueError("nonfinite coordinates")
    return faces, points


def control():
    faces, P = load("coarse")
    sides = faces[:, [[0, 1], [1, 2], [2, 0]]].reshape(-1, 2)
    edges = np.unique(np.sort(sides, axis=1), axis=0)

    def pose(p):
        x = np.asfortranarray(p, dtype=float)
        x -= x.mean(axis=0)
        return x

    mesh = ipc.CollisionMesh(
        pose(P[0]), np.asfortranarray(edges), np.asfortranarray(faces)
    )
    hits = [i for i, x in enumerate(P) if ipc.has_intersections(mesh, pose(x))]
    print("coarse intersections", hits, flush=True)
    if not hits or 0 in hits or 24 not in hits:
        raise ValueError("negative control changed")


def unit(x):
    return x / np.linalg.norm(x, axis=1)[:, None]


def dot(x, y):
    return np.einsum("ij,ij->i", x, y)


def vertex_axes(faces, x, normal):
    axes = np.zeros_like(x, dtype=float)
    for ids in faces.T:
        for dim in range(3):
            axes[:, dim] += np.bincount(ids, weights=normal[:, dim], minlength=len(x))
    return unit(axes)


def winding(faces, x, axes):
    # Project the links at the first knot onto their local planes. The
    # one-turn winding persists while each triangle projects positively.
    angles = np.zeros(len(x))
    for i, ids in enumerate(faces.T):
        p = axes[ids]
        u = x[faces[:, (i + 1) % 3]] - x[ids]
        v = x[faces[:, (i + 2) % 3]] - x[ids]
        theta = np.arctan2(dot(p, np.cross(u, v)), dot(u, v) - dot(u, p) * dot(v, p))
        angles += np.bincount(ids, weights=theta, minlength=len(x))
    if not np.all(np.abs(angles - 2 * np.pi) < 1e-8):
        raise ValueError("vertex link does not wind once")


def positive_projection(faces, pole, normals):
    # A normal average is only an initial guess. At a skinny fan a
    # different direction may see all faces positively over the step.
    # Search using separating half-spaces. Accept only the final explicit
    # dot products with ALL three coefficients of ALL incident faces.
    failed = np.unique(
        np.concatenate(
            [ids[dot(pole[ids], n) <= 0] for ids in faces.T for n in normals]
        )
    )
    for i in failed:
        adjacent = (faces == i).any(axis=1)
        rays = np.vstack([n[adjacent] for n in normals])
        v = pole[i].copy()
        for _ in range(256):
            dots = rays @ v
            j = np.argmin(dots)
            if dots[j] >= 0.05 * np.linalg.norm(v):
                break
            v += rays[j]
        length = np.linalg.norm(v)
        if not length > 0:
            raise ValueError("no link direction")
        pole[i] = v / length
    return min(dot(pole[ids], n).min() for ids in faces.T for n in normals)


def orientation(name, faces, P, *, search=False):
    volumes = []
    worst = 1.0
    bound = 1.0
    previous = None
    for X in P:
        a, b, d = np.swapaxes(X.astype(float)[faces], 0, 1)
        e = b - a
        w = d - a
        normal = np.cross(e, w)
        volumes.append(np.sum(normal * a) / 6)
        if not np.all(np.linalg.norm(normal, axis=1) > 1e-12):
            raise ValueError("degenerate face")
        direction = unit(normal)
        axes = vertex_axes(faces, X, direction)
        if previous is None:
            winding(faces, X.astype(float), axes)
        else:
            previous_e, previous_w, old, previous_axes = previous
            # Normal of a triangle under linear vertex motion is quadratic.
            # Project its three Bernstein coefficients on the initial normal.
            mid = 0.5 * (np.cross(previous_e, w) + np.cross(e, previous_w))
            ratio = np.minimum((mid * old).sum(1), (normal * old).sum(1)) / (
                old * old
            ).sum(1)
            worst = min(worst, ratio.min())
            # Find ONE projection per vertex for the entire interval.
            # Strict positivity prevents neighboring triangles crossing
            # inside the star, including pairs skipped by ordinary CCD.
            pole = unit(previous_axes + axes)
            normals = [unit(old), unit(mid), direction]
            if search:
                local = positive_projection(faces, pole, normals)
            else:
                local = min(dot(pole[ids], n).min() for ids in faces.T for n in normals)
            if not local > 0:
                raise ValueError("nonpositive vertex link")
            bound = min(bound, float(local))
        previous = e, w, normal, axes
    print(
        name,
        "signed volume at knots",
        min(volumes),
        max(volumes),
        "least relative projection",
        worst,
        "least link cosine",
        bound,
    )
    if not (min(volumes) > 0 and worst > 0 and bound > 0):
        raise ValueError("nonpositive orientation")


if __name__ == "__main__":
    control()
    u, A = load("assemble")
    v, B = load("squeeze")
    if not np.array_equal(u, v) or A[-1].tobytes() != B[0].tobytes():
        raise ValueError("mesh discontinuity")
    orientation("assemble", u, A)
    orientation("squeeze", v, B)
