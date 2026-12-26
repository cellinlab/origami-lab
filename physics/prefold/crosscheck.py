"""Replay the triangulated control trajectory using IPC on the closed skin."""

import hashlib
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from body.crosscheck import check

root = Path(".work/prefold")
manifest = json.loads((root / "manifest.json").read_text())
if manifest["gauge"] != 0.071 or [r["step"] for r in manifest["results"]] != [
    2,
    3,
    4,
    5,
    6,
]:
    raise ValueError("Wrong specimen")
total = 0
for row in manifest["results"]:
    folder = root / str(row["step"]) / "decoded"
    paths = [folder / f"{k}.bin" for k in range(row["intervals"] + 1)]
    digest = hashlib.sha256()
    for path in paths:
        digest.update(path.read_bytes())
    if digest.hexdigest() != row["sha256"]:
        raise ValueError("Unexpected trajectory")
    check(paths)
    total += len(paths) - 1
print(f"IPC clear on {total} linear intervals")
