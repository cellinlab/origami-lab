"""Continuous checks of the closed viewer meshes, with the viewer's float32 knots."""

import sys
from pathlib import Path

import ipctk as ipc
import numpy as np

crops = ("assemble", "turn72", "squeeze", "tuck", "spine", "spine72", "loose72", "loose")


def check(index):
    source = (
        Path(".work/feed/sleeve.grid")
        if index == "feed"
        else Path(".work/wrap") / f"{index}.grid"
    )
    if index in crops:
        source = Path(".work/sequence") / f"{index}.grid"
    data = source.read_bytes()
    n, m, count = map(int, np.frombuffer(data, "<u4", 3))
    faces = np.asfortranarray(
        np.frombuffer(data, "<u4", m * 3, 12).reshape(-1, 3), dtype=np.int32
    )
    samples = np.frombuffer(data, "<f4", offset=12 + 12 * m).reshape(count + 1, n, 3)
    oriented = faces[:, [[0, 1], [1, 2], [2, 0]]].reshape(-1, 2)
    edges, multi = np.unique(np.sort(oriented, axis=1), axis=0, return_counts=True)
    if (
        n - len(edges) + m != 2
        or not np.all(multi == 2)
        or len(np.unique(oriented, axis=0)) != 3 * m
    ):
        raise ValueError("not a closed disk extrusion")

    def pose(i):
        # Subtract a common translation at each end of a time interval.
        # Linear interpolation of the translation preserves every relative path.
        points = np.asfortranarray(samples[i], dtype=np.float64)
        points -= points.mean(axis=0)
        return points

    a = pose(0)
    mesh = ipc.CollisionMesh(a, np.asfortranarray(edges), faces)
    if ipc.has_intersections(mesh, a):
        raise ValueError("initial intersection")
    print(index, "start", n, m, flush=True)

    def clear(a, b, level=0):
        if ipc.is_step_collision_free(
            mesh, a, b, 1e-6, narrow_phase_ccd=ipc.AdditiveCCD()
        ):
            return True
        if level >= 10:
            return False
        c = (a + b) / 2
        return clear(a, c, level + 1) and clear(c, b, level + 1)

    for i in range(1, count + 1):
        b = pose(i)
        if ipc.has_intersections(mesh, b):
            raise ValueError(f"intersection at {index}/{i}")
        if not clear(a, b):
            raise ValueError(f"unresolved {index}/{i}")
        a = b
        if i % 15 == 0 or i == count:
            print(index, i, "clear", flush=True)


for arg in sys.argv[1:] or range(5):
    check(arg if arg == "feed" or arg in crops else int(arg))
