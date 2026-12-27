"""Recheck the exported display track, including a failing coarse frame."""

import argparse
import hashlib
import json
import sys
from pathlib import Path

import ipctk as ipc

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "body"))
from crosscheck import check, surface

parser = argparse.ArgumentParser()
parser.add_argument("--guide", action="store_true")
guided = parser.parse_args().guide
root = Path(".work") / ("guide" if guided else "press")
report = json.loads((root / "result.json").read_text())
files = [root / "6/decoded" / f"{k}.bin" for k in range(report["count"] + 1)]
digest = hashlib.sha256()
for f in files:
    digest.update(f.read_bytes())
if digest.hexdigest() != report["mesh"]["hash"]:
    raise ValueError("Display frames do not match the audit")
if not guided:
    _, x, e, f = surface(root / "coarse/6/decoded/0.bin")
    if not ipc.has_intersections(ipc.CollisionMesh(x, e, f), x):
        raise ValueError("Expected coarse-mesh intersection at knot 13")
check(files, clearance=report["mesh"]["clearance"])
