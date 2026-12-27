"""Independent CCD on both closed, triangulated viewer surfaces together."""

import hashlib
import json
from pathlib import Path

import ipctk as ipc
import numpy as np

report = json.loads(Path("src/physics/corner.json").read_text())


def read(piece):
    path = Path(".work/corner") / (piece + ".grid")
    # Snapshot once. An independent regeneration must not invalidate a live mapping.
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != report[piece]["gridHash"]:
        raise ValueError("Grid digest mismatch. Run npm run physics:corner first.")
    n, m, count = map(int, np.frombuffer(data, "<u4", 3))
    faces = np.frombuffer(data, "<u4", m * 3, offset=12).reshape(m, 3)
    if count != report[piece]["count"] or n != 2 * (report["meshSize"] + 1) ** 2:
        raise ValueError("Unexpected surface or timeline")
    return faces, np.frombuffer(data, "<f8", offset=12 + m * 12).reshape(
        count + 1, n, 3
    )


def check():
    f, w = read("wing")
    g, n = read("neck")
    faces = np.asfortranarray(np.vstack((f, g + w.shape[1])), dtype=np.int32)
    directed = faces[:, [[0, 1], [1, 2], [2, 0]]].reshape(-1, 2)
    edges, counts = np.unique(np.sort(directed, axis=1), axis=0, return_counts=True)
    edges = np.asfortranarray(edges)
    if not (
        np.all(counts == 2)
        and len(np.unique(directed, axis=0)) == len(directed)
        and w.shape[1] + n.shape[1] - len(edges) + len(faces) == 4
    ):
        raise ValueError("Expected two consistently oriented closed surfaces")

    def points(k):
        i = min(k, len(w) - 1)
        j = min(k, report["join"]) + k - i
        return np.asfortranarray(np.vstack([w[i], n[j]]))

    a = points(0)
    mesh = ipc.CollisionMesh(a, edges, faces)
    if ipc.has_intersections(mesh, a):
        raise ValueError("Initial intersection")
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
        mid = (a + b) / 2
        return clear(a, mid, level + 1) and clear(mid, b, level + 1)

    last = len(w) + len(n) - 2 - report["join"]
    if last != report["count"]:
        raise ValueError("Inconsistent timeline")
    for k in range(1, last + 1):
        b = points(k)
        if ipc.has_intersections(mesh, b) or not clear(a, b):
            raise ValueError(f"Collision or unresolved interval ending at {k}")
        a = b
        if k % 25 == 0 or k == last:
            print(
                k,
                last,
                len(faces),
                "triangles, clear. Adaptive subdivisions",
                splits,
                flush=True,
            )


if __name__ == "__main__":
    check()
