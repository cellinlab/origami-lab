"""Second implementation of the solid surface, connectivity, and sweep."""

import sys
from pathlib import Path

import ipctk as ipc
import numpy as np


def surface(file):
    with open(file, "rb") as f:
        n, m = np.fromfile(f, "<i4", 2)
        tri = np.fromfile(f, "<i4", 3 * m).reshape(-1, 3)
        u, _, x, d = np.fromfile(f, "<f8").reshape(4, n, 3)
    # Recover the complete three-dimensional deformation, including shear.
    # This ordering groups tets by position within the prism.
    i, j, k = np.sort(tri, axis=1).T
    tets = np.vstack(
        [
            np.stack(t, axis=1)
            for t in ((i, j, k, k + n), (i, j, k + n, j + n), (i, j + n, k + n, i + n))
        ]
    )
    h = np.array([0.0, 0.0, 0.0355])
    ref = np.vstack([u + h, u - h])[tets]
    world = np.vstack([x + d, x - d])[tets]
    flat = ref[:, 1:] - ref[:, :1]
    matrix = np.linalg.solve(flat, world[:, 1:] - world[:, :1])
    if not np.all(np.linalg.det(matrix) > 0):
        raise ValueError("Inverted tetrahedron")
    volume = np.abs(np.linalg.det(flat) / 6)
    if abs(volume.sum() - 1597.5) > 1.0e-7:
        raise ValueError("Bad reference volume")
    stretch = np.linalg.svd(matrix, compute_uv=False)
    high = volume[(np.abs(stretch - 1) > 0.25).any(axis=1)].sum()
    print(
        file,
        "tet principal stretch range",
        stretch.min(),
        stretch.max(),
        "over 25% (reference mm³)",
        high,
    )
    edge_set = {
        (i, j) for i, j in np.vstack([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]])
    }
    rim = []
    for i, j in sorted(edge_set):
        if (j, i) not in edge_set:
            rim += (
                [[i, j + n, j], [i, i + n, j + n]]
                if i < j
                else [[i, i + n, j], [i + n, j + n, j]]
            )
    faces = np.vstack([tri, tri[:, ::-1] + n, rim])
    points = np.asfortranarray(np.vstack([x + d, x - d]))
    edges = faces[:, [[0, 1], [1, 2], [2, 0]]].reshape(-1, 2)
    undirected, counts = np.unique(np.sort(edges, axis=1), axis=0, return_counts=True)
    if not (
        np.all(counts == 2)
        and len(np.unique(edges, axis=0)) == len(edges)
        and 2 * n - len(undirected) + len(faces) == 2
    ):
        raise ValueError("Non-manifold or inconsistent winding")
    return (
        u,
        points,
        np.asfortranarray(undirected, dtype=np.int32),
        np.asfortranarray(faces, dtype=np.int32),
    )


def check(files, *, clearance=1.0e-9):
    material, start, edges, faces = surface(files[0])
    mesh = ipc.CollisionMesh(start, edges, faces)
    if ipc.has_intersections(mesh, start):
        raise ValueError("Start pose intersects")
    splits = 0

    def clear(a, b, level=0):
        nonlocal splits
        if ipc.is_step_collision_free(
            mesh, a, b, clearance, narrow_phase_ccd=ipc.AdditiveCCD()
        ):
            return True
        if level >= 12:
            return False
        splits += 1
        mid = (a + b) * 0.5
        return clear(a, mid, level + 1) and clear(mid, b, level + 1)

    for file in files[1:]:
        u, end, e, f = surface(file)
        if not np.array_equal(u, material):
            raise ValueError("Sliding material points")
        if not np.array_equal(e, edges) or not np.array_equal(f, faces):
            raise ValueError("Mismatched topology")
        if ipc.has_intersections(mesh, end) or not clear(start, end):
            raise ValueError(f"Collision or unresolved motion ending at {file}")
        print(
            file,
            len(f),
            "boundary triangles, clear. Adaptive subdivisions",
            splits,
            flush=True,
        )
        start = end


if __name__ == "__main__":
    if len(sys.argv) > 1:
        check(sys.argv[1:])
    else:
        for step in [9, 17]:
            check([Path(f"public/physics/body-{step}-{key}.bin") for key in ["a", "b"]])
