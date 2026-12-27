"""Independent IPC check on the replayed piecewise-linear closed skin."""

import argparse
import hashlib
import json
from pathlib import Path

import ipctk as ipc
import numpy as np


def verify(data, count, size):
    n, m, spans = map(int, np.frombuffer(data, "<u4", 3))
    if n != 2 * (size + 1) ** 2 or spans != count:
        raise ValueError("mesh or timeline mismatch")
    faces = np.asfortranarray(
        np.frombuffer(data, "<u4", m * 3, offset=12).reshape(m, 3), dtype=np.int32
    )
    directed = faces[:, [[0, 1], [1, 2], [2, 0]]].reshape(-1, 2)
    edges, counts = np.unique(np.sort(directed, axis=1), axis=0, return_counts=True)
    edges = np.asfortranarray(edges)
    if not (
        np.all(counts == 2)
        and len(np.unique(directed, axis=0)) == len(directed)
        and n - len(edges) + m == 2
    ):
        raise ValueError("expected one consistently oriented closed sheet")
    xyz = np.frombuffer(data, "<f8", offset=12 + m * 12).reshape(count + 1, n, 3)
    a = np.asfortranarray(xyz[0])
    mesh = ipc.CollisionMesh(a, edges, faces)
    if ipc.has_intersections(mesh, a):
        raise ValueError("initial overlap")
    splits = 0

    def clear(a, b, level=0):
        nonlocal splits
        if ipc.is_step_collision_free(
            mesh, a, b, 2e-5, narrow_phase_ccd=ipc.AdditiveCCD()
        ):
            return True
        if level >= 12:
            return False
        splits += 1
        mid = (a + b) * 0.5
        return clear(a, mid, level + 1) and clear(mid, b, level + 1)

    for k in range(1, count + 1):
        b = np.asfortranarray(xyz[k])
        if ipc.has_intersections(mesh, b) or not clear(a, b):
            raise ValueError(f"collision or unresolved interval ending at {k}")
        if k % 25 == 0 or k == count:
            print(
                k,
                count,
                m,
                "triangles, clear. Adaptive subdivisions",
                splits,
                flush=True,
            )
        a = b


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--retained", action="store_true")
    branch = parser.parse_args().retained
    report = json.loads(
        Path(
            "src/physics/retained.json" if branch else "src/physics/petal.json"
        ).read_text()
    )
    data = Path(
        ".work/petal/retained.grid" if branch else ".work/petal/path.grid"
    ).read_bytes()
    if hashlib.sha256(data).hexdigest() != report["gridHash"]:
        raise ValueError("unexpected grid, run npm run physics:petal first")
    verify(data, report["count"], report["resolution"])
