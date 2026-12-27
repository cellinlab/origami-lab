"""Independent IPC check on the replayed piecewise-linear closed skin."""

import argparse
import hashlib
import json
import sys
from pathlib import Path

import ipctk as ipc
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "sequence"))
from check import orientation


def verify(data, count, size, *, gpu=False, start=0, stop=None):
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
    if stop is None:
        stop = count
    if not 0 <= start < stop <= count:
        raise ValueError("invalid grid range")
    xyz = xyz[start : stop + 1]
    if not np.isfinite(xyz).all():
        raise ValueError("nonfinite positions")
    if gpu:
        xyz = xyz.astype("<f4").astype("<f8")
    orientation("float32" if gpu else "float64", faces, xyz)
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

    for k in range(1, len(xyz)):
        b = np.asfortranarray(xyz[k])
        if ipc.has_intersections(mesh, b) or not clear(a, b):
            raise ValueError(f"collision or unresolved interval ending at {start + k}")
        if k % 25 == 0 or k == stop - start:
            print(
                start + k,
                stop,
                m,
                "triangles, clear. Adaptive subdivisions",
                splits,
                flush=True,
            )
        a = b


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--retained", action="store_true")
    group.add_argument("--gather", action="store_true")
    group.add_argument("--kami", action="store_true")
    group.add_argument("--relieve", action="store_true")
    parser.add_argument(
        "--gpu",
        action="store_true",
        help="round the knot positions exactly as for Float32BufferAttribute",
    )
    options = parser.parse_args()
    branch = (
        "kami"
        if options.kami
        else "relieve"
        if options.relieve
        else "gather"
        if options.gather
        else "retained"
        if options.retained
        else "petal"
    )
    report = json.loads(Path(f"src/physics/{branch}.json").read_text())
    stem = "path" if branch == "petal" else branch
    if options.relieve:
        # Reproduce a specific display-only failure before accepting the
        # denser mesh. Require an actual intersection at 402, not a timeout.
        data = Path(".work/petal/coarse.grid").read_bytes()
        n, m, spans = map(int, np.frombuffer(data, "<u4", 3))
        if n != 2 * 161**2 or spans != 1:
            raise ValueError("wrong regression grid")
        faces = np.asfortranarray(
            np.frombuffer(data, "<u4", m * 3, offset=12).reshape(m, 3), dtype=np.int32
        )
        edges = np.asfortranarray(
            np.unique(
                np.sort(faces[:, [[0, 1], [1, 2], [2, 0]]].reshape(-1, 2), axis=1),
                axis=0,
            )
        )
        xyz = np.frombuffer(data, "<f8", offset=12 + m * 12).reshape(2, n, 3)
        if options.gpu:
            xyz = xyz.astype("<f4").astype("<f8")
        a, b = map(np.asfortranarray, xyz)
        mesh = ipc.CollisionMesh(a, edges, faces)
        if ipc.has_intersections(mesh, a) or not ipc.has_intersections(mesh, b):
            raise ValueError("lost coarse-mesh regression")
        print("coarse mesh clear at 401 and intersecting at 402", flush=True)
    data = Path(f".work/petal/{stem}.grid").read_bytes()
    if hashlib.sha256(data).hexdigest() != report["gridHash"]:
        raise ValueError("unexpected grid, run npm run physics:petal first")
    verify(data, report["count"], report["resolution"], gpu=options.gpu)
