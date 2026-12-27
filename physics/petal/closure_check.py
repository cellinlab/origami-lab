"""Check exactly the decoded 224-cell closed display mesh for the new spans."""

import hashlib
import json
import sys
from pathlib import Path

import numpy as np
from display import verify
from window import window


def read(name="closure"):
    report = json.loads(Path(f"src/physics/{name}.json").read_text())
    data = Path(f".work/petal/{name}.grid").read_bytes()
    if hashlib.sha256(data).hexdigest() != report["gridHash"]:
        raise ValueError("rerun node physics/petal/closure.ts")
    n, m, count = map(int, np.frombuffer(data, "<u4", 3))
    if n != 101250 or m != 202496 or count != report["spans"]:
        raise ValueError("wrong mesh or timeline")
    return (
        data,
        np.frombuffer(data, "<u4", m * 3, offset=12).reshape(m, 3),
        np.frombuffer(data, "<f8", offset=12 + 12 * m).reshape(count + 1, n, 3),
    )


if __name__ == "__main__":
    data, faces, xyz = read(
        "squeeze"
        if "--squeeze" in sys.argv
        else "reach"
        if "--reach" in sys.argv
        else "turn"
        if "--turn" in sys.argv
        else "infeed"
        if "--infeed" in sys.argv
        else "closure"
    )
    for gpu in (False, True):
        verify(data, len(xyz) - 1, 224, gpu=gpu)
        window(
            xyz,
            faces,
            gpu,
            0,
            depth=8.5 if ("--reach" in sys.argv or "--squeeze" in sys.argv) else None,
        )
