"""Closed display mesh. Keep the analytic material audit separate."""

import hashlib
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(root / "loose"), str(root / "sequence")]
from check import load, orientation
from sweep import edges_of, sweep


def trajectory():
    with Path(".work/sequence/pleat.grid").open("rb") as f:
        if (
            hashlib.file_digest(f, "sha256").hexdigest()
            != "41cdd55775eb85ff9c49d68760a64100b2bd93b68230cf4a44d4b93479b4bb1e"
        ):
            raise ValueError("wrong trajectory")
    return load("pleat")


if __name__ == "__main__":
    faces, poses = trajectory()
    e = edges_of(faces, poses.shape[1])
    orientation("pleat", faces, poses, search=True)
    sweep(faces, e, poses, 0)
