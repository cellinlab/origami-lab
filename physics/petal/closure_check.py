"""Check exactly the decoded 224-cell closed display mesh for the new spans."""

import hashlib
import json
import sys
from pathlib import Path

import numpy as np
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
    from display import verify

    data, faces, xyz = read(
        "recover"
        if "--recover" in sys.argv
        else "nest"
        if "--nest" in sys.argv
        else "settle"
        if "--settle" in sys.argv
        else "squeeze"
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
        if "--recover" in sys.argv:
            from edge_pair import check_pair, check_rejected

            if not gpu:
                check_rejected()

            check_pair(xyz.astype("<f4") if gpu else xyz)
        window(
            xyz,
            faces,
            gpu,
            0,
            depth=10.0
            if "--recover" in sys.argv
            else 9.0
            if "--settle" in sys.argv or "--nest" in sys.argv
            else 8.5
            if any(f in sys.argv for f in ("--reach", "--squeeze"))
            else None,
        )
