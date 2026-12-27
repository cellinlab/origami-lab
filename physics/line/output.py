"""Quasi-static envelope of a rigid test sheet on four compliant supports.

World mm, mN, m/s². Size the vertical preload for the static pose. Use
sticking springs in the local tangent planes and solve rigid translations
and rotations under horizontal acceleration. Do not infer crease set.
"""

import json
from itertools import product
from pathlib import Path

import numpy as np
from take import reactions
from trimesh.triangles import closest_point

root = Path(__file__).resolve().parents[2]
base = root / ".work/line"


def read(name):
    return json.loads((base / name).read_text())


def contacts(mesh, faces, pads):
    sites = []
    for p in pads:
        # AABB of each closed-mesh triangle, including the edges.
        region = mesh[faces] - p
        b = np.maximum(region.min(1), -region.max(1))
        ids = np.where((b <= 4.1).all(1))[0]
        triangles = mesh[faces[ids]]
        points = closest_point(triangles, np.broadcast_to(p, (len(ids), 3)))
        dist = np.linalg.norm(points - p, axis=1)
        j = dist.argmin()
        assert abs(dist[j] - 4) < 1e-5
        nearby = faces[ids[dist <= 4.04]]
        # A single local patch on the same face of the paper.
        assert (nearby >= 225**2).all()
        assert max(np.ptp(nearby // 225), np.ptp(nearby % 225)) <= 5
        sites.append(points[j])
    return np.array(sites)


def cross_matrix(r):
    x, y, z = r
    return np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])


