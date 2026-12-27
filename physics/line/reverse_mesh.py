"""Independently check the complete animated mesh with IPC."""

from pathlib import Path
import sys
from display import verify

curl = "--curl" in sys.argv
file = "curl-pick.grid" if curl else "pick.grid"
data = (Path(".work/reverse") / file).read_bytes()
for gpu in (False, True):
    verify(data, 123 if curl else 20, 224, gpu=gpu)
