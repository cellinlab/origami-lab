#pragma once
// A simultaneous pair of surface subpatches. Rotation cancels out of
// distances. x,y are material patch centers in the U,V frame, r,s radii
// along those coordinates (not radii in space).
struct Patch {
  Net b;
  double x, y, r, s;
};
struct Box {
  double xlo = 1e6, ylo = 1e6, zlo = 1e6, xhi = -1e6, yhi = -1e6, zhi = -1e6;
  int index;
  explicit Box(const Patch &p, int i) : index(i) {
    for (V a : p.b) {
      xlo = min(xlo, a.x);
      ylo = min(ylo, a.y);
      zlo = min(zlo, a.z);
      xhi = max(xhi, a.x);
      yhi = max(yhi, a.y);
      zhi = max(zhi, a.z);
    }
  }
};
struct Clearance {
  double local = 0;
  long pairs = 0, near = 0, far = 0;
  int depth = 0;
  static constexpr double gap = 2 * half + 1e-8;
  bool pair(const Patch &a, const Patch &b, int level = 0) {
    depth = max(depth, level);
    double dx = std::abs(a.x - b.x) + a.r + b.r,
           dy = std::abs(a.y - b.y) + a.s + b.s;
    if (dx * dx + dy * dy < local * local) {
      near++;
      return true;
    }
    V axis;
    for (int j = 0; j < 64; j++)
      axis = axis + (a.b[j] - b.b[j]);
    if (axis.sq() > 1e-10) {
      axis = axis.unit();
      // The TWO spatial parameter pairs are independent. The time
      // parameter and hence the time basis weights must be shared.
      bool apart = true;
      for (int t = 0; t < 4; t++) {
        double lo = 1e9, hi = -1e9;
        for (int j = 16 * t; j < 16 * (t + 1); j++) {
          lo = min(lo, axis.dot(a.b[j]));
          hi = max(hi, axis.dot(b.b[j]));
        }
        if (lo - hi <= gap) {
          apart = false;
          break;
        }
      }
      if (apart) {
        far++;
        return true;
      }
    }
    if (level >= 20)
      return false;
    // The center difference can turn over a time interval. First try
    // separating smaller patches, then subdivide time synchronously.
    if (level % 5 == 4) {
      Patch l = a, r = a, p = b, q = b;
      split(a.b, 16, l.b, r.b);
      split(b.b, 16, p.b, q.b);
      return pair(l, p, level + 1) && pair(r, q, level + 1);
    }
    const bool pick = max(a.r, a.s) >= max(b.r, b.s);
    const Patch &p = pick ? a : b, &q = pick ? b : a;
    Patch l = p, r = p;
    if (p.r >= p.s) {
      split(p.b, 4, l.b, r.b);
      l.r = r.r = p.r * .5;
      l.x -= l.r;
      r.x += r.r;
    } else {
      split(p.b, 1, l.b, r.b);
      l.s = r.s = p.s * .5;
      l.y -= l.s;
      r.y += r.s;
    }
    return pair(l, q, level + 1) && pair(r, q, level + 1);
  }
  bool cover(const std::vector<Patch> &patches, double L, double K) {
    if (!(L > 0 && K > 0))
      return false;
    // If thick points with material separation d coincide, their
    // projection on the first tangent plane must coincide as well:
    // L*d - K*d*d/2 <= half*K*d/L. Use 95% of the strict radius.
    local = .95 * (2 * L / K - 2 * half / L);
    if (!(local > 0))
      return false;
    std::vector<Box> boxes;
    boxes.reserve(patches.size());
    for (int i = 0; i < patches.size(); i++)
      boxes.emplace_back(patches[i], i);
    std::sort(boxes.begin(), boxes.end(), [](const Box &a, const Box &b) {
      return a.xlo == b.xlo ? a.index < b.index : a.xlo < b.xlo;
    });
    for (int i = 0; i < boxes.size(); i++) {
      const Box &a = boxes[i];
      for (int j = i; j < boxes.size(); j++) {
        const Box &b = boxes[j];
        if (b.xlo > a.xhi + gap)
          break;
        if (b.ylo > a.yhi + gap || a.ylo > b.yhi + gap || b.zlo > a.zhi + gap ||
            a.zlo > b.zhi + gap)
          continue;
        pairs++;
        if (!pair(patches[a.index], patches[b.index]))
          return false;
      }
    }
    return true;
  }
};

// A collision halfway through a sweep cannot pass by virtue of both
// endpoints being clear. Parallel motions 0.072 mm apart should pass
// even though their swept boxes overlap. The same patches at 0.070 mm
// must be rejected. Both patches are far apart in rest coordinates.
void regression() {
  auto sheet = [](double x, double z, double dz) {
    Patch p{{}, x, 0, .05, .05};
    for (int k = 0; k < 64; k++)
      p.b[k] = {index(k, 4) / 30., (k % 4) / 30., z + (k / 16) * dz / 3.};
    return p;
  };
  const auto a = sheet(0, 0, 1);
  auto test = [&](double z, double dz) {
    return Clearance{}.cover({a, sheet(50, z, dz)}, .99, .3);
  };
  if (!test(.072, 1) || test(.07, 1) || test(.5, 0))
    throw std::runtime_error("clearance regression");
}
