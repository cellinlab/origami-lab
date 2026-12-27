"""Check the transition from the initial 72-micron sheet to the beak mesh."""

import hashlib
import sys
from pathlib import Path

import ipctk as ipc
import numpy as np

root = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(root / "sequence"), str(root / "tuck")]
from check import load, orientation
from verify import collision_mesh, subdivision

files = {
    "turn72.grid": "227e9a975713f68490222aef65496dcbf4a4e116600d1f0039919acbe33b7d13",
    "spine72.grid": "090ea48a2787b6b522d81bb4dfe1a969ec406107b5f37e19648423ed98e14556",
    "spine72-parents.dat": "233d17d192c6f94aee1b5859a7c9b50dd064a7b9520f07c4707d698162d9938d",
}
here = Path(".work/sequence")


def meshes():
    for name, digest in files.items():
        with (here / name).open("rb") as f:
            if hashlib.file_digest(f, "sha256").hexdigest() != digest:
                raise ValueError(("new trajectory", name))
    return *load("turn72"), *load("spine72")


def verify():
    base, poses, fine, end = meshes()
    if poses[144].tobytes() != end[0, : len(poses[0])].tobytes():
        raise ValueError("handoff vertices changed")
    parents = np.fromfile(here / "spine72-parents.dat", "<u4").reshape(-1, 2)
    exact = subdivision(base, fine, parents, poses[144])
    if exact.astype("<f4").tobytes() != end[0].tobytes():
        raise ValueError("faces are not a subdivision")
    rounded = np.asfortranarray(end[0], dtype=float)
    print("remesh rounding", np.linalg.norm(rounded - exact, axis=1).max(), flush=True)
    mesh = collision_mesh(fine, exact)
    if ipc.has_intersections(mesh, exact) or not ipc.is_step_collision_free(
        mesh, exact, rounded, 1e-6, narrow_phase_ccd=ipc.AdditiveCCD()
    ):
        raise ValueError("handoff sweep unresolved")
    orientation("round", fine, [exact, rounded], search=True)
    orientation("turn72", base, poses, search=True)
    orientation("spine72", fine, end, search=True)


if __name__ == "__main__":
    verify()
