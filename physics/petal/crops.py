"""Check orientation and bind the two independent 72 µm corner meshes."""

import hashlib
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "sequence"))
from check import load, orientation

GRIDS = {
    "loose72": "8b64716ec780101a47bdef1fe8a01467ae5263eb5dd479d7862f996db1be15d7",
    "spine72": "090ea48a2787b6b522d81bb4dfe1a969ec406107b5f37e19648423ed98e14556",
}

if __name__ == "__main__":
    for name, digest in GRIDS.items():
        with Path(f".work/sequence/{name}.grid").open("rb") as f:
            if hashlib.file_digest(f, "sha256").hexdigest() != digest:
                raise ValueError(f"unexpected mesh: {name}")
        orientation(name, *load(name), search=True)
