"""Check both material handoffs, the coarse counterexample and vertex fans."""

import sys
from pathlib import Path

import ipctk as ipc
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tuck"))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "sequence"))
from check import load, orientation
from verify import collision_mesh, subdivision


def verify():
    coarse, original = load("assemble")
    control, back = load("loose-control")
    faces, x = load("loose")
    if not np.array_equal(control, coarse):
        raise ValueError("control topology changed")
    baseline = collision_mesh(coarse, back[0])
    hits = [
        ipc.has_intersections(baseline, np.asfortranarray(q, dtype=float)) for q in back
    ]
    print("coarse back intersects before and after", hits, flush=True)
    if hits != [False, True]:
        raise ValueError("missing coarse counterexample")
    if len(x) != 265:
        raise ValueError("unexpected trajectory length")
    parents = np.fromfile(".work/sequence/loose-parents.dat", "<u4").reshape(-1, 2)
    n = len(original[0])
    for k, j in [(0, 0), (264, 72)]:
        source = original[j]
        if x[k, :n].tobytes() != source.tobytes():
            raise ValueError("original vertex changed")
        exact = subdivision(coarse, faces, parents, source)
        rebuilt = exact.astype("<f4")
        for t, (a, b) in enumerate(parents, n):
            rebuilt[t] = (rebuilt[a].astype(float) + rebuilt[b].astype(float)) / 2
        if rebuilt.tobytes() != x[k].tobytes():
            raise ValueError("unexplained rounding")
        y = np.asfortranarray(x[k], dtype=float)
        print(k, "max rounding", np.linalg.norm(y - exact, axis=1).max(), flush=True)
        mesh = collision_mesh(faces, exact)
        if ipc.has_intersections(mesh, exact) or not ipc.is_step_collision_free(
            mesh, exact, y, 1e-6, narrow_phase_ccd=ipc.AdditiveCCD()
        ):
            raise ValueError("handoff sweep failed")
        orientation("handoff", faces, [exact, y])
    orientation("wide", faces, x[:73])
    orientation("press", faces, x[72:], search=True)


if __name__ == "__main__":
    verify()
