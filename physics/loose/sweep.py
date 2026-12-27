"""Check the same closed, finite-thickness corner used by the browser."""

import argparse
import sys
from pathlib import Path

import ipctk as ipc
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "sequence"))
from check import orientation
from land import trajectory


def edges_of(faces, n):
    oriented = faces[:, [[0, 1], [1, 2], [2, 0]]].reshape(-1, 2)
    if faces.min() < 0 or faces.max() >= n or len(np.unique(faces)) != n:
        raise ValueError("unused or invalid vertex")
    edges, count = np.unique(np.sort(oriented, axis=1), axis=0, return_counts=True)
    if not (
        np.all(count == 2)
        and n - len(edges) + len(faces) == 2
        and len(np.unique(oriented, axis=0)) == 2 * len(edges)
    ):
        raise ValueError("open or inconsistently oriented surface")
    return edges


def sweep(faces, edges, poses, start):
    a = np.asfortranarray(poses[0], float)
    mesh = ipc.CollisionMesh(a, np.asfortranarray(edges), np.asfortranarray(faces))

    def clear(x, y, d=0):
        if ipc.is_step_collision_free(
            mesh, x, y, 2e-5, narrow_phase_ccd=ipc.AdditiveCCD()
        ):
            return True
        if d >= 10:
            return False
        mid = (x + y) / 2
        return clear(x, mid, d + 1) and clear(mid, y, d + 1)

    for k, p in enumerate(poses):
        b = np.asfortranarray(p, float)
        if ipc.has_intersections(mesh, b):
            raise ValueError(f"intersection {k + start}")
        if k and not clear(a, b):
            raise ValueError(f"unresolved {k + start}")
        a = b
        print(k + start, start + len(poses) - 1, "clear", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--orientation-only", action="store_true")
    mode.add_argument(
        "--ipc",
        nargs=2,
        type=int,
        metavar=("START", "STOP"),
        help="only CCD from knot START through STOP",
    )
    args = parser.parse_args()
    faces, poses = trajectory()
    edges = edges_of(faces, poses.shape[1])
    if not args.ipc:
        orientation("roll", faces, poses, search=True)
    if not args.orientation_only:
        start, stop = args.ipc or (0, len(poses) - 1)
        if not 0 <= start < stop < len(poses):
            parser.error("expected 0 <= START < STOP <= 128")
        sweep(faces, edges, poses[start : stop + 1], start)
