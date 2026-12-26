"""Optional independent CCD of the public positions with ipctk 1.6.2."""

from hashlib import sha256
import json
import sys
from pathlib import Path

import ipctk as ipc
import numpy as np

if sys.argv[1:] not in ([], ["--rolling"]):
    raise ValueError("Expected --rolling or no arguments")
rolling = bool(sys.argv[1:])
name = "rolling" if rolling else "report"
report = json.loads(Path(f"src/physics/{name}.json").read_text())
folder = Path(".work/rolling" if rolling else ".work/physics")
guide = (folder / "guide.bin").read_bytes()
animation = (
    folder / "playback.bin" if rolling else Path("public/physics/crane-071.bin")
).read_bytes()
if (
    sha256(guide).hexdigest() != report["guideHash"]
    or sha256(animation).hexdigest() != report["worldHash" if rolling else "sha256"]
):
    raise ValueError(
        "Run the corresponding thickness audit first and verify the hashes"
    )
nv, nf, nt = np.frombuffer(guide, "<u4", 3)
faces = np.frombuffer(guide, "<i4", int(nf) * 3, 12).reshape(-1, 3)
edges = np.unique(np.sort(faces[:, [[0, 1], [1, 2], [2, 0]]].reshape(-1, 2)), axis=0)
path = np.frombuffer(animation, np.dtype([("t", "<f8"), ("x", "<f4", (nv, 3))]))
if len(path) != nt:
    raise ValueError("unexpected number of frames")
poses = [np.asfortranarray(x, dtype=float) for x in path["x"]]
mesh = ipc.CollisionMesh(poses[0], np.asfortranarray(edges), np.asfortranarray(faces))
d = report["thicknessMm"]
ccd = ipc.AdditiveCCD()


def clear(a, b, gap=d):
    return ipc.is_step_collision_free(mesh, a, b, gap, narrow_phase_ccd=ccd)


# Guard against accidentally inverting the collision-free convention.
if not clear(poses[0], poses[1]) or clear(poses[0], poses[0] * 0.0001):
    raise RuntimeError("positive/negative controls failed")
# Conservative time-of-impact estimates can stop just before the
# requested end. Split only that interval without changing its path.
# A failed leaf at the subdivision limit always fails the check.
splits = 0


def check(a, b, level=0):
    global splits
    if clear(a, b):
        return True
    if level >= 15:
        return False
    m = (a + b) * 0.5
    splits += 1
    return check(a, m, level + 1) and check(m, b, level + 1)


bad = []
for step in [9, 17] + [i for i in range(2, 19) if i not in (9, 17)]:
    intervals = np.flatnonzero(np.ceil(path["t"][1:]) == step)
    before = splits
    trouble = [int(i) for i in intervals if not check(poses[i], poses[i + 1])]
    print(
        f"{step:02d}: {len(trouble)} flagged / {len(intervals)} intervals after {splits - before} refinements",
        flush=True,
    )
    bad.extend(trouble)
if bad:
    raise RuntimeError(f"Check flagged segments starting at {path['t'][bad[:12]]}")
print("Additive CCD sweep clear on all", nt - 1, "intervals")