def compute():
    setup = read("C13-layout.json")
    slide = setup["slide"]
    rows = setup["poses"]
    blob = (base / "C13.grid").read_bytes()
    assert tuple(np.frombuffer(blob, "<u4", count=3)) == (101250, 202496, 0)
    faces = (
        np.frombuffer(blob, "<u4", count=202496 * 3, offset=12)
        .reshape(-1, 3)
        .astype(int)
    )
    grid = np.frombuffer(blob, "<f8", offset=12 + 202496 * 12).reshape(-1, 3)
    paper = grid * [-1, 1, -1] + rows[5]["paper"]

    def balls(i, key):
        return np.array([p["center"] for p in rows[i][key] if p["shape"] == "ball"])

    pads = balls(5, "nest")
    sites = contacts(paper, faces, pads)
    single = contacts(
        grid.astype("f4").astype(float) * [-1, 1, -1] + rows[5]["paper"], faces, pads
    )
    np.testing.assert_allclose(single, sites, atol=2e-4, rtol=0)
    normal = (sites - pads) / 4
    grip = json.loads((root / "src/line/grip.json").read_text())
    assert (
        grip["grid"]
        == json.loads((root / "src/physics/kami.json").read_text())["gridHash"]
    )
    center = np.array(grip["centroid"]) * [-1, 1, -1] + rows[5]["paper"]
    mass = 0.15**2 * 65 / 1000
    weight = mass * 9.80665 * 1000
    # Recheck C12 descent. The heights and approach times used for this
    # envelope are millimetres and seconds, independent of preview speed.
    smooth = 10 / np.sqrt(3)
    dz = [rows[i - 1]["rise"] - rows[i]["rise"] for i in range(3, 6)]
    peak = max(
        smooth * h / 1000 / t**2 for h, t in zip(dz, [0.85, 0.4, 0.25], strict=True)
    )
    before = []
    for a in [-peak, 0, peak]:
        before.append(reactions(balls(5, "fingers"), center, 0.15, [0, 0, a], mass))
    for i in range(6):
        np.testing.assert_allclose(
            balls(i, "fingers") - rows[i]["paper"],
            balls(5, "fingers") - rows[5]["paper"],
            atol=1e-9,
        )
    for i in range(5, len(rows)):
        np.testing.assert_allclose(
            balls(i, "nest") - rows[i]["paper"], pads - rows[5]["paper"], atol=1e-9
        )
    front, rear = sites[::2, 1]
    fraction = (rear - center[1]) / (rear - front)
    assert 0 < fraction < 1
    f0 = np.zeros((4, 3))
    f0[:, 2] = np.repeat([fraction, 1 - fraction], 2) * weight / 2
    arms = sites - center
    preload = (normal * f0).sum(1)
    # Required rates at 40 µm static indentation, assuming calibrated
    # tangential preloads. An unloaded part need not have those rates.
    indent = slide["radius"] - 4
    rates = preload / indent
    J = np.array([np.c_[np.eye(3), -cross_matrix(r)] for r in arms])
    K = np.array(
        [
            k * (0.5 * np.eye(3) + 0.5 * np.outer(n, n))
            for k, n in zip(rates, normal, strict=True)
        ]
    )
    # In series with each soft tip, eliminate the internal pin travel.
    # Axial gravity compensation of the plunger is assumed.
    fixed = K.copy()
    axial = f0[:, 2] / slide["spring"]
    K = (
        K
        - np.einsum("ni,nj->nij", K[:, :, 2], K[:, 2, :])
        / (axial + K[:, 2, 2])[:, None, None]
    )
    H = np.einsum("nji,njk,nkl->il", J, K, J)
    assert min(np.linalg.eigvalsh(H)) > 0
    travel = slide["inY"] - slide["outY"]
    accel = smooth * travel / 1000 / slide["passage"] ** 2
    cases = []
    for a in [-accel, 0, accel]:
        wrench = np.array([0, a * mass * 1000, 0, 0, 0, 0])
        delta = np.linalg.solve(H, -wrench)
        force = f0 - np.einsum("nij,njk,k->ni", K, J, delta)
        np.testing.assert_allclose(force.sum(0), wrench[:3] + [0, 0, weight], atol=1e-8)
        np.testing.assert_allclose(np.cross(arms, force).sum(0), 0, atol=1e-7)
        fn = (normal * force).sum(1)
        ratio = np.linalg.norm(force - fn[:, None] * normal, axis=1) / fn
        drift = np.linalg.norm(
            delta[:3] + np.cross(delta[3:], paper - center), axis=1
        ).max()
        assert min(fn) > 0 and max(ratio) < 0.15 and drift < 0.01
        assert max(fn / rates) < slide["radius"] - slide["core"]
        cases.append(
            {
                "acceleration": a,
                "forces_mN": force.tolist(),
                "normal_mN": fn.tolist(),
                "mu": max(ratio),
                "drift_mm": drift,
                "rigid_increment": delta.tolist(),
            }
        )

    # Independent vertical seating errors propagate through the *same*
    # tangent stiffness. Vertices suffice for the linearised equilibrium
    # because positive normal force and the Coulomb cone are convex.
    def survey(error, K):
        H = np.einsum("nji,njk,nkl->il", J, K, J)
        low = high = slide["spring"]
        minimum = float("inf")
        required = 0.0
        worst = 0.0
        lever = np.linalg.norm(paper - center, axis=1).max()
        for signs in product((-1, 1), repeat=4):
            offsets = np.zeros((4, 3))
            offsets[:, 2] = np.array(signs) * error
            preload_shift = np.einsum("nij,nj->ni", K, offsets)
            drive = np.einsum("nij,ni->j", J, preload_shift)
            for a in (-accel, accel):
                wrench = np.array([0, a * mass * 1000, 0, 0, 0, 0])
                delta = np.linalg.solve(H, drive - wrench)
                f = f0 + preload_shift - np.einsum("nij,njk,k->ni", K, J, delta)
                np.testing.assert_allclose(
                    f.sum(0), wrench[:3] + [0, 0, weight], atol=1e-8
                )
                np.testing.assert_allclose(np.cross(arms, f).sum(0), 0, atol=1e-7)
                fn = (normal * f).sum(1)
                minimum = min(minimum, min(fn))
                low = min(low, min(f[:, 2] / axial))
                high = max(high, max(f[:, 2] / axial))
                required = max(
                    required,
                    max(
                        np.linalg.norm(f - fn[:, None] * normal, axis=1)
                        / np.maximum(fn, 1e-12)
                    ),
                )
                worst = max(
                    worst, np.linalg.norm(delta[:3]) + lever * np.linalg.norm(delta[3:])
                )
        return {
            "min_travel": low,
            "max_travel": high,
            "height_mm": error,
            "minimum_mN": minimum,
            "mu": required if minimum > 0 else None,
            "drift_bound_mm": worst,
        }

    sensitivity = [survey(e, K) for e in [0.02, 0.05, 0.1]]
    old = survey(slide["heightError"], fixed)
    assert old["minimum_mN"] < 0
    target = next(q for q in sensitivity if q["height_mm"] == slide["heightError"])
    assert (
        target["mu"] < 0.15 and 0 < target["min_travel"] <= target["max_travel"] < 1.4
    )
    assert target["drift_bound_mm"] < 0.15
    print(sensitivity)
    # The sheet passes under the raised beam on the loaded outward stroke.
    beam = next(p for p in rows[8]["fingers"] if p["id"] == "take-cross")
    gap = beam["center"][2] - beam["size"][2] / 2 - max(paper[:, 2])
    assert gap > target["drift_bound_mm"]
    result = {
        "slide": slide,
        "pads": pads.tolist(),
        "mass_kg": mass,
        "sensitivity": sensitivity,
        "rigid_minimum_mN": old["minimum_mN"],
        "axial_mN_mm": axial.tolist(),
        "center": center.tolist(),
        "sites": sites.tolist(),
        "normal": normal.tolist(),
        "rates_mN_mm": rates.tolist(),
        "gap": gap,
        "descent": before,
        "outbound": cases,
        "rpm": 60 * 1.875 * travel / slide["lead"] / slide["passage"],
    }
    print("gap, rpm, rates", gap, result["rpm"], rates)
    for c in cases:
        print(c["acceleration"], c["normal_mN"], c["mu"], c["drift_mm"])
    return result


if __name__ == "__main__":
    import sys

    payload = json.dumps(compute(), indent=2) + "\n"
    (base / "C13-loads.json").write_text(payload)
    file = root / "src/line/outputLoads.json"
    if "--write" in sys.argv:
        file.write_text(payload)
    else:
        prior = json.loads(file.read_text())
        now = json.loads(payload)
        for key in ["slide", "mass_kg", "pads", "rpm", "gap"]:
            assert prior[key] == now[key], key
        for old, new in zip(
            prior["outbound"] + prior["sensitivity"],
            now["outbound"] + now["sensitivity"],
            strict=True,
        ):
            for key, value in new.items():
                np.testing.assert_allclose(old[key], value, atol=1e-9, rtol=0)
