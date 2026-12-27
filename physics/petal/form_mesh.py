"""Check both exact and display precision for the two pieces of the B07 route."""

from pathlib import Path
import json
import hashlib
from display import verify

folder = Path(".work/line")
report = json.loads((folder / "B07-solid.json").read_text())
blob = Path("public/physics/preform.bin").read_bytes()
assert hashlib.sha256(blob).hexdigest() == report["hash"]
for stream in report["reports"]:
    data = (folder / ("B07.grid." + stream["name"])).read_bytes()
    assert hashlib.sha256(data).hexdigest() == stream["sha256"]
    for gpu in (False, True):
        print(stream["name"], "float32" if gpu else "float64", flush=True)
        verify(data, stream["spans"], 224, gpu=gpu)
