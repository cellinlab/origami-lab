"""Independently check the complete animated mesh with IPC."""
from pathlib import Path
from display import verify

data = Path(".work/reverse/pick.grid").read_bytes()
for gpu in (False, True):
    verify(data, 20, 224, gpu=gpu)
