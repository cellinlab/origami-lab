"""Negative controls for the overlap and strain checks. Run from project root."""

import unittest
from pathlib import Path

import numpy as np
from chart import atlas
from check import check
from overlap import coverage


class Controls(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.blob = Path("public/physics/feed.bin").read_bytes()

    def test_anchor(self):
        with self.assertRaisesRegex(ValueError, "anchors"):
            check(b"\x01" + self.blob[1:])

    def test_foldover(self):
        raw = np.frombuffer(self.blob, "<i4").copy()
        raw[2000] += 2**24
        with self.assertRaisesRegex(ValueError, "could fold"):
            check(raw.tobytes())

    def test_sector_failure(self):
        x, tri, _ = atlas()
        d = np.frombuffer(self.blob, "<i4").reshape(x.shape) / 2**24
        with self.assertRaisesRegex(ValueError, "leaves its original sector"):
            coverage(x, tri, -d)

    def test_locked_plies(self):
        with self.assertRaisesRegex(ValueError, "not certified"):
            check(bytes(len(self.blob)))


if __name__ == "__main__":
    unittest.main()
