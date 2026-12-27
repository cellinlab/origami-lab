"""Continuous checks on the rendered mesh, through re-opening."""

import hashlib
from pathlib import Path

import ipctk as ipc
import numpy as np
from verify72 import collision_mesh, load, meshes, orientation


def verify():
    with Path(".work/sequence/bow.grid").open("rb") as f:
        actual = hashlib.file_digest(f, "sha256").hexdigest()
    if actual != "acdd3739be9a44fd0f6b1cb242c3475e7bf237282371abf92cd3ede9fd4e36d7":
        raise ValueError(("unexpected rendered trajectory", actual))
    original, poses, _, _ = meshes()
    faces, end = load("bow")
    if (
        not np.array_equal(faces, original)
        or len(end) != 85
        or end[0].tobytes() != poses[144].tobytes()
    ):
        raise ValueError("changed entrance")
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
    orientation("bow", faces, end, search=True)


if __name__ == "__main__":
    verify()


def refined():
    with Path(".work/sequence/bowFine.grid").open("rb") as f:
        digest = hashlib.file_digest(f, "sha256").hexdigest()
    if digest != "e80aafd57182f217cf4ca8d5de4f0955cdb1f00e43138d7d2aa0118d0719904d":
        raise ValueError(("unexpected refined trajectory", digest))
    faces, track = load("bowFine")
    mesh = collision_mesh(faces, track[0])
    if ipc.has_intersections(mesh, np.asfortranarray(track[0], dtype=float)):
        raise ValueError("intersection before refined sweep")
    orientation("bowFine", faces, track, search=True)
