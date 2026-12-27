"""Verify the remesh, rounding sweep, coarse control and fitted shell."""

import sys
from pathlib import Path

import ipctk as ipc
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "sequence"))
from check import load, orientation


def collision_mesh(faces, x):
    sides = faces[:, [[0, 1], [1, 2], [2, 0]]].reshape(-1, 2)
    edges = np.unique(np.sort(sides, axis=1), axis=0)
    return ipc.CollisionMesh(
        np.asfortranarray(x, dtype=float),
        np.asfortranarray(edges),
        np.asfortranarray(faces),
    )


def subdivision(coarse, fine, parents, original):
    # Express every child face on one original material face using dyadic
    # barycentric weights. Check signed area fractions and orientation.
    n = len(original)
    exact = np.empty((n + len(parents), 3))
    exact[:n] = original
    bary = [{j: 1.0} for j in range(n)]
    for k, (i, j) in enumerate(parents, n):
        if i >= k or j >= k or i == j:
            raise ValueError("invalid midpoint")
        exact[k] = 0.5 * (exact[i] + exact[j])
        u, v = bary[i], bary[j]
        bary.append({a: 0.5 * (u.get(a, 0) + v.get(a, 0)) for a in u.keys() | v.keys()})
    support = {frozenset(row): k for k, row in enumerate(coarse)}
    indices = []
    for a, b, c in fine:
        key = bary[a].keys() | bary[b].keys() | bary[c].keys()
        indices.append(support[frozenset(key)])
    area = np.zeros(len(coarse))
    for idx, (i, j, k) in zip(indices, fine, strict=True):
        a, b, _ = coarse[idx]
        u, v, w = bary[i], bary[j], bary[k]
        det = (v.get(a, 0) - u.get(a, 0)) * (w.get(b, 0) - u.get(b, 0)) - (
            v.get(b, 0) - u.get(b, 0)
        ) * (w.get(a, 0) - u.get(a, 0))
        if det <= 0:
            raise ValueError("inverted child")
        area[idx] += det
    if not np.all(area == 1):
        raise ValueError("nonconforming area")
    return exact


def verify(rolling=False):
    coarse, C = load("spine-control" if rolling else "unrefined")
    name = "spine" if rolling else "tuck"
    faces, T = load(name)
    original, A = load("assemble")
    if (
        not np.array_equal(coarse, original)
        or A[144].tobytes() != C[0].tobytes()
        or C[0].tobytes() != T[0, : len(C[0])].tobytes()
        or C[-1].tobytes() != T[-1, : len(C[0])].tobytes()
    ):
        raise ValueError("original vertices changed")
    hit = ipc.has_intersections(
        collision_mesh(coarse, C[0]), np.asfortranarray(C[-1], dtype=float)
    )
    print("unrefined final intersection", hit, flush=True)
    file = "spine-parents.dat" if rolling else "parents.dat"
    parents = np.fromfile(Path(".work/sequence") / file, "<u4").reshape(-1, 2)
    exact = subdivision(coarse, faces, parents, C[0])
    if exact.astype("<f4").tobytes() != T[0].tobytes():
        raise ValueError("handoff changed")
    rounded = np.asfortranarray(T[0], dtype=float)
    print(
        "max remesh rounding (mm)",
        np.linalg.norm(rounded - exact, axis=1).max(),
        flush=True,
    )
    mesh = collision_mesh(faces, exact)
    if ipc.has_intersections(mesh, exact) or not ipc.is_step_collision_free(
        mesh, exact, rounded, 1e-6, narrow_phase_ccd=ipc.AdditiveCCD()
    ):
        raise ValueError("rounding sweep unresolved")
    orientation("rounding", faces, [exact, rounded])
    orientation(name, faces, T)
    if not hit:
        raise ValueError("missing coarse negative control")


if __name__ == "__main__":
    verify("--spine" in sys.argv)
