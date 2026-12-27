#pragma once
// Sweep tools relative to every face of the closed Kami motion mesh.
// For affine interpolation each relative point on a moving triangle is
// contained in the convex hull of its six relative endpoint vertices.
#include <algorithm>
#include <array>
#include <cmath>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <vector>
using namespace std;
struct V {
  double x, y, z;
  V operator+(V a) const { return {x + a.x, y + a.y, z + a.z}; }
  V operator-(V a) const { return {x - a.x, y - a.y, z - a.z}; }
  V operator*(double t) const { return {x * t, y * t, z * t}; }
  double dot(V a) const { return x * a.x + y * a.y + z * a.z; }
  V cross(V a) const {
    return {y * a.z - z * a.y, z * a.x - x * a.z, x * a.y - y * a.x};
  }
};
using Hull = array<V, 6>;
using Face = array<unsigned, 3>;
// Any single projection separating all six vertices from the sphere
// suffices. No result is treated as unresolved, including grazing contact.
inline bool separate(const Hull &p, double r, int depth = 0) {
  auto test = [&](V axis) {
    double l = sqrt(axis.dot(axis));
    if (l < 1e-12)
      return false;
    for (auto v : p)
      if (v.dot(axis) <= (r + 1e-8) * l)
        return false;
    return true;
  };
  V m[3];
  for (int i = 0; i < 3; i++)
    m[i] = (p[i] + p[i + 3]) * .5;
  V n = (m[1] - m[0]).cross(m[2] - m[0]);
  if (test(n) || test(n * (-1)))
    return true;
  for (int i = 0; i < 3; i++) {
    V a = m[i], b = m[(i + 1) % 3], d = b - a;
    if (test(a) || test(a * d.dot(d) - d * d.dot(a)))
      return true;
  }
  if (depth == 10)
    return false;
  Hull left = p, right = p;
  for (int i = 0; i < 3; i++)
    left[i + 3] = right[i] = m[i];
  return separate(left, r, depth + 1) && separate(right, r, depth + 1);
}
struct Bounds {
  V lo{1e6, 1e6, 1e6}, hi{-1e6, -1e6, -1e6};
  void add(V p) {
    lo = {min(lo.x, p.x), min(lo.y, p.y), min(lo.z, p.z)};
    hi = {max(hi.x, p.x), max(hi.y, p.y), max(hi.z, p.z)};
  }
  bool overlaps(V a, V b) const {
    return lo.x <= b.x && lo.y <= b.y && lo.z <= b.z && hi.x >= a.x &&
           hi.y >= a.y && hi.z >= a.z;
  }
};
