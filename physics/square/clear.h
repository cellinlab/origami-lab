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
  bool margin = false;
  double gap = 2 * half + 1e-8;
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
    // Independent spatial coordinates but the same time basis weights.
    // A normal only proposes an axis. All control pairs must separate.
    auto separates = [&](V axis) {
      if (axis.sq() < 1e-10)
        return false;
      axis = axis.unit();
      for (int t = 0; t < 4; t++) {
        double lo = 1e9, hi = -1e9;
        for (int j = 16 * t; j < 16 * (t + 1); j++) {
          lo = min(lo, axis.dot(a.b[j]));
          hi = max(hi, axis.dot(b.b[j]));
        }
        if (lo - hi <= gap)
          return false;
      }
      return true;
    };
    auto normal = [&](const Patch &p) {
      V u, v;
      for (int j = 0; j < 64; j++) {
        if (index(j, 4) == 0)
          u = u + (p.b[j + 12] - p.b[j]);
        if (j % 4 == 0)
          v = v + (p.b[j + 3] - p.b[j]);
      }
      V z = cross(u, v);
      return z.dot(axis) < 0 ? z * (-1) : z;
    };
    if (separates(axis) ||
        (margin && (separates(normal(a)) || separates(normal(b))))) {
      far++;
      return true;
    }
    if (level >= (margin ? 47 : 20))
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
    return coverPairs(patches);
  }
  // Separate check of the residual space between remote parts of the
  // sheet. Do not replace the curvature-based near test above with this.
  bool spacing(const std::vector<Patch> &patches, double residual,
               double cutoff) {
    margin = true;
    gap = 2 * half + residual + 1e-8;
    local = cutoff - 1e-8;
    if (!(residual > 0 && cutoff > 0))
      return false;
    return coverPairs(patches);
  }
  bool coverPairs(const std::vector<Patch> &patches) {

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
// endpoints being clear. Parallel motions 1 um beyond contact should pass
// even though their swept boxes overlap. The same patches 1 um inside
// must be rejected. Both patches are far apart in rest coordinates.
void regression() {
  auto sheet = [](double x, double z, double dz) {
    Patch p{{}, x, 0, .05, .05};
    for (int k = 0; k < 64; k++)
      p.b[k] = {index(k, 4) / 30., (k % 4) / 30., z + (k / 16) * dz / 3.};
    return p;
  };
  const auto a = sheet(0, 0, 1);
  auto test = [&](double z, double dz, bool extra = false) {
    Clearance c;
    c.margin = extra;
    return c.cover({a, sheet(50, z, dz)}, .99, .3);
  };
  auto remote = [&](double z, double dz) {
    return Clearance{}.spacing({a, sheet(5, z, dz)}, .07255, 5.);
  };
  if (!remote(2 * half + .07256, 1) || remote(2 * half + .07254, 1) || remote(.5, 0))
    throw std::runtime_error("residual spacing regression");
  if (!test(2 * half + .001, 1) || test(2 * half - .001, 1) || test(.5, 0) ||
      !test(2 * half + .001, 1, true) || test(2 * half - .001, 1, true) || test(.5, 0, true))
    throw std::runtime_error("clearance regression");
}
