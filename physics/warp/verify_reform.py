"""Continuous checks on the rendered mesh, including the unchanged join."""

import hashlib
from pathlib import Path

import ipctk as ipc
import numpy as np
from verify72 import collision_mesh, load, meshes, orientation


def verify():
    with Path(".work/sequence/reform72.grid").open("rb") as f:
        actual = hashlib.file_digest(f, "sha256").hexdigest()
    if actual != "a1a949eff875094d58adb5eeb71a8af0cad4406ade7dc2465b8a156a7fde04e6":
        raise ValueError(("unexpected rendered trajectory", actual))
    _, _, original, poses = meshes()
    faces, end = load("reform72")
    if (
        not np.array_equal(faces, original)
        or end.shape != poses.shape
        or end[0].tobytes() != poses[0].tobytes()
    ):
        raise ValueError("changed remesh or handoff")
    mesh = collision_mesh(faces, end[0])
    a = np.asfortranarray(end[0], dtype=float)
    if ipc.has_intersections(mesh, a):
        raise ValueError("static contact at join")
    for i, p in enumerate(end[1:], 1):
        b = np.asfortranarray(p, dtype=float)
        if ipc.has_intersections(mesh, b):
            raise ValueError(("intersection", i))
        if not ipc.is_step_collision_free(
            mesh, a, b, 1e-6, narrow_phase_ccd=ipc.AdditiveCCD()
        ):
            raise ValueError(("unresolved sweep", i))
        print("clear", i, flush=True)
        a = b
    orientation("reform72", faces, end, search=True)


if __name__ == "__main__":
    verify()
